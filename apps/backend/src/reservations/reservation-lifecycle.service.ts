import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ReservationStatus } from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { PrismaService } from '../database/prisma.service';
import { DistributedLockService } from '../distributed/distributed-lock.service';
import { DomainEventPublisher } from '../outbox/domain-event-publisher';

@Injectable()
export class ReservationLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new SafeLogger(ReservationLifecycleService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: DistributedLockService,
    private readonly outbox: DomainEventPublisher,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.runOnce(), 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(
    now = new Date(),
  ): Promise<{ expired: number; noShow: number; reminded: number }> {
    const result = await this.locks.runExclusive(
      'reservations:lifecycle',
      async (lease) => {
        await lease.assertOwned();
        const expired = await this.expire(
          ReservationStatus.PENDING,
          ReservationStatus.EXPIRED,
          now,
        );
        await lease.assertOwned();
        const reminded = await this.remindUpcoming(now);
        await lease.assertOwned();
        const noShow = await this.expire(
          ReservationStatus.CONFIRMED,
          ReservationStatus.NO_SHOW,
          now,
        );
        return { expired, noShow, reminded };
      },
      { heartbeatMs: 10_000, metricName: 'reservation_lifecycle', ttlMs: 30_000 },
    );
    return result.acquired ? result.value : { expired: 0, noShow: 0, reminded: 0 };
  }

  private async remindUpcoming(now: Date): Promise<number> {
    const reminderLimit = new Date(now.getTime() + 30 * 60 * 1000);
    const candidates = await this.prisma.reservation.findMany({
      select: { id: true },
      take: 100,
      where: {
        deletedAt: null,
        reminderSentAt: null,
        startsAt: { gt: now, lte: reminderLimit },
        status: ReservationStatus.CONFIRMED,
      },
    });
    let count = 0;
    for (const candidate of candidates) {
      const changed = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.reservation.updateMany({
          data: { reminderSentAt: now, version: { increment: 1 } },
          where: {
            id: candidate.id,
            reminderSentAt: null,
            status: ReservationStatus.CONFIRMED,
          },
        });
        if (updated.count !== 1) return false;
        const reservation = await tx.reservation.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        await tx.auditLog.create({
          data: {
            action: 'RESERVATION_REMINDER_SENT',
            after: { reminderSentAt: now.toISOString(), version: reservation.version },
            correlationId: `reservation-reminder:${candidate.id}`,
            entityId: candidate.id,
            entityType: 'Reservation',
            tenantId: reservation.tenantId,
          },
        });
        await this.outbox.publish(
          {
            aggregateId: candidate.id,
            aggregateType: 'Reservation',
            eventType: 'ReservationReminder',
            payload: {
              startsAt: reservation.startsAt.toISOString(),
              userId: reservation.userId,
              version: reservation.version,
            },
            tenantId: reservation.tenantId,
          },
          tx,
        );
        return true;
      });
      if (changed) count += 1;
    }
    return count;
  }

  private async expire(
    source: ReservationStatus,
    target: ReservationStatus,
    now: Date,
  ): Promise<number> {
    const candidates = await this.prisma.reservation.findMany({
      select: { id: true },
      take: 100,
      where: {
        arrivalDeadlineAt: { lt: now },
        deletedAt: null,
        status: source,
      },
    });
    let count = 0;
    for (const candidate of candidates) {
      const changed = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.reservation.updateMany({
          data: {
            ...(target === ReservationStatus.EXPIRED
              ? { expiredAt: now }
              : { noShowAt: now }),
            status: target,
            version: { increment: 1 },
          },
          where: { id: candidate.id, status: source },
        });
        if (updated.count !== 1) return false;
        const reservation = await tx.reservation.findUniqueOrThrow({
          where: { id: candidate.id },
        });
        await tx.auditLog.create({
          data: {
            action: 'RESERVATION_STATE_CHANGED',
            after: { status: target, version: reservation.version },
            before: { status: source, version: reservation.version - 1 },
            correlationId: `reservation-lifecycle:${candidate.id}`,
            entityId: candidate.id,
            entityType: 'Reservation',
            tenantId: reservation.tenantId,
          },
        });
        await this.outbox.publish(
          {
            aggregateId: candidate.id,
            aggregateType: 'Reservation',
            eventType:
              target === ReservationStatus.EXPIRED
                ? 'ReservationExpired'
                : 'ReservationNoShow',
            payload: {
              status: target,
              userId: reservation.userId,
              version: reservation.version,
            },
            tenantId: reservation.tenantId,
          },
          tx,
        );
        return true;
      });
      if (changed) count += 1;
    }
    if (count > 0) {
      this.logger.event('info', 'reservations.lifecycle.completed', {
        count,
        target,
      });
    }
    return count;
  }
}
