import { Injectable } from '@nestjs/common';
import { OutboxStatus, Prisma, type OutboxEvent } from '@solis/database';

import { PrismaService } from '../database/prisma.service';

export interface OutboxBacklog {
  deadLetter: number;
  oldestPendingAt?: Date;
  pending: number;
}

export interface OutboxFailureResult {
  attempts: number;
  availableAt: Date;
  status: typeof OutboxStatus.DEAD_LETTER | typeof OutboxStatus.FAILED;
}

export class OutboxLeaseLostError extends Error {
  constructor() {
    super('The Outbox lease is no longer owned by this worker.');
    this.name = OutboxLeaseLostError.name;
  }
}

export function outboxBackoffDelayMs(attempts: number, baseMs: number, maximumMs: number): number {
  return Math.min(maximumMs, baseMs * 2 ** Math.max(0, attempts - 1));
}

@Injectable()
export class OutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  claimBatch(
    owner: string,
    now: Date,
    batchSize: number,
    leaseMs: number,
    maximumAttempts: number,
  ): Promise<OutboxEvent[]> {
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    return this.prisma.$transaction(async (transaction) => {
      await transaction.outboxEvent.updateMany({
        data: {
          lockExpiresAt: null,
          lockedAt: null,
          lockedBy: null,
          status: OutboxStatus.DEAD_LETTER,
        },
        where: { attempts: { gte: maximumAttempts }, status: OutboxStatus.FAILED },
      });
      const candidates = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "outbox_events"
        WHERE (
          "status" IN ('PENDING'::"OutboxStatus", 'FAILED'::"OutboxStatus")
          AND "available_at" <= ${now}
          AND "attempts" < ${maximumAttempts}
        ) OR (
          "status" = 'PROCESSING'::"OutboxStatus"
          AND "lock_expires_at" <= ${now}
          AND "attempts" < ${maximumAttempts}
        )
        ORDER BY "available_at" ASC, "occurred_at" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      `);
      if (candidates.length === 0) return [];
      const ids = candidates.map(({ id }) => id);
      await transaction.outboxEvent.updateMany({
        data: {
          attempts: { increment: 1 },
          lockExpiresAt: leaseExpiresAt,
          lockedAt: now,
          lockedBy: owner,
          status: OutboxStatus.PROCESSING,
        },
        where: { id: { in: ids } },
      });
      return transaction.outboxEvent.findMany({
        orderBy: [{ availableAt: 'asc' }, { occurredAt: 'asc' }],
        where: { id: { in: ids } },
      });
    });
  }

  async renewLease(eventId: string, owner: string, now: Date, leaseMs: number): Promise<void> {
    const result = await this.prisma.outboxEvent.updateMany({
      data: { lockExpiresAt: new Date(now.getTime() + leaseMs) },
      where: {
        id: eventId,
        lockedBy: owner,
        lockExpiresAt: { gt: now },
        status: OutboxStatus.PROCESSING,
      },
    });
    if (result.count !== 1) throw new OutboxLeaseLostError();
  }

  async markPublished(eventId: string, owner: string, now: Date): Promise<void> {
    const result = await this.prisma.outboxEvent.updateMany({
      data: {
        lastError: null,
        lockExpiresAt: null,
        lockedAt: null,
        lockedBy: null,
        publishedAt: now,
        status: OutboxStatus.PUBLISHED,
      },
      where: {
        id: eventId,
        lockedBy: owner,
        lockExpiresAt: { gt: now },
        status: OutboxStatus.PROCESSING,
      },
    });
    if (result.count !== 1) throw new OutboxLeaseLostError();
  }

  markFailed(
    eventId: string,
    owner: string,
    now: Date,
    error: unknown,
    maximumAttempts: number,
    baseBackoffMs: number,
    maximumBackoffMs: number,
  ): Promise<OutboxFailureResult> {
    return this.prisma.$transaction(async (transaction) => {
      const event = await transaction.outboxEvent.findFirst({
        select: { attempts: true },
        where: {
          id: eventId,
          lockedBy: owner,
          lockExpiresAt: { gt: now },
          status: OutboxStatus.PROCESSING,
        },
      });
      if (!event) throw new OutboxLeaseLostError();
      const deadLetter = event.attempts >= maximumAttempts;
      const availableAt = deadLetter
        ? now
        : new Date(
            now.getTime() +
              outboxBackoffDelayMs(event.attempts, baseBackoffMs, maximumBackoffMs),
          );
      const status = deadLetter ? OutboxStatus.DEAD_LETTER : OutboxStatus.FAILED;
      const result = await transaction.outboxEvent.updateMany({
        data: {
          availableAt,
          lastError: error instanceof Error ? error.name.slice(0, 128) : 'UnknownError',
          lockExpiresAt: null,
          lockedAt: null,
          lockedBy: null,
          status,
        },
        where: {
          id: eventId,
          lockedBy: owner,
          status: OutboxStatus.PROCESSING,
        },
      });
      if (result.count !== 1) throw new OutboxLeaseLostError();
      return { attempts: event.attempts, availableAt, status };
    });
  }

  async releaseOwnedLeases(owner: string, now: Date): Promise<number> {
    const result = await this.prisma.outboxEvent.updateMany({
      data: {
        availableAt: now,
        lastError: 'WorkerShutdown',
        lockExpiresAt: null,
        lockedAt: null,
        lockedBy: null,
        status: OutboxStatus.FAILED,
      },
      where: { lockedBy: owner, status: OutboxStatus.PROCESSING },
    });
    return result.count;
  }

  async backlog(): Promise<OutboxBacklog> {
    const unpublished = [OutboxStatus.PENDING, OutboxStatus.PROCESSING, OutboxStatus.FAILED];
    const [pending, deadLetter, oldest] = await Promise.all([
      this.prisma.outboxEvent.count({ where: { status: { in: unpublished } } }),
      this.prisma.outboxEvent.count({ where: { status: OutboxStatus.DEAD_LETTER } }),
      this.prisma.outboxEvent.findFirst({
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
        where: { status: { in: unpublished } },
      }),
    ]);
    return { deadLetter, oldestPendingAt: oldest?.occurredAt, pending };
  }
}
