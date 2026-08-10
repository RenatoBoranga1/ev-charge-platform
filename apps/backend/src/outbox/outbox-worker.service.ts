import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { OutboxStatus, type OutboxEvent, type Prisma } from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { operationTracer } from '../observability/tracing/operation-tracer';
import { RuntimeStateService } from '../runtime/runtime-state.service';
import { EventBus, type EventEnvelope } from './event-bus/event-bus';
import { OutboxLeaseLostError, OutboxRepository } from './outbox.repository';

interface LeaseHeartbeat {
  lost(): boolean;
  stop(): Promise<void>;
}

@Injectable()
export class OutboxWorkerService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new SafeLogger(OutboxWorkerService.name);
  private loopPromise?: Promise<void>;
  private stopping = false;
  private wake?: () => void;

  constructor(
    private readonly repository: OutboxRepository,
    private readonly eventBus: EventBus,
    private readonly runtime: RuntimeStateService,
  ) {}

  onApplicationBootstrap(): void {
    if (!environment.outboxWorkerEnabled) return;
    this.runtime.setComponentReady('outbox-worker', true);
    this.loopPromise = this.runLoop().catch((error: unknown) => {
      this.runtime.setComponentReady('outbox-worker', false);
      this.logger.event('error', 'outbox.worker.stopped', {
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    if (!environment.outboxWorkerEnabled) return;
    this.stopping = true;
    this.runtime.setComponentReady('outbox-worker', false);
    this.wake?.();
    await this.loopPromise;
  }

  async runOnce(now = new Date()): Promise<number> {
    const events = await this.repository.claimBatch(
      environment.instanceId,
      now,
      environment.outboxBatchSize,
      environment.outboxLeaseMs,
      environment.outboxMaxAttempts,
    );
    for (const event of events) {
      if (this.stopping) break;
      await this.process(event);
    }
    await this.refreshMetrics(new Date());
    return events.length;
  }

  private async runLoop(): Promise<void> {
    try {
      while (!this.stopping) {
        try {
          await this.runOnce();
          this.runtime.setComponentReady('outbox-worker', true);
        } catch (error) {
          this.runtime.setComponentReady('outbox-worker', false);
          this.logger.event('error', 'outbox.worker.poll_failed', {
            errorName: error instanceof Error ? error.name : 'UnknownError',
          });
        }
        if (!this.stopping) await this.wait(environment.outboxPollIntervalMs);
      }
    } finally {
      const released = await this.repository.releaseOwnedLeases(environment.instanceId, new Date());
      this.logger.event('info', 'outbox.worker.shutdown', { released });
    }
  }

  private async process(event: OutboxEvent): Promise<void> {
    const releaseOperation = this.runtime.beginOperation();
    const startedAt = performance.now();
    const heartbeat = this.startHeartbeat(event.id);
    try {
      const receipt = await operationTracer.run(
        'outbox.publish',
        {
          'messaging.event_id': event.id,
          'messaging.event_type': event.eventType,
          'messaging.schema_version': event.schemaVersion,
        },
        () => this.eventBus.publish(this.envelope(event)),
      );
      await heartbeat.stop();
      if (heartbeat.lost()) throw new OutboxLeaseLostError();
      await this.repository.markPublished(event.id, environment.instanceId, new Date());
      applicationMetrics.increment('outbox_events_published_total');
      applicationMetrics.observe(
        'outbox_processing_duration_seconds',
        (performance.now() - startedAt) / 1_000,
        { result: 'success' },
      );
      this.logger.event('info', 'outbox.event.published', {
        eventId: event.id,
        eventType: event.eventType,
        result: receipt.duplicate ? 'duplicate' : 'published',
      });
    } catch (error) {
      await heartbeat.stop();
      applicationMetrics.increment('outbox_events_failed_total');
      applicationMetrics.observe(
        'outbox_processing_duration_seconds',
        (performance.now() - startedAt) / 1_000,
        { result: 'error' },
      );
      await this.recordFailure(event, error);
    } finally {
      releaseOperation();
    }
  }

  private async recordFailure(event: OutboxEvent, error: unknown): Promise<void> {
    try {
      const failure = await this.repository.markFailed(
        event.id,
        environment.instanceId,
        new Date(),
        error,
        environment.outboxMaxAttempts,
        environment.outboxBaseBackoffMs,
        environment.outboxMaxBackoffMs,
      );
      this.logger.event(failure.status === OutboxStatus.DEAD_LETTER ? 'error' : 'warn', 'outbox.event.failed', {
        attempts: failure.attempts,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        eventId: event.id,
        eventType: event.eventType,
        result: failure.status,
      });
    } catch (markError) {
      this.logger.event('error', 'outbox.event.failure_persist_failed', {
        errorName: markError instanceof Error ? markError.name : 'UnknownError',
        eventId: event.id,
      });
    }
  }

  private envelope(event: OutboxEvent): EventEnvelope {
    if (!this.isRecord(event.payload)) throw new Error('Outbox payload must be a JSON object.');
    return {
      aggregateId: event.aggregateId,
      aggregateType: event.aggregateType,
      correlationId: event.correlationId ?? undefined,
      eventId: event.id,
      eventType: event.eventType,
      occurredAt: event.occurredAt.toISOString(),
      payload: event.payload,
      schemaVersion: event.schemaVersion,
      tenantId: event.tenantId,
    };
  }

  private isRecord(value: Prisma.JsonValue): value is Prisma.JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private startHeartbeat(eventId: string): LeaseHeartbeat {
    let leaseLost = false;
    let renewal = Promise.resolve();
    const timer = setInterval(() => {
      renewal = renewal
        .then(() =>
          this.repository.renewLease(
            eventId,
            environment.instanceId,
            new Date(),
            environment.outboxLeaseMs,
          ),
        )
        .catch((error: unknown) => {
          leaseLost = true;
          this.logger.event('warn', 'outbox.lease.renew_failed', {
            errorName: error instanceof Error ? error.name : 'UnknownError',
            eventId,
          });
        });
    }, Math.max(100, Math.floor(environment.outboxLeaseMs / 3)));
    timer.unref();
    return {
      lost: () => leaseLost,
      stop: async () => {
        clearInterval(timer);
        await renewal;
      },
    };
  }

  private async refreshMetrics(now: Date): Promise<void> {
    const backlog = await this.repository.backlog();
    applicationMetrics.setGauge('outbox_events_pending', backlog.pending);
    applicationMetrics.setGauge('outbox_dlq_events', backlog.deadLetter);
    applicationMetrics.setGauge(
      'outbox_oldest_pending_age_seconds',
      backlog.oldestPendingAt
        ? Math.max(0, (now.getTime() - backlog.oldestPendingAt.getTime()) / 1_000)
        : 0,
    );
  }

  private wait(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = undefined;
        resolve();
      }, milliseconds);
      timer.unref();
      this.wake = () => {
        clearTimeout(timer);
        this.wake = undefined;
        resolve();
      };
    });
  }
}
