import { randomUUID } from 'node:crypto';

import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type Redis from 'ioredis';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RedisService } from '../redis/redis.service';
import type { ChargingSessionMetrics } from './charging-session.presenter';

export interface ChargingRealtimeAudience {
  tenantId: string;
  userId: string;
}

export interface DistributedChargingRealtimeEvent {
  audience: ChargingRealtimeAudience;
  eventId: string;
  eventType: 'charging.metrics';
  metrics: ChargingSessionMetrics;
  occurredAt: string;
  originInstanceId: string;
}

export type ChargingRealtimeListener = (
  event: DistributedChargingRealtimeEvent,
) => void;

const channel = 'solis:realtime:charging:v1';
const maximumPayloadBytes = 16 * 1024;
const maximumPendingPublishes = 250;

function boundedId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9._:-]+$/.test(value)
  );
}

function finiteMetric(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isMetrics(value: unknown): value is ChargingSessionMetrics {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const metrics = value as Partial<ChargingSessionMetrics>;
  return (
    boundedId(metrics.sessionId) &&
    typeof metrics.status === 'string' &&
    metrics.status.length > 0 &&
    metrics.status.length <= 32 &&
    typeof metrics.occurredAt === 'string' &&
    Number.isFinite(Date.parse(metrics.occurredAt)) &&
    finiteMetric(metrics.currentPowerKw) &&
    finiteMetric(metrics.elapsedSeconds) &&
    finiteMetric(metrics.energyKwh) &&
    finiteMetric(metrics.estimatedBatteryPercent) &&
    metrics.estimatedBatteryPercent <= 100 &&
    finiteMetric(metrics.estimatedCost)
  );
}

function isEnvelope(value: unknown): value is DistributedChargingRealtimeEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const event = value as Partial<DistributedChargingRealtimeEvent>;
  return (
    event.eventType === 'charging.metrics' &&
    boundedId(event.eventId) &&
    boundedId(event.originInstanceId) &&
    typeof event.occurredAt === 'string' &&
    Number.isFinite(Date.parse(event.occurredAt)) &&
    !!event.audience &&
    boundedId(event.audience.tenantId) &&
    boundedId(event.audience.userId) &&
    isMetrics(event.metrics)
  );
}

function serializeEnvelope(event: DistributedChargingRealtimeEvent): string {
  if (!isEnvelope(event)) throw new Error('Charging realtime envelope is invalid.');
  const serialized = JSON.stringify(event);
  if (Buffer.byteLength(serialized, 'utf8') > maximumPayloadBytes) {
    throw new Error('Charging realtime envelope exceeds 16 KiB.');
  }
  return serialized;
}

@Injectable()
export class DistributedChargingRealtimeService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly listeners = new Set<ChargingRealtimeListener>();
  private readonly logger = new SafeLogger(DistributedChargingRealtimeService.name);
  private pendingPublishes = 0;
  private subscriber?: Redis;

  constructor(private readonly redis: RedisService) {}

  async onApplicationBootstrap(): Promise<void> {
    const subscriber = this.redis.client.duplicate({
      enableOfflineQueue: false,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    await subscriber.connect();
    subscriber.on('message', (receivedChannel, message) => {
      if (receivedChannel === channel) this.receive(message);
    });
    subscriber.on('error', (error) => {
      this.logger.event('error', 'realtime.subscriber.error', {
        errorName: error.name,
      });
    });
    await subscriber.subscribe(channel);
    this.subscriber = subscriber;
  }

  onModuleDestroy(): void {
    const subscriber = this.subscriber;
    this.subscriber = undefined;
    this.listeners.clear();
    if (!subscriber) return;
    subscriber.removeAllListeners();
    subscriber.disconnect(false);
  }

  subscribe(listener: ChargingRealtimeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async publish(
    metrics: ChargingSessionMetrics,
    audience: ChargingRealtimeAudience,
  ): Promise<void> {
    if (this.pendingPublishes >= maximumPendingPublishes) {
      applicationMetrics.increment('realtime_events_total', {
        event: 'charging_metrics',
        result: 'dropped_backpressure',
      });
      return;
    }
    const event: DistributedChargingRealtimeEvent = {
      audience,
      eventId: randomUUID(),
      eventType: 'charging.metrics',
      metrics,
      occurredAt: new Date().toISOString(),
      originInstanceId: environment.instanceId,
    };
    let serialized: string;
    try {
      serialized = serializeEnvelope(event);
    } catch (error) {
      this.recordFailure('validation', error);
      return;
    }

    this.pendingPublishes += 1;
    try {
      await this.redis.client.publish(channel, serialized);
      applicationMetrics.increment('realtime_events_total', {
        event: 'charging_metrics',
        result: 'published',
      });
    } catch (error) {
      this.recordFailure('publish', error);
    } finally {
      this.pendingPublishes = Math.max(0, this.pendingPublishes - 1);
    }
  }

  private receive(serialized: string): void {
    if (Buffer.byteLength(serialized, 'utf8') > maximumPayloadBytes) {
      this.recordFailure('payload_limit', new Error('Realtime payload too large.'));
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch (error) {
      this.recordFailure('parse', error);
      return;
    }
    if (!isEnvelope(parsed)) {
      this.recordFailure('validation', new Error('Invalid realtime envelope.'));
      return;
    }
    if (parsed.originInstanceId === environment.instanceId) return;
    for (const listener of this.listeners) listener(parsed);
    applicationMetrics.increment('realtime_events_total', {
      event: 'charging_metrics',
      result: 'received',
    });
  }

  private recordFailure(operation: string, error: unknown): void {
    applicationMetrics.increment('realtime_event_errors_total', { operation });
    this.logger.event('error', 'realtime.event.failed', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
      operation,
    });
  }
}
