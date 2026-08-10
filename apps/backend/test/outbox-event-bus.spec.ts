import { environment } from '../src/config/environment';
import {
  EventBusConflictError,
  type EventEnvelope,
  serializeEventEnvelope,
} from '../src/outbox/event-bus/event-bus';
import { InMemoryEventBus } from '../src/outbox/event-bus/in-memory-event-bus';
import { RedisStreamsEventBus } from '../src/outbox/event-bus/redis-streams-event-bus';
import type { RedisService } from '../src/redis/redis.service';

const event = (overrides: Partial<EventEnvelope> = {}): EventEnvelope => ({
  aggregateId: 'aggregate-1',
  aggregateType: 'ChargingSession',
  correlationId: 'correlation-1',
  eventId: '11111111-1111-4111-8111-111111111111',
  eventType: 'ChargingSessionStarted',
  occurredAt: '2026-08-05T12:00:00.000Z',
  payload: { status: 'CHARGING' },
  schemaVersion: 1,
  tenantId: '22222222-2222-4222-8222-222222222222',
  ...overrides,
});

describe('EventBus envelope and adapters', () => {
  const originalMetricsEnabled = environment.metricsEnabled;
  const originalStreamKey = environment.outboxStreamKey;
  const originalStreamMaxLength = environment.outboxStreamMaxLength;

  afterEach(() => {
    environment.metricsEnabled = originalMetricsEnabled;
    environment.outboxStreamKey = originalStreamKey;
    environment.outboxStreamMaxLength = originalStreamMaxLength;
    jest.restoreAllMocks();
  });

  it('publishes an envelope once in memory and returns the prior receipt on retry', async () => {
    const bus = new InMemoryEventBus();
    const first = await bus.publish(event());
    const duplicate = await bus.publish(event());

    expect(first).toEqual({ duplicate: false, messageId: 'memory-1' });
    expect(duplicate).toEqual({ duplicate: true, messageId: 'memory-1' });
    expect(bus.events()).toEqual(['11111111-1111-4111-8111-111111111111']);
  });

  it('detects a reused event ID with a different immutable envelope', async () => {
    const bus = new InMemoryEventBus();
    await bus.publish(event());
    await expect(bus.publish(event({ payload: { status: 'COMPLETED' } }))).rejects.toThrow(
      EventBusConflictError,
    );
  });

  it('uses canonical JSON so property order does not change event identity', () => {
    const first = serializeEventEnvelope(
      event({ payload: { items: [{ a: 1, b: 2 }], nested: { a: 1, b: 2 }, status: 'CHARGING' } }),
    );
    const reordered = serializeEventEnvelope(
      event({ payload: { status: 'CHARGING', nested: { b: 2, a: 1 }, items: [{ b: 2, a: 1 }] } }),
    );

    expect(reordered).toEqual(first);
  });

  it('rejects invalid versions, unbounded fields and oversized payloads', () => {
    expect(() => serializeEventEnvelope(event({ schemaVersion: 0 }))).toThrow(
      'schemaVersion must be a positive integer',
    );
    expect(() => serializeEventEnvelope(event({ eventType: 'x'.repeat(129) }))).toThrow(
      'fields must be bounded',
    );
    expect(() => serializeEventEnvelope(event({ correlationId: 'x'.repeat(129) }))).toThrow(
      'correlationId must be bounded',
    );
    expect(() =>
      serializeEventEnvelope(event({ payload: { data: 'x'.repeat(256 * 1024) } })),
    ).toThrow('exceeds the 256 KiB limit');
  });

  it('publishes atomically to Redis Streams and recognizes an idempotent retry', async () => {
    environment.metricsEnabled = true;
    environment.outboxStreamKey = 'solis:test:outbox';
    environment.outboxStreamMaxLength = 20_000;
    const serialized = serializeEventEnvelope(event());
    const evaluate = jest
      .fn<Promise<unknown>, [string, number, ...string[]]>()
      .mockResolvedValueOnce([`1000-0|${serialized.hash}`, '0'])
      .mockResolvedValueOnce([`1000-0|${serialized.hash}`, '1']);
    const bus = new RedisStreamsEventBus({ client: { eval: evaluate } } as unknown as RedisService);

    await expect(bus.publish(event())).resolves.toEqual({
      duplicate: false,
      messageId: '1000-0',
    });
    await expect(bus.publish(event())).resolves.toEqual({
      duplicate: true,
      messageId: '1000-0',
    });
    expect(evaluate).toHaveBeenCalledWith(
      expect.any(String),
      2,
      'solis:test:outbox',
      'solis:test:outbox:published',
      event().eventId,
      '20000',
      serialized.value,
      serialized.hash,
    );
  });

  it('fails closed on conflicting, malformed or failed Redis publication', async () => {
    const serialized = serializeEventEnvelope(event());
    const evaluate = jest.fn<Promise<unknown>, [string, number, ...string[]]>();
    const bus = new RedisStreamsEventBus({ client: { eval: evaluate } } as unknown as RedisService);

    evaluate.mockResolvedValueOnce(['1000-0|different-hash', '1']);
    await expect(bus.publish(event())).rejects.toThrow(EventBusConflictError);
    evaluate.mockResolvedValueOnce(['malformed']);
    await expect(bus.publish(event())).rejects.toThrow('invalid publish result');
    const unavailable = new Error('Redis unavailable');
    evaluate.mockRejectedValueOnce(unavailable);
    await expect(bus.publish(event())).rejects.toBe(unavailable);
    expect(serialized.hash).toHaveLength(64);
  });
});
