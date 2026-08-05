import { Injectable } from '@nestjs/common';

import { environment } from '../../config/environment';
import { applicationMetrics } from '../../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../../redis/redis.service';
import {
  EventBus,
  EventBusConflictError,
  type EventEnvelope,
  type EventPublishReceipt,
  serializeEventEnvelope,
} from './event-bus';

const publishScript = `
local existing = redis.call('HGET', KEYS[2], ARGV[1])
if existing then
  return {existing, '1'}
end
local messageId = redis.call(
  'XADD', KEYS[1], 'MAXLEN', '~', ARGV[2], '*',
  'eventId', ARGV[1], 'envelope', ARGV[3]
)
local stored = messageId .. '|' .. ARGV[4]
redis.call('HSET', KEYS[2], ARGV[1], stored)
return {stored, '0'}
`;

@Injectable()
export class RedisStreamsEventBus extends EventBus {
  constructor(private readonly redis: RedisService) {
    super();
  }

  async publish(event: EventEnvelope): Promise<EventPublishReceipt> {
    const startedAt = performance.now();
    const serialized = serializeEventEnvelope(event);
    try {
      const result: unknown = await this.redis.client.eval(
        publishScript,
        2,
        environment.outboxStreamKey,
        `${environment.outboxStreamKey}:published`,
        event.eventId,
        String(environment.outboxStreamMaxLength),
        serialized.value,
        serialized.hash,
      );
      const [stored, duplicateFlag] = this.result(result);
      const separator = stored.lastIndexOf('|');
      if (separator <= 0 || stored.slice(separator + 1) !== serialized.hash) {
        throw new EventBusConflictError();
      }
      this.recordRedis('success', startedAt);
      return { duplicate: duplicateFlag === '1', messageId: stored.slice(0, separator) };
    } catch (error) {
      this.recordRedis('error', startedAt);
      throw error;
    }
  }

  private result(value: unknown): [string, string] {
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      typeof value[0] !== 'string' ||
      typeof value[1] !== 'string'
    ) {
      throw new Error('Redis Streams returned an invalid publish result.');
    }
    return [value[0], value[1]];
  }

  private recordRedis(result: 'error' | 'success', startedAt: number): void {
    applicationMetrics.increment('redis_operations_total', { operation: 'xadd', result });
    if (result === 'error') applicationMetrics.increment('redis_errors_total', { operation: 'xadd' });
    applicationMetrics.observe('redis_latency_seconds', (performance.now() - startedAt) / 1_000, {
      operation: 'xadd',
      result,
    });
  }
}
