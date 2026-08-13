import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, RemoteCommandStatus } from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { ChargingService } from '../charging/charging.service';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { PrismaService } from '../database/prisma.service';
import type { M2MRequest } from '../m2m/m2m-scope.guard';
import { DomainEventPublisher } from '../outbox/domain-event-publisher';
import type {
  PublicConnectorQueryDto,
  PublicPaymentQueryDto,
  PublicRemoteCommandDto,
  PublicSessionQueryDto,
  PublicStationQueryDto,
} from './dto/public-api.dto';

function jsonSafe<T>(value: T): T {
  if (typeof value === 'bigint') return value.toString() as T;
  if (value instanceof Date) return value.toISOString() as T;
  if (Prisma.Decimal.isDecimal(value)) return value.toString() as T;
  if (Array.isArray(value)) return value.map(jsonSafe) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, jsonSafe(entry)]),
    ) as T;
  }
  return value;
}

function page<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const data = jsonSafe(hasMore ? rows.slice(0, limit) : rows);
  return {
    data,
    meta: { hasMore, nextCursor: hasMore ? data.at(-1)?.id ?? null : null },
  };
}

function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function commandFailure(error: unknown): {
  code: string;
  message: string;
  status: RemoteCommandStatus;
} {
  let code = 'COMMAND_FAILED';
  let message = 'Falha no comando remoto.';
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (response && typeof response === 'object' && !Array.isArray(response)) {
      const details = response as Record<string, unknown>;
      if (typeof details.code === 'string') code = details.code.slice(0, 100);
      if (typeof details.message === 'string') message = details.message.slice(0, 500);
    }
  }
  const status =
    code === 'OCPP_COMMAND_TIMED_OUT'
      ? RemoteCommandStatus.TIMED_OUT
      : code === 'OCPP_COMMAND_REJECTED'
        ? RemoteCommandStatus.REJECTED
        : RemoteCommandStatus.FAILED;
  return { code, message, status };
}

export interface PublicRequestContext {
  correlationId: string;
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class PublicApiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: DomainEventPublisher,
    private readonly charging: ChargingService,
  ) {}

  async stations(tenantId: string, query: PublicStationQueryDto) {
    const rows = await this.prisma.station.findMany({
      orderBy: { id: query.sort },
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor } } : {}),
      select: {
        address: true,
        city: true,
        country: true,
        id: true,
        latitude: true,
        longitude: true,
        name: true,
        openingHours: true,
        state: true,
        status: true,
        updatedAt: true,
      },
      where: {
        city: query.city
          ? { equals: query.city, mode: 'insensitive' }
          : undefined,
        deletedAt: null,
        status: query.status,
        tenantId,
      },
    });
    return page(rows, query.limit);
  }

  async station(tenantId: string, id: string) {
    const station = await this.prisma.station.findFirst({
      select: {
        address: true,
        chargePoints: {
          select: {
            connectionStatus: true,
            evses: {
              select: {
                connectors: {
                  select: {
                    code: true,
                    currentType: true,
                    id: true,
                    maximumPowerKw: true,
                    number: true,
                    plugType: true,
                    status: true,
                    updatedAt: true,
                  },
                  where: { deletedAt: null },
                },
                id: true,
                status: true,
                uid: true,
              },
              where: { deletedAt: null },
            },
            externalCode: true,
            id: true,
            name: true,
            protocol: true,
            status: true,
          },
          where: { deletedAt: null },
        },
        city: true,
        country: true,
        id: true,
        latitude: true,
        longitude: true,
        name: true,
        openingHours: true,
        state: true,
        status: true,
        tariffs: {
          select: {
            activationFee: true,
            currency: true,
            id: true,
            name: true,
            parkingFeeHour: true,
            pricePerKwh: true,
            validFrom: true,
            validUntil: true,
          },
          where: { deletedAt: null, publicationStatus: 'PUBLISHED' },
        },
        updatedAt: true,
      },
      where: { deletedAt: null, id, tenantId },
    });
    if (!station) throw new NotFoundException('Estacao nao encontrada.');
    return jsonSafe(station);
  }

  async connectors(tenantId: string, query: PublicConnectorQueryDto) {
    const rows = await this.prisma.connector.findMany({
      orderBy: { id: query.sort },
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor } } : {}),
      select: {
        code: true,
        currentType: true,
        id: true,
        maximumPowerKw: true,
        number: true,
        plugType: true,
        status: true,
        updatedAt: true,
        evse: {
          select: {
            chargePoint: { select: { stationId: true } },
            uid: true,
          },
        },
      },
      where: {
        deletedAt: null,
        status: query.status,
        evse: { chargePoint: { station: { tenantId } } },
      },
    });
    return page(rows, query.limit);
  }

  async sessions(tenantId: string, query: PublicSessionQueryDto) {
    const rows = await this.prisma.chargingSession.findMany({
      orderBy: { id: query.sort },
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor } } : {}),
      select: {
        completedAt: true,
        connectorId: true,
        createdAt: true,
        energyKwh: true,
        id: true,
        startedAt: true,
        stationId: true,
        status: true,
        stoppedAt: true,
        totalAmount: true,
        updatedAt: true,
        vehicleId: true,
      },
      where: { deletedAt: null, stationId: query.stationId, tenantId },
    });
    return page(rows, query.limit);
  }

  async session(tenantId: string, id: string) {
    const session = await this.prisma.chargingSession.findFirst({
      select: {
        completedAt: true,
        connectorId: true,
        createdAt: true,
        currentPowerKw: true,
        energyKwh: true,
        estimatedCost: true,
        id: true,
        meterStartWh: true,
        meterStopWh: true,
        startedAt: true,
        stationId: true,
        status: true,
        stoppedAt: true,
        tariffSnapshot: true,
        totalAmount: true,
        updatedAt: true,
        vehicleId: true,
      },
      where: { deletedAt: null, id, tenantId },
    });
    if (!session) throw new NotFoundException('Sessao nao encontrada.');
    return jsonSafe(session);
  }

  async payments(tenantId: string, query: PublicPaymentQueryDto) {
    const rows = await this.prisma.paymentIntent.findMany({
      orderBy: { id: query.sort },
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor } } : {}),
      select: {
        amountMinor: true,
        capturedAmountMinor: true,
        chargingSessionId: true,
        createdAt: true,
        currency: true,
        id: true,
        refundedAmountMinor: true,
        status: true,
        type: true,
        updatedAt: true,
      },
      where: { deletedAt: null, status: query.status, tenantId },
    });
    return page(rows, query.limit);
  }

  async command(
    request: M2MRequest & CorrelatedRequest,
    idempotencyKey: string,
    input: PublicRemoteCommandDto,
    context: PublicRequestContext,
  ) {
    const tenantId = request.m2m.tenantId;
    const session = await this.prisma.chargingSession.findFirst({
      include: { user: { select: { email: true, id: true, role: true } } },
      where: { deletedAt: null, id: input.chargingSessionId, tenantId },
    });
    if (!session) throw new NotFoundException('Sessao nao encontrada.');
    const hash = requestHash(input);
    const replay = await this.findReplay(tenantId, idempotencyKey, hash);
    if (replay) return jsonSafe(replay);

    let command;
    try {
      command = await this.prisma.$transaction(async (transaction) => {
        const created = await transaction.remoteCommand.create({
          data: {
            chargePointId: session.chargePointId,
            chargingSessionId: session.id,
            connectorId: session.connectorId,
            correlationId: context.correlationId,
            createdByServiceAccountId: request.m2m.sub,
            idempotencyKey,
            payload: {
              chargingSessionId: session.id,
              connectorId: session.connectorId,
            },
            queuedAt: new Date(),
            reason: input.reason.trim(),
            requestHash: hash,
            stationId: session.stationId,
            status: RemoteCommandStatus.QUEUED,
            tenantId,
            timeoutAt: new Date(Date.now() + 30_000),
            type: input.type,
          },
        });
        await transaction.auditLog.create({
          data: {
            action: `PUBLIC_API_${input.type}_REQUESTED`,
            actorType: 'SERVICE_ACCOUNT',
            correlationId: context.correlationId,
            entityId: created.id,
            entityType: 'RemoteCommand',
            ipAddress: context.ipAddress?.slice(0, 80),
            justification: input.reason,
            result: { status: created.status },
            tenantId,
            userAgent: context.userAgent?.slice(0, 500),
          },
        });
        await this.outbox.publish(
          {
            aggregateId: created.id,
            aggregateType: 'RemoteCommand',
            eventType: 'RemoteCommandQueued',
            payload: {
              chargingSessionId: session.id,
              status: created.status,
              type: input.type,
            },
            tenantId,
          },
          transaction,
        );
        return created;
      });
    } catch (error) {
      if (
        !(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
      ) {
        throw error;
      }
      const concurrentReplay = await this.findReplay(
        tenantId,
        idempotencyKey,
        hash,
      );
      if (!concurrentReplay) throw error;
      return jsonSafe(concurrentReplay);
    }

    const domainUser: AuthUser = {
      email: session.user.email,
      principalType: 'ADMIN',
      role: session.user.role,
      sub: session.user.id,
      tenantId,
    };
    try {
      await this.prisma.remoteCommand.update({
        data: { sentAt: new Date(), status: RemoteCommandStatus.SENT },
        where: { id: command.id },
      });
      const result =
        input.type === 'REMOTE_START'
          ? await this.charging.start(
              session.id,
              domainUser,
              `public-api-command:${command.id}`,
              context.correlationId,
            )
          : await this.charging.stop(
              session.id,
              domainUser,
              `public-api-command:${command.id}`,
              context.correlationId,
            );
      const accepted = await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.remoteCommand.update({
          data: {
            completedAt: new Date(),
            result: jsonSafe(result),
            status: RemoteCommandStatus.ACCEPTED,
            version: { increment: 1 },
          },
          where: { id: command.id },
        });
        await transaction.auditLog.create({
          data: {
            action: `PUBLIC_API_${input.type}`,
            actorType: 'SERVICE_ACCOUNT',
            correlationId: context.correlationId,
            entityId: command.id,
            entityType: 'RemoteCommand',
            justification: input.reason,
            result: { status: updated.status },
            tenantId,
          },
        });
        await this.outbox.publish(
          {
            aggregateId: command.id,
            aggregateType: 'RemoteCommand',
            eventType: 'RemoteCommandAccepted',
            payload: { status: updated.status, type: input.type },
            tenantId,
          },
          transaction,
        );
        return updated;
      });
      return jsonSafe(accepted);
    } catch (error) {
      const failure = commandFailure(error);
      await this.prisma.$transaction(async (transaction) => {
        const failed = await transaction.remoteCommand.update({
          data: {
            completedAt: new Date(),
            errorCode: failure.code,
            errorMessage: failure.message,
            status: failure.status,
            version: { increment: 1 },
          },
          where: { id: command.id },
        });
        await transaction.auditLog.create({
          data: {
            action: `PUBLIC_API_${input.type}`,
            actorType: 'SERVICE_ACCOUNT',
            correlationId: context.correlationId,
            entityId: command.id,
            entityType: 'RemoteCommand',
            justification: input.reason,
            outcome: 'FAILED',
            result: { status: failed.status },
            tenantId,
          },
        });
        await this.outbox.publish(
          {
            aggregateId: command.id,
            aggregateType: 'RemoteCommand',
            eventType: `RemoteCommand${failure.status}`,
            payload: { status: failed.status, type: input.type },
            tenantId,
          },
          transaction,
        );
      });
      throw error;
    }
  }

  private async findReplay(
    tenantId: string,
    idempotencyKey: string,
    hash: string,
  ) {
    const replay = await this.prisma.remoteCommand.findUnique({
      where: { tenantId_idempotencyKey: { idempotencyKey, tenantId } },
    });
    if (replay && replay.requestHash !== hash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_PAYLOAD_CONFLICT',
        message: 'A chave ja foi usada com outro comando.',
      });
    }
    return replay;
  }
}
