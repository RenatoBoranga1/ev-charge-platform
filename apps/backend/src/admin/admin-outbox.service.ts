import { createHash } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OutboxAdminAction,
  OutboxStatus,
  Prisma,
} from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { AdminAuditService } from './audit/admin-audit.service';
import type {
  AdminOutboxActionDto,
  AdminOutboxListQueryDto,
} from './dto/admin.dto';

interface AdminOutboxRequestContext {
  correlationId: string;
  ipAddress?: string;
  userAgent?: string;
}

const outboxSelect = {
  aggregateId: true,
  aggregateType: true,
  attempts: true,
  availableAt: true,
  correlationId: true,
  createdAt: true,
  discardReason: true,
  discardedAt: true,
  discardedBy: true,
  eventType: true,
  id: true,
  lastError: true,
  lockedAt: true,
  lockedBy: true,
  occurredAt: true,
  publishedAt: true,
  schemaVersion: true,
  status: true,
  tenantId: true,
} satisfies Prisma.OutboxEventSelect;

type SafeOutboxEvent = Prisma.OutboxEventGetPayload<{
  select: typeof outboxSelect;
}>;

function present(event: SafeOutboxEvent) {
  return {
    ...event,
    availableAt: event.availableAt.toISOString(),
    createdAt: event.createdAt.toISOString(),
    discardedAt: event.discardedAt?.toISOString() ?? null,
    lockedAt: event.lockedAt?.toISOString() ?? null,
    occurredAt: event.occurredAt.toISOString(),
    publishedAt: event.publishedAt?.toISOString() ?? null,
  };
}

type PresentedOutboxEvent = ReturnType<typeof present>;

function storedOperationResult(value: Prisma.JsonValue): PresentedOutboxEvent {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    typeof value.id !== 'string' ||
    typeof value.status !== 'string'
  ) {
    throw new ConflictException('Resultado idempotente Outbox invalido.');
  }
  return value as unknown as PresentedOutboxEvent;
}

function requestHash(
  action: OutboxAdminAction,
  eventId: string,
  justification: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify({ action, eventId, justification }))
    .digest('hex');
}

@Injectable()
export class AdminOutboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    tenantId: string,
    query: AdminOutboxListQueryDto,
    deadLetterOnly = false,
  ) {
    const rows = await this.prisma.outboxEvent.findMany({
      cursor: query.cursor ? { id: query.cursor } : undefined,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: outboxSelect,
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
      where: {
        eventType: query.eventType,
        status: deadLetterOnly ? OutboxStatus.DEAD_LETTER : query.status,
        tenantId,
        ...(deadLetterOnly ? { discardedAt: null } : {}),
      },
    });
    const hasNext = rows.length > query.limit;
    const data = rows.slice(0, query.limit).map(present);
    return {
      data,
      nextCursor: hasNext ? (data.at(-1)?.id ?? null) : null,
    };
  }

  async get(tenantId: string, eventId: string) {
    const event = await this.prisma.outboxEvent.findFirst({
      select: outboxSelect,
      where: { id: eventId, tenantId },
    });
    if (!event) throw new NotFoundException('Evento Outbox nao encontrado.');
    return present(event);
  }

  retry(
    user: AuthUser,
    eventId: string,
    input: AdminOutboxActionDto,
    idempotencyKey: string,
    context: AdminOutboxRequestContext,
  ) {
    return this.execute(
      OutboxAdminAction.RETRY,
      user,
      eventId,
      input,
      idempotencyKey,
      context,
    );
  }

  discard(
    user: AuthUser,
    eventId: string,
    input: AdminOutboxActionDto,
    idempotencyKey: string,
    context: AdminOutboxRequestContext,
  ) {
    return this.execute(
      OutboxAdminAction.DISCARD,
      user,
      eventId,
      input,
      idempotencyKey,
      context,
    );
  }

  private async execute(
    action: OutboxAdminAction,
    user: AuthUser,
    eventId: string,
    input: AdminOutboxActionDto,
    idempotencyKey: string,
    context: AdminOutboxRequestContext,
  ) {
    const hash = requestHash(action, eventId, input.justification);
    const outcome = await this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${user.tenantId}:${idempotencyKey}`}, 0))`,
      );
      const existingRequest = await transaction.outboxAdminRequest.findUnique({
        where: {
          tenantId_idempotencyKey: {
            idempotencyKey,
            tenantId: user.tenantId,
          },
        },
      });
      if (existingRequest) {
        if (
          existingRequest.action !== action ||
          existingRequest.outboxEventId !== eventId ||
          existingRequest.requestHash !== hash
        ) {
          throw new ConflictException(
            'Idempotency-Key ja utilizada com outra operacao Outbox.',
          );
        }
        return { duplicate: true, result: storedOperationResult(existingRequest.result) };
      }

      const before = await transaction.outboxEvent.findFirst({
        select: outboxSelect,
        where: { id: eventId, tenantId: user.tenantId },
      });
      if (!before) throw new NotFoundException('Evento Outbox nao encontrado.');
      if (before.status !== OutboxStatus.DEAD_LETTER) {
        throw new ConflictException('A operacao exige um evento em DEAD_LETTER.');
      }
      if (before.discardedAt) {
        throw new ConflictException('O evento Outbox ja foi descartado.');
      }

      const now = new Date();
      const update =
        action === OutboxAdminAction.RETRY
          ? {
              attempts: 0,
              availableAt: now,
              lastError: null,
              lockExpiresAt: null,
              lockedAt: null,
              lockedBy: null,
              publishedAt: null,
              status: OutboxStatus.PENDING,
            }
          : {
              discardReason: input.justification,
              discardedAt: now,
              discardedBy: user.sub,
              lockExpiresAt: null,
              lockedAt: null,
              lockedBy: null,
            };
      const changed = await transaction.outboxEvent.updateMany({
        data: update,
        where: {
          discardedAt: null,
          id: eventId,
          status: OutboxStatus.DEAD_LETTER,
          tenantId: user.tenantId,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException('O evento Outbox foi alterado concorrentemente.');
      }
      const after = await transaction.outboxEvent.findUniqueOrThrow({
        select: outboxSelect,
        where: { id: eventId },
      });
      const result = present(after);
      await transaction.outboxAdminRequest.create({
        data: {
          action,
          actorId: user.sub,
          idempotencyKey,
          outboxEventId: eventId,
          requestHash: hash,
          result,
          tenantId: user.tenantId,
        },
      });
      await this.audit.record(
        {
          action: `OUTBOX_${action}`,
          after: result,
          before: present(before),
          correlationId: context.correlationId,
          entityId: eventId,
          entityType: 'OutboxEvent',
          ipAddress: context.ipAddress,
          justification: input.justification,
          result: { idempotencyKeyHash: createHash('sha256').update(idempotencyKey).digest('hex') },
          tenantId: user.tenantId,
          userAgent: context.userAgent,
          userId: user.sub,
        },
        transaction,
      );
      return { duplicate: false, result };
    });

    applicationMetrics.increment('admin_outbox_actions_total', {
      action: action.toLowerCase(),
      result: outcome.duplicate ? 'duplicate' : 'success',
    });
    return outcome.result;
  }
}
