import { Injectable } from '@nestjs/common';
import { Prisma } from '@solis/database';
import { SafeLogger } from '../../common/safe-logger';
import { applicationMetrics } from '../../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../../redis/redis.service';
import {
  IdempotentEventProcessor,
  type TransactionalEventHandler,
} from '../idempotent-event-processor';
import {
  type EventEnvelope,
  serializeEventEnvelope,
} from './event-bus';

type RedisEntry = [messageId: string, fields: string[]];

export interface RedisStreamConsumerOptions {
  batchSize?: number;
  blockMs?: number;
  consumerName: string;
  groupName: string;
  memberName?: string;
  minimumIdleMs?: number;
  streamKey: string;
}

export interface RedisStreamPollResult {
  acknowledged: number;
  claimed: number;
  failed: number;
  received: number;
}

function boundedName(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(normalized)) {
    throw new Error(`${field} is invalid or exceeds 128 characters.`);
  }
  return normalized;
}

function positiveInteger(value: number | undefined, fallback: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0 || value > maximum) {
    throw new Error(`Expected an integer between 1 and ${maximum}.`);
  }
  return value;
}

function redisEntries(value: unknown): RedisEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): RedisEntry[] => {
    if (
      !Array.isArray(entry) ||
      typeof entry[0] !== 'string' ||
      !Array.isArray(entry[1]) ||
      !entry[1].every((field) => typeof field === 'string')
    ) {
      return [];
    }
    return [[entry[0], entry[1]]];
  });
}

function readEntries(response: unknown): RedisEntry[] {
  if (!Array.isArray(response)) return [];
  return response.flatMap((stream): RedisEntry[] => {
    if (!Array.isArray(stream)) return [];
    return redisEntries(stream[1]);
  });
}

function claimedEntries(response: unknown): RedisEntry[] {
  if (!Array.isArray(response)) return [];
  return redisEntries(response[1]);
}

function fieldMap(fields: string[]): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index + 1 < fields.length; index += 2) {
    result.set(fields[index]!, fields[index + 1]!);
  }
  return result;
}

function parseEnvelope(messageId: string, fields: string[]): EventEnvelope {
  const values = fieldMap(fields);
  const serialized = values.get('envelope');
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > 256 * 1024) {
    throw new Error('Redis Stream envelope is missing or exceeds 256 KiB.');
  }
  const parsed: unknown = JSON.parse(serialized);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Redis Stream envelope must be an object.');
  }
  const candidate = parsed as Partial<EventEnvelope>;
  const stringFields = [
    candidate.aggregateId,
    candidate.aggregateType,
    candidate.eventId,
    candidate.eventType,
    candidate.occurredAt,
    candidate.tenantId,
  ];
  if (stringFields.some((value) => typeof value !== 'string')) {
    throw new Error('Redis Stream envelope has invalid required fields.');
  }
  if (
    !candidate.payload ||
    typeof candidate.payload !== 'object' ||
    Array.isArray(candidate.payload)
  ) {
    throw new Error('Redis Stream envelope payload must be an object.');
  }
  const envelope = candidate as EventEnvelope;
  serializeEventEnvelope(envelope);
  if (values.get('eventId') !== envelope.eventId) {
    throw new Error(`Redis Stream message ${messageId} has a mismatched event ID.`);
  }
  return envelope;
}

@Injectable()
export class RedisStreamsConsumer {
  private readonly logger = new SafeLogger(RedisStreamsConsumer.name);

  constructor(
    private readonly redis: RedisService,
    private readonly processor: IdempotentEventProcessor,
  ) {}

  async ensureGroup(streamKey: string, groupName: string): Promise<void> {
    const stream = boundedName(streamKey, 'Stream key');
    const group = boundedName(groupName, 'Consumer group');
    try {
      await this.redis.client.call('XGROUP', 'CREATE', stream, group, '0', 'MKSTREAM');
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('BUSYGROUP')) throw error;
    }
  }

  async poll(
    options: RedisStreamConsumerOptions,
    handler: TransactionalEventHandler,
  ): Promise<RedisStreamPollResult> {
    const stream = boundedName(options.streamKey, 'Stream key');
    const group = boundedName(options.groupName, 'Consumer group');
    const consumer = boundedName(options.consumerName, 'Consumer name');
    const member = boundedName(options.memberName ?? options.consumerName, 'Consumer member');
    const batchSize = positiveInteger(options.batchSize, 25, 500);
    const blockMs = positiveInteger(options.blockMs, 1_000, 60_000);
    const minimumIdleMs = positiveInteger(options.minimumIdleMs, 30_000, 3_600_000);
    await this.ensureGroup(stream, group);

    const claimedResponse = await this.redis.client.call(
      'XAUTOCLAIM',
      stream,
      group,
      member,
      String(minimumIdleMs),
      '0-0',
      'COUNT',
      String(batchSize),
    );
    const claimed = claimedEntries(claimedResponse);
    const remaining = Math.max(0, batchSize - claimed.length);
    const fresh =
      remaining === 0
        ? []
        : readEntries(
            await this.redis.client.call(
              'XREADGROUP',
              'GROUP',
              group,
              member,
              'COUNT',
              String(remaining),
              'BLOCK',
              String(blockMs),
              'STREAMS',
              stream,
              '>',
            ),
          );
    const entries = [...new Map([...claimed, ...fresh].map((entry) => [entry[0], entry])).values()];
    const result: RedisStreamPollResult = {
      acknowledged: 0,
      claimed: claimed.length,
      failed: 0,
      received: entries.length,
    };

    for (const [messageId, fields] of entries) {
      try {
        const envelope = parseEnvelope(messageId, fields);
        const receipt = await this.processor.process(consumer, envelope, handler);
        await this.redis.client.call('XACK', stream, group, messageId);
        result.acknowledged += 1;
        applicationMetrics.increment('event_consumer_acknowledged_total', {
          consumer,
          result: receipt.duplicate ? 'duplicate' : 'processed',
        });
      } catch (error) {
        result.failed += 1;
        applicationMetrics.increment('event_consumer_failures_total', { consumer });
        this.logger.event('error', 'event.consumer.failed', {
          consumer,
          errorCode:
            error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined,
          errorName: error instanceof Error ? error.name : 'UnknownError',
          messageId,
        });
      }
    }

    applicationMetrics.setGauge('event_consumer_pending_claimed', result.claimed, { consumer });
    return result;
  }
}
