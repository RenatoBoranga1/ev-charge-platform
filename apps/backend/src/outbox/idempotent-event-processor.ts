import { Injectable } from '@nestjs/common';
import { Prisma } from '@solis/database';

import { PrismaService } from '../database/prisma.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import {
  type EventEnvelope,
  serializeEventEnvelope,
} from './event-bus/event-bus';

const maximumResultBytes = 64 * 1024;

export interface EventProcessingReceipt {
  duplicate: boolean;
  orphaned?: boolean;
  processedAt: Date;
  result: Prisma.JsonValue | null;
}

export type TransactionalEventHandler = (
  event: EventEnvelope,
  transaction: Prisma.TransactionClient,
) => Promise<Prisma.InputJsonValue | undefined>;

export class ProcessedEventConflictError extends Error {
  constructor() {
    super('The event ID was already processed with a different envelope.');
    this.name = ProcessedEventConflictError.name;
  }
}

function assertConsumerName(consumerName: string): string {
  const normalized = consumerName.trim();
  if (!normalized || normalized.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(normalized)) {
    throw new Error('Consumer name is invalid or exceeds 128 characters.');
  }
  return normalized;
}

function storedResult(result: Prisma.InputJsonValue | undefined): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (result === undefined) return Prisma.JsonNull;
  const serialized = JSON.stringify(result);
  if (Buffer.byteLength(serialized, 'utf8') > maximumResultBytes) {
    throw new Error('Processed event result exceeds the 64 KiB limit.');
  }
  return result;
}

@Injectable()
export class IdempotentEventProcessor {
  constructor(private readonly prisma: PrismaService) {}

  async process(
    consumerName: string,
    event: EventEnvelope,
    handler: TransactionalEventHandler,
  ): Promise<EventProcessingReceipt> {
    const consumer = assertConsumerName(consumerName);
    const { hash } = serializeEventEnvelope(event);
    const receipt = await this.prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw<{ locked: string }[]>(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${consumer}:${event.eventId}`}, 0))::text AS locked`,
        );
        const tenant = await transaction.tenant.findUnique({
          select: { id: true },
          where: { id: event.tenantId },
        });
        if (!tenant) {
          return {
            duplicate: false,
            orphaned: true,
            processedAt: new Date(),
            result: { ignored: 'tenant_not_found' },
          };
        }
        const existing = await transaction.processedEvent.findUnique({
          where: {
            consumerName_eventId: {
              consumerName: consumer,
              eventId: event.eventId,
            },
          },
        });
        if (existing) {
          if (existing.payloadHash !== hash) throw new ProcessedEventConflictError();
          return {
            duplicate: true,
            processedAt: existing.processedAt,
            result: existing.result,
          };
        }

        const result = await handler(event, transaction);
        const processed = await transaction.processedEvent.create({
          data: {
            consumerName: consumer,
            eventId: event.eventId,
            payloadHash: hash,
            result: storedResult(result),
            tenantId: event.tenantId,
          },
        });
        return {
          duplicate: false,
          processedAt: processed.processedAt,
          result: processed.result,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    applicationMetrics.increment('event_consumer_processed_total', {
      consumer,
      result: receipt.orphaned ? 'orphaned' : receipt.duplicate ? 'duplicate' : 'processed',
    });
    return receipt;
  }
}
