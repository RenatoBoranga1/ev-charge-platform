import { OutboxStatus, type OutboxEvent } from '@solis/database';

import { environment } from '../src/config/environment';
import { applicationMetrics } from '../src/observability/metrics/prometheus-metrics.service';
import { type EventBus, type EventEnvelope, type EventPublishReceipt } from '../src/outbox/event-bus/event-bus';
import { OutboxWorkerService } from '../src/outbox/outbox-worker.service';
import {
  outboxBackoffDelayMs,
  type OutboxFailureResult,
  type OutboxRepository,
} from '../src/outbox/outbox.repository';
import type { RuntimeStateService } from '../src/runtime/runtime-state.service';

function event(overrides: Partial<OutboxEvent> = {}): OutboxEvent {
  const now = new Date('2026-08-05T12:00:00.000Z');
  return {
    aggregateId: 'aggregate-1',
    aggregateType: 'ChargingSession',
    attempts: 1,
    availableAt: now,
    correlationId: 'correlation-1',
    createdAt: now,
    discardedAt: null,
    discardedBy: null,
    discardReason: null,
    eventType: 'ChargingSessionStarted',
    id: '11111111-1111-4111-8111-111111111111',
    lastError: null,
    lockedAt: now,
    lockedBy: 'worker-1',
    lockExpiresAt: new Date(now.getTime() + 30_000),
    occurredAt: now,
    payload: { status: 'CHARGING' },
    publishedAt: null,
    schemaVersion: 1,
    status: OutboxStatus.PROCESSING,
    tenantId: '22222222-2222-4222-8222-222222222222',
    ...overrides,
  };
}

describe('OutboxWorkerService', () => {
  const original = {
    instanceId: environment.instanceId,
    metricsEnabled: environment.metricsEnabled,
    outboxBaseBackoffMs: environment.outboxBaseBackoffMs,
    outboxBatchSize: environment.outboxBatchSize,
    outboxLeaseMs: environment.outboxLeaseMs,
    outboxMaxAttempts: environment.outboxMaxAttempts,
    outboxMaxBackoffMs: environment.outboxMaxBackoffMs,
    outboxPollIntervalMs: environment.outboxPollIntervalMs,
    outboxWorkerEnabled: environment.outboxWorkerEnabled,
  };

  let backlog: jest.Mock<
    Promise<{ deadLetter: number; oldestPendingAt?: Date; pending: number }>,
    []
  >;
  let claimBatch: jest.Mock<Promise<OutboxEvent[]>, [string, Date, number, number, number]>;
  let markFailed: jest.Mock<Promise<OutboxFailureResult>, [string, string, Date, unknown, number, number, number]>;
  let markPublished: jest.Mock<Promise<void>, [string, string, Date]>;
  let releaseOwnedLeases: jest.Mock<Promise<number>, [string, Date]>;
  let renewLease: jest.Mock<Promise<void>, [string, string, Date, number]>;
  let publish: jest.Mock<Promise<EventPublishReceipt>, [EventEnvelope]>;
  let releaseOperation: jest.Mock<void, []>;
  let setComponentReady: jest.Mock<void, [string, boolean]>;
  let worker: OutboxWorkerService;

  beforeEach(() => {
    Object.assign(environment, {
      instanceId: 'worker-1',
      metricsEnabled: true,
      outboxBaseBackoffMs: 1_000,
      outboxBatchSize: 25,
      outboxLeaseMs: 30_000,
      outboxMaxAttempts: 3,
      outboxMaxBackoffMs: 30_000,
      outboxPollIntervalMs: 10_000,
      outboxWorkerEnabled: false,
    });
    applicationMetrics.resetForTests();
    backlog = jest.fn<
      Promise<{ deadLetter: number; oldestPendingAt?: Date; pending: number }>,
      []
    >().mockResolvedValue({ deadLetter: 0, pending: 0 });
    claimBatch = jest.fn<Promise<OutboxEvent[]>, [string, Date, number, number, number]>().mockResolvedValue([event()]);
    markFailed = jest.fn<Promise<OutboxFailureResult>, [string, string, Date, unknown, number, number, number]>().mockResolvedValue({
      attempts: 1,
      availableAt: new Date('2026-08-05T12:00:01.000Z'),
      status: OutboxStatus.FAILED,
    });
    markPublished = jest.fn<Promise<void>, [string, string, Date]>().mockResolvedValue(undefined);
    releaseOwnedLeases = jest.fn<Promise<number>, [string, Date]>().mockResolvedValue(0);
    renewLease = jest.fn<Promise<void>, [string, string, Date, number]>().mockResolvedValue(undefined);
    publish = jest.fn<Promise<EventPublishReceipt>, [EventEnvelope]>().mockResolvedValue({ duplicate: false, messageId: '1000-0' });
    releaseOperation = jest.fn<void, []>();
    setComponentReady = jest.fn<void, [string, boolean]>();
    const repository = {
      backlog,
      claimBatch,
      markFailed,
      markPublished,
      releaseOwnedLeases,
      renewLease,
    } as unknown as OutboxRepository;
    const eventBus = { publish } as unknown as EventBus;
    const runtime = {
      beginOperation: jest.fn<() => void, []>().mockReturnValue(releaseOperation),
      setComponentReady,
    } as unknown as RuntimeStateService;
    worker = new OutboxWorkerService(repository, eventBus, runtime);
  });

  afterEach(() => {
    Object.assign(environment, original);
    applicationMetrics.resetForTests();
    jest.useRealTimers();
  });

  it('claims, publishes and confirms an event exactly once', async () => {
    await expect(worker.runOnce(new Date('2026-08-05T12:00:00.000Z'))).resolves.toBe(1);

    expect(claimBatch).toHaveBeenCalledWith(
      'worker-1',
      new Date('2026-08-05T12:00:00.000Z'),
      25,
      30_000,
      3,
    );
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: event().id,
        payload: { status: 'CHARGING' },
        schemaVersion: 1,
      }),
    );
    expect(markPublished).toHaveBeenCalledWith(event().id, 'worker-1', expect.any(Date));
    expect(markFailed).not.toHaveBeenCalled();
    expect(releaseOperation).toHaveBeenCalledTimes(1);
    const metrics = applicationMetrics.render();
    expect(metrics).toContain('outbox_events_published_total 1');
    expect(metrics).toContain('outbox_events_pending 0');
  });

  it('schedules retry without exposing an error message when publication fails', async () => {
    publish.mockRejectedValue(new TypeError('secret=must-not-be-logged'));

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(markPublished).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith(
      event().id,
      'worker-1',
      expect.any(Date),
      expect.any(TypeError),
      3,
      1_000,
      30_000,
    );
    expect(applicationMetrics.render()).toContain('outbox_events_failed_total 1');
  });

  it('rejects a non-object payload through the normal retry path', async () => {
    claimBatch.mockResolvedValue([event({ payload: ['not-an-object'] })]);

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(publish).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalled();
  });

  it('renews a long publication lease and treats a lost lease as a retry', async () => {
    jest.useFakeTimers();
    environment.outboxLeaseMs = 300;
    let resolvePublish: (receipt: EventPublishReceipt) => void = () => undefined;
    publish.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    renewLease.mockRejectedValueOnce(new Error('lease lost'));

    const running = worker.runOnce();
    await jest.advanceTimersByTimeAsync(101);
    expect(renewLease).toHaveBeenCalled();
    resolvePublish({ duplicate: false, messageId: '1000-0' });
    await running;

    expect(markPublished).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalled();
  });

  it('starts only when enabled and releases owned leases during shutdown', async () => {
    claimBatch.mockResolvedValue([]);
    environment.outboxWorkerEnabled = true;
    worker.onApplicationBootstrap();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await worker.beforeApplicationShutdown();

    expect(setComponentReady).toHaveBeenCalledWith('outbox-worker', true);
    expect(setComponentReady).toHaveBeenLastCalledWith('outbox-worker', false);
    expect(releaseOwnedLeases).toHaveBeenCalledWith('worker-1', expect.any(Date));
  });

  it('does nothing when bootstrap and shutdown are disabled', async () => {
    worker.onApplicationBootstrap();
    await worker.beforeApplicationShutdown();

    expect(setComponentReady).not.toHaveBeenCalled();
    expect(claimBatch).not.toHaveBeenCalled();
    expect(releaseOwnedLeases).not.toHaveBeenCalled();
  });

  it('reports duplicate delivery and a bounded oldest pending age', async () => {
    publish.mockResolvedValue({ duplicate: true, messageId: '1000-0' });
    backlog.mockResolvedValue({
      deadLetter: 2,
      oldestPendingAt: new Date(Date.now() + 60_000),
      pending: 3,
    });

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(markPublished).toHaveBeenCalled();
    const metrics = applicationMetrics.render();
    expect(metrics).toContain('outbox_dlq_events 2');
    expect(metrics).toContain('outbox_oldest_pending_age_seconds 0');
  });

  it('uses the dead-letter path for a non-Error publication failure', async () => {
    publish.mockRejectedValue('untyped failure');
    markFailed.mockResolvedValue({
      attempts: 3,
      availableAt: new Date('2026-08-05T12:00:01.000Z'),
      status: OutboxStatus.DEAD_LETTER,
    });

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(markFailed).toHaveBeenCalledWith(
      event().id,
      'worker-1',
      expect.any(Date),
      'untyped failure',
      3,
      1_000,
      30_000,
    );
  });

  it('contains failures while persisting retry state', async () => {
    publish.mockRejectedValue(new Error('publish failed'));
    markFailed.mockRejectedValue('lease persistence failed');

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(releaseOperation).toHaveBeenCalledTimes(1);
  });

  it('publishes an envelope without an optional correlation id', async () => {
    claimBatch.mockResolvedValue([event({ correlationId: null })]);

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: undefined }),
    );
  });

  it('stops processing a claimed batch once shutdown has started', async () => {
    Reflect.set(worker, 'stopping', true);

    await expect(worker.runOnce()).resolves.toBe(1);

    expect(publish).not.toHaveBeenCalled();
  });

  it.each([new Error('poll failure'), 'untyped poll failure'])(
    'keeps the polling loop recoverable after %p',
    async (failure) => {
      claimBatch.mockRejectedValueOnce(failure).mockResolvedValue([]);
      environment.outboxWorkerEnabled = true;
      worker.onApplicationBootstrap();
      await new Promise<void>((resolve) => setImmediate(resolve));
      await worker.beforeApplicationShutdown();

      expect(setComponentReady).toHaveBeenCalledWith('outbox-worker', false);
      expect(releaseOwnedLeases).toHaveBeenCalled();
    },
  );

  it('marks readiness false when final lease release stops the loop', async () => {
    claimBatch.mockResolvedValue([]);
    releaseOwnedLeases.mockRejectedValue(new Error('release failed'));
    environment.outboxWorkerEnabled = true;
    worker.onApplicationBootstrap();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await worker.beforeApplicationShutdown();

    expect(setComponentReady).toHaveBeenLastCalledWith('outbox-worker', false);
  });

  it('handles a non-Error heartbeat renewal failure', async () => {
    jest.useFakeTimers();
    environment.outboxLeaseMs = 300;
    let resolvePublish: (receipt: EventPublishReceipt) => void = () => undefined;
    publish.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );
    renewLease.mockRejectedValueOnce('lease lost');

    const running = worker.runOnce();
    await jest.advanceTimersByTimeAsync(101);
    resolvePublish({ duplicate: false, messageId: '1000-0' });
    await running;

    expect(markPublished).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalled();
  });

  it('uses capped exponential backoff', () => {
    expect(outboxBackoffDelayMs(1, 1_000, 10_000)).toBe(1_000);
    expect(outboxBackoffDelayMs(3, 1_000, 10_000)).toBe(4_000);
    expect(outboxBackoffDelayMs(10, 1_000, 10_000)).toBe(10_000);
  });
});
