import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConnectorStatus,
  Prisma,
  ReservationStatus,
  type Reservation,
} from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../database/prisma.service';
import { DomainEventPublisher } from '../outbox/domain-event-publisher';
import {
  assertReservationTransition,
  blockingReservationStatuses,
  isTerminalReservationStatus,
} from './domain/reservation-state-machine';
import type { CancelReservationDto } from './dto/cancel-reservation.dto';
import type { CreateReservationDto } from './dto/create-reservation.dto';
import type { ListReservationsDto } from './dto/list-reservations.dto';
import type { ReservationAvailabilityDto } from './dto/reservation-availability.dto';
import {
  reservationInclude,
  type ReservationRecord,
  toReservationDto,
} from './reservation.presenter';

const MINIMUM_DURATION_MS = 15 * 60_000;
const MAXIMUM_DURATION_MS = 4 * 60 * 60_000;
const MAXIMUM_ADVANCE_MS = 30 * 24 * 60 * 60_000;
const ARRIVAL_TOLERANCE_MS = 15 * 60_000;
const EARLY_ARRIVAL_MS = 10 * 60_000;

interface ReservationWindow {
  endsAt: Date;
  startsAt: Date;
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: DomainEventPublisher,
  ) {}

  async availability(input: ReservationAvailabilityDto, user: AuthUser) {
    const window = this.parseWindow(input, new Date(), false);
    const connector = await this.requireConnector(input.connectorId, user.tenantId);
    const conflict = await this.prisma.reservation.findFirst({
      select: { endsAt: true, id: true, startsAt: true },
      where: {
        connectorId: connector.id,
        deletedAt: null,
        endsAt: { gt: window.startsAt },
        startsAt: { lt: window.endsAt },
        status: { in: [...blockingReservationStatuses] },
      },
    });
    return {
      available: !conflict,
      conflict: conflict
        ? {
            endsAt: conflict.endsAt.toISOString(),
            startsAt: conflict.startsAt.toISOString(),
          }
        : null,
      connectorId: connector.id,
      endsAt: window.endsAt.toISOString(),
      startsAt: window.startsAt.toISOString(),
    };
  }

  async create(
    input: CreateReservationDto,
    user: AuthUser,
    idempotencyKey: string,
    correlationId: string,
  ) {
    return this.idempotency.execute(
      `tenant:${user.tenantId}:reservations:create:${user.sub}`,
      idempotencyKey,
      async () => {
        const existing = await this.prisma.reservation.findUnique({
          include: reservationInclude,
          where: {
            tenantId_userId_idempotencyKey: {
              idempotencyKey,
              tenantId: user.tenantId,
              userId: user.sub,
            },
          },
        });
        if (existing) return toReservationDto(existing);

        const now = new Date();
        const window = this.parseWindow(input, now, true);
        try {
          const confirmed = await this.prisma.$transaction(
            async (tx) => {
              const connector = await this.requireConnector(
                input.connectorId,
                user.tenantId,
                tx,
              );
              if (
                connector.status === ConnectorStatus.OFFLINE ||
                connector.status === ConnectorStatus.MAINTENANCE
              ) {
                throw new ConflictException({
                  code: 'CONNECTOR_UNAVAILABLE',
                  message: 'O conector esta offline ou em manutencao.',
                });
              }
              if (input.vehicleId) {
                const vehicle = await tx.vehicle.findFirst({
                  select: { id: true },
                  where: {
                    deletedAt: null,
                    id: input.vehicleId,
                    userId: user.sub,
                  },
                });
                if (!vehicle) throw new NotFoundException('Veiculo nao encontrado.');
              }

              const pending = await tx.reservation.create({
                data: {
                  arrivalDeadlineAt: new Date(
                    Math.min(
                      window.endsAt.getTime(),
                      window.startsAt.getTime() + ARRIVAL_TOLERANCE_MS,
                    ),
                  ),
                  connectorId: connector.id,
                  endsAt: window.endsAt,
                  idempotencyKey,
                  startsAt: window.startsAt,
                  stationId: connector.evse.chargePoint.stationId,
                  status: ReservationStatus.PENDING,
                  tenantId: user.tenantId,
                  userId: user.sub,
                  vehicleId: input.vehicleId,
                },
                include: reservationInclude,
              });
              await this.recordStateChange(
                tx,
                pending,
                null,
                'RESERVATION_CREATED',
                user,
                correlationId,
              );
              return this.transition(
                tx,
                pending,
                ReservationStatus.CONFIRMED,
                user,
                correlationId,
                { confirmedAt: now },
              );
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
          return toReservationDto(confirmed);
        } catch (error) {
          this.rethrowReservationConflict(error);
        }
      },
    );
  }

  async list(query: ListReservationsDto, user: AuthUser) {
    const reservations = await this.prisma.reservation.findMany({
      include: reservationInclude,
      orderBy: { startsAt: 'desc' },
      where: {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    return reservations.map(toReservationDto);
  }

  async get(reservationId: string, user: AuthUser) {
    return toReservationDto(await this.requireOwned(reservationId, user));
  }

  async listForAdmin(query: ListReservationsDto, tenantId: string) {
    const reservations = await this.prisma.reservation.findMany({
      include: reservationInclude,
      orderBy: { startsAt: 'desc' },
      where: {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        tenantId,
      },
    });
    return reservations.map(toReservationDto);
  }

  async cancelForAdmin(
    reservationId: string,
    input: CancelReservationDto,
    user: AuthUser,
    idempotencyKey: string,
    correlationId: string,
  ) {
    return this.idempotency.execute(
      `tenant:${user.tenantId}:reservations:admin-cancel:${reservationId}`,
      idempotencyKey,
      async () => {
        const cancelled = await this.prisma.$transaction(async (tx) => {
          const current = await tx.reservation.findFirst({
            include: reservationInclude,
            where: { deletedAt: null, id: reservationId, tenantId: user.tenantId },
          });
          if (!current) throw new NotFoundException('Reserva nao encontrada.');
          if (current.status === ReservationStatus.CANCELLED) return current;
          if (current.version !== input.version) this.optimisticLockConflict();
          if (isTerminalReservationStatus(current.status)) {
            throw new ConflictException('A reserva esta em estado terminal.');
          }
          if (current.chargingSession) {
            throw new ConflictException('A reserva possui uma recarga vinculada.');
          }
          return this.transition(
            tx,
            current,
            ReservationStatus.CANCELLED,
            user,
            correlationId,
            {
              cancellationReason: input.reason?.trim() || 'Cancelada pelo operador.',
              cancelledAt: new Date(),
            },
          );
        });
        return toReservationDto(cancelled);
      },
    );
  }

  async cancel(
    reservationId: string,
    input: CancelReservationDto,
    user: AuthUser,
    idempotencyKey: string,
    correlationId: string,
  ) {
    return this.idempotency.execute(
      `tenant:${user.tenantId}:reservations:cancel:${user.sub}:${reservationId}`,
      idempotencyKey,
      async () => {
        const cancelled = await this.prisma.$transaction(async (tx) => {
          const current = await tx.reservation.findFirst({
            include: reservationInclude,
            where: {
              deletedAt: null,
              id: reservationId,
              tenantId: user.tenantId,
              userId: user.sub,
            },
          });
          if (!current) throw new NotFoundException('Reserva nao encontrada.');
          if (current.status === ReservationStatus.CANCELLED) return current;
          if (current.version !== input.version) this.optimisticLockConflict();
          if (isTerminalReservationStatus(current.status)) {
            throw new ConflictException({
              code: 'RESERVATION_TERMINAL',
              message: 'Esta reserva nao pode mais ser cancelada.',
            });
          }
          if (current.chargingSession) {
            throw new ConflictException({
              code: 'RESERVATION_HAS_CHARGING_SESSION',
              message: 'Encerre a recarga antes de cancelar a reserva.',
            });
          }
          return this.transition(
            tx,
            current,
            ReservationStatus.CANCELLED,
            user,
            correlationId,
            {
              cancellationReason: input.reason?.trim() || null,
              cancelledAt: new Date(),
            },
          );
        });
        return toReservationDto(cancelled);
      },
    );
  }

  async assertConnectorAccessForCharging(
    tx: Prisma.TransactionClient,
    connectorId: string,
    user: AuthUser,
    now: Date,
    reservationId?: string,
  ): Promise<ReservationRecord | null> {
    if (reservationId) {
      const reservation = await tx.reservation.findFirst({
        include: reservationInclude,
        where: {
          deletedAt: null,
          id: reservationId,
          tenantId: user.tenantId,
          userId: user.sub,
        },
      });
      if (!reservation) throw new NotFoundException('Reserva nao encontrada.');
      if (reservation.connectorId !== connectorId) {
        throw new ConflictException({
          code: 'RESERVATION_CONNECTOR_MISMATCH',
          message: 'A reserva pertence a outro conector.',
        });
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException({
          code: 'INVALID_RESERVATION_STATE',
          message: 'A reserva nao esta confirmada.',
        });
      }
      if (
        now.getTime() < reservation.startsAt.getTime() - EARLY_ARRIVAL_MS ||
        now > reservation.arrivalDeadlineAt
      ) {
        throw new ConflictException({
          code: 'OUTSIDE_RESERVATION_WINDOW',
          message: 'A recarga esta fora da janela de chegada da reserva.',
        });
      }
      return reservation;
    }

    const blocking = await tx.reservation.findFirst({
      select: { id: true, userId: true },
      where: {
        connectorId,
        deletedAt: null,
        endsAt: { gt: now },
        startsAt: { lte: now },
        status: { in: [...blockingReservationStatuses] },
      },
    });
    if (blocking) {
      throw new ConflictException({
        code:
          blocking.userId === user.sub
            ? 'RESERVATION_ID_REQUIRED'
            : 'CONNECTOR_RESERVED',
        message:
          blocking.userId === user.sub
            ? 'Informe a reserva confirmada para iniciar a recarga.'
            : 'O conector esta reservado para outro usuario.',
      });
    }
    return null;
  }

  async activateForCharging(
    tx: Prisma.TransactionClient,
    reservation: ReservationRecord,
    user: AuthUser,
    correlationId: string,
  ): Promise<ReservationRecord> {
    return this.transition(
      tx,
      reservation,
      ReservationStatus.ACTIVE,
      user,
      correlationId,
      { activatedAt: new Date() },
    );
  }

  async completeForCharging(
    tx: Prisma.TransactionClient,
    reservationId: string | null,
    user: AuthUser,
    correlationId: string,
  ): Promise<void> {
    if (!reservationId) return;
    const reservation = await tx.reservation.findUnique({
      include: reservationInclude,
      where: { id: reservationId },
    });
    if (!reservation || reservation.status === ReservationStatus.COMPLETED) return;
    if (reservation.status !== ReservationStatus.ACTIVE) return;
    await this.transition(
      tx,
      reservation,
      ReservationStatus.COMPLETED,
      user,
      correlationId,
      { completedAt: new Date() },
    );
  }

  async cancelForChargingFailure(
    tx: Prisma.TransactionClient,
    reservationId: string | null,
    user: AuthUser,
    correlationId: string,
    reason: string,
  ): Promise<void> {
    if (!reservationId) return;
    const reservation = await tx.reservation.findUnique({
      include: reservationInclude,
      where: { id: reservationId },
    });
    if (!reservation || reservation.status !== ReservationStatus.ACTIVE) return;
    await this.transition(
      tx,
      reservation,
      ReservationStatus.CANCELLED,
      user,
      correlationId,
      {
        cancellationReason: `Falha na recarga: ${reason}`.slice(0, 500),
        cancelledAt: new Date(),
      },
    );
  }

  private parseWindow(
    input: { endsAt: string; startsAt: string },
    now: Date,
    requireFuture: boolean,
  ): ReservationWindow {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const duration = endsAt.getTime() - startsAt.getTime();
    if (!Number.isFinite(duration) || duration < MINIMUM_DURATION_MS) {
      throw new BadRequestException('A reserva deve durar ao menos 15 minutos.');
    }
    if (duration > MAXIMUM_DURATION_MS) {
      throw new BadRequestException('A reserva pode durar no maximo 4 horas.');
    }
    if (requireFuture && startsAt <= now) {
      throw new BadRequestException('O inicio da reserva deve estar no futuro.');
    }
    if (startsAt.getTime() > now.getTime() + MAXIMUM_ADVANCE_MS) {
      throw new BadRequestException('A reserva pode ser criada com ate 30 dias de antecedencia.');
    }
    return { endsAt, startsAt };
  }

  private async requireConnector(
    connectorId: string,
    tenantId: string,
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const connector = await client.connector.findFirst({
      include: { evse: { include: { chargePoint: true } } },
      where: {
        deletedAt: null,
        id: connectorId,
        evse: {
          deletedAt: null,
          chargePoint: {
            deletedAt: null,
            station: { deletedAt: null, tenantId },
          },
        },
      },
    });
    if (!connector) throw new NotFoundException('Conector nao encontrado.');
    return connector;
  }

  private async requireOwned(
    reservationId: string,
    user: AuthUser,
  ): Promise<ReservationRecord> {
    const reservation = await this.prisma.reservation.findFirst({
      include: reservationInclude,
      where: {
        deletedAt: null,
        id: reservationId,
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    if (!reservation) throw new NotFoundException('Reserva nao encontrada.');
    return reservation;
  }

  private async transition(
    tx: Prisma.TransactionClient,
    current: ReservationRecord,
    target: ReservationStatus,
    user: AuthUser,
    correlationId: string,
    data: Prisma.ReservationUpdateManyMutationInput = {},
  ): Promise<ReservationRecord> {
    assertReservationTransition(current.status, target);
    if (current.status === target) return current;
    const changed = await tx.reservation.updateMany({
      data: { ...data, status: target, version: { increment: 1 } },
      where: { id: current.id, status: current.status, version: current.version },
    });
    if (changed.count !== 1) this.optimisticLockConflict();
    const updated = await tx.reservation.findUniqueOrThrow({
      include: reservationInclude,
      where: { id: current.id },
    });
    await this.recordStateChange(
      tx,
      updated,
      current,
      'RESERVATION_STATE_CHANGED',
      user,
      correlationId,
    );
    return updated;
  }

  private async recordStateChange(
    tx: Prisma.TransactionClient,
    reservation: Reservation,
    before: Reservation | null,
    action: string,
    user: AuthUser,
    correlationId: string,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        action,
        after: { status: reservation.status, version: reservation.version },
        before: before
          ? { status: before.status, version: before.version }
          : undefined,
        correlationId,
        entityId: reservation.id,
        entityType: 'Reservation',
        tenantId: user.tenantId,
        userId: user.role === 'SYSTEM' ? null : user.sub,
      },
    });
    const eventTypeByStatus: Partial<Record<ReservationStatus, string>> = {
      [ReservationStatus.ACTIVE]: 'ReservationActivated',
      [ReservationStatus.CANCELLED]: 'ReservationCancelled',
      [ReservationStatus.COMPLETED]: 'ReservationCompleted',
      [ReservationStatus.CONFIRMED]: 'ReservationConfirmed',
      [ReservationStatus.EXPIRED]: 'ReservationExpired',
      [ReservationStatus.NO_SHOW]: 'ReservationNoShow',
    };
    const eventType =
      action === 'RESERVATION_CREATED'
        ? 'ReservationCreated'
        : (eventTypeByStatus[reservation.status] ?? 'ReservationStateChanged');
    await this.outbox.publish(
      {
        aggregateId: reservation.id,
        aggregateType: 'Reservation',
        correlationId,
        eventType,
        payload: {
          connectorId: reservation.connectorId,
          endsAt: reservation.endsAt.toISOString(),
          reservationId: reservation.id,
          startsAt: reservation.startsAt.toISOString(),
          status: reservation.status,
          userId: reservation.userId,
          version: reservation.version,
        },
        tenantId: reservation.tenantId,
      },
      tx,
    );
  }

  private optimisticLockConflict(): never {
    throw new ConflictException({
      code: 'OPTIMISTIC_LOCK_CONFLICT',
      message: 'A reserva foi alterada em outro dispositivo.',
    });
  }

  private rethrowReservationConflict(error: unknown): never {
    const message = error instanceof Error ? error.message : '';
    if (
      (error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2010', 'P2034'].includes(error.code)) ||
      message.includes('23P01') ||
      message.includes('exclusion constraint')
    ) {
      throw new ConflictException({
        code: 'RESERVATION_CONFLICT',
        message: 'O usuario ou conector ja possui uma reserva neste horario.',
      });
    }
    throw error;
  }
}
