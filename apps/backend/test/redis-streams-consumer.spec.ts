import { environment } from '../src/config/environment';
import { applicationMetrics } from '../src/observability/metrics/prometheus-metrics.service';
import type { EventEnvelope } from '../src/outbox/event-bus/event-bus';
import { RedisStreamsConsumer } from '../src/outbox/event-bus/redis-streams-consumer';
import type {
  EventProcessingReceipt,
  IdempotentEventProcessor,
  TransactionalEventHandler,
} from '../src/outbox/idempotent-event-processor';
import type { RedisService } from '../src/redis/redis.service';

const event = (overrides: Partial<EventEnvelope> = {}): EventEnvelope => ({
  aggregateId: 'aggregate-1',
  aggregateType: 'ChargingSession',
  correlationId: 'correlation-1',
  eventId: '99999999-9999-4999-8999-999999999901',
  eventType: 'ChargingSessionCompleted',
  occurredAt: '2026-08-05T12:00:00.000Z',
  payload: { status: 'COMPLETED' },
  schemaVersion: 1,
  tenantId: '99999999-9999-4999-8999-999999999902',
  ...overrides,
});

function entry(messageId: string, message = event()): [string, string[]] {
  return [
    messageId,
    ['eventId', message.eventId, 'envelope', JSON.stringify(message)],
  ];
}

describe('RedisStreamsConsumer', () => {
  const originalMetrics = environment.metricsEnabled;
  let call: jest.Mock<Promise<unknown>, [string, ...string[]]>;
  let processEvent: jest.Mock<
    Promise<EventProcessingReceipt>,
    [string, EventEnvelope, TransactionalEventHandler]
  >;
  let consumer: RedisStreamsConsumer;
  const handler: TransactionalEventHandler = () =>
    Promise.resolve({ projection: 'updated' });

  beforeEach(() => {
    environment.metricsEnabled = true;
    applicationMetrics.resetForTests();
    call = jest.fn<Promise<unknown>, [string, ...string[]]>();
    processEvent = jest
      .fn<
        Promise<EventProcessingReceipt>,
        [string, EventEnvelope, TransactionalEventHandler]
      >()
      .mockResolvedValue({
        duplicate: false,
        processedAt: new Date('2026-08-05T12:00:00.000Z'),
        result: { projection: 'updated' },
      });
    consumer = new RedisStreamsConsumer(
      { client: { call } } as unknown as RedisService,
      { process: processEvent } as unknown as IdempotentEventProcessor,
    );
  });

  afterEach(() => {
    environment.metricsEnabled = originalMetrics;
    applicationMetrics.resetForTests();
  });

  it('claims abandoned messages, reads fresh entries and acknowledges both', async () => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0-0', [entry('1000-0')], []])
      .mockResolvedValueOnce([
        ['solis:outbox:v1', [entry('1001-0', event({ eventId: '99999999-9999-4999-8999-999999999903' }))]],
      ])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    processEvent
      .mockResolvedValueOnce({
        duplicate: false,
        processedAt: new Date(),
        result: null,
      })
      .mockResolvedValueOnce({
        duplicate: true,
        processedAt: new Date(),
        result: null,
      });

    await expect(
      consumer.poll(
        {
          batchSize: 2,
          blockMs: 10,
          consumerName: 'billing.projection',
          groupName: 'billing',
          minimumIdleMs: 1_000,
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).resolves.toEqual({ acknowledged: 2, claimed: 1, failed: 0, received: 2 });

    expect(processEvent).toHaveBeenCalledTimes(2);
    expect(call).toHaveBeenCalledWith(
      'XACK',
      'solis:outbox:v1',
      'billing',
      '1000-0',
    );
    const metrics = applicationMetrics.render();
    expect(metrics).toContain('event_consumer_acknowledged_total');
    expect(metrics).toContain('result="duplicate"');
    expect(metrics).toContain('event_consumer_pending_claimed{consumer="billing.projection"} 1');
  });

  it('leaves a failed message pending for retry and does not acknowledge it', async () => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0-0', [], []])
      .mockResolvedValueOnce([['solis:outbox:v1', [entry('1000-0')]]]);
    processEvent.mockRejectedValueOnce(new Error('effect failed'));

    await expect(
      consumer.poll(
        {
          consumerName: 'billing.projection',
          groupName: 'billing',
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).resolves.toEqual({ acknowledged: 0, claimed: 0, failed: 1, received: 1 });

    expect(call).not.toHaveBeenCalledWith(
      'XACK',
      expect.any(String),
      expect.any(String),
      expect.any(String),
    );
    expect(applicationMetrics.render()).toContain('event_consumer_failures_total');
  });

  it('rejects malformed or mismatched messages without acknowledgment', async () => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0-0', [entry('1000-0')], []])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('BUSYGROUP Consumer Group name already exists'))
      .mockResolvedValueOnce([
        '0-0',
        [['1001-0', ['eventId', 'different', 'envelope', JSON.stringify(event())]]],
        [],
      ]);
    processEvent.mockResolvedValue({
      duplicate: false,
      processedAt: new Date(),
      result: null,
    });

    const first = await consumer.poll(
      {
        batchSize: 1,
        consumerName: 'billing.projection',
        groupName: 'billing',
        streamKey: 'solis:outbox:v1',
      },
      handler,
    );
    const second = await consumer.poll(
      {
        batchSize: 1,
        consumerName: 'billing.projection',
        groupName: 'billing',
        streamKey: 'solis:outbox:v1',
      },
      handler,
    );

    expect(first.acknowledged).toBe(1);
    expect(second).toEqual({ acknowledged: 0, claimed: 1, failed: 1, received: 1 });
    expect(processEvent).toHaveBeenCalledTimes(1);
  });

  it('accepts an existing group on every poll and validates options', async () => {
    call
      .mockRejectedValueOnce(new Error('BUSYGROUP Consumer Group name already exists'))
      .mockResolvedValueOnce(['0-0', [], []])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('BUSYGROUP Consumer Group name already exists'))
      .mockResolvedValueOnce(['0-0', [], []])
      .mockResolvedValueOnce([]);

    await consumer.poll(
      {
        consumerName: 'billing.projection',
        groupName: 'billing',
        streamKey: 'solis:outbox:v1',
      },
      handler,
    );
    await consumer.poll(
      {
        consumerName: 'billing.projection',
        groupName: 'billing',
        streamKey: 'solis:outbox:v1',
      },
      handler,
    );
    expect(call.mock.calls.filter(([command]) => command === 'XGROUP')).toHaveLength(2);

    await expect(
      consumer.poll(
        {
          batchSize: 0,
          consumerName: 'billing.projection',
          groupName: 'billing',
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).rejects.toThrow('Expected an integer between 1 and 500');
  });

  it.each([
    ['missing envelope', ['eventId', event().eventId]],
    ['non-object envelope', ['eventId', event().eventId, 'envelope', '[]']],
    [
      'missing required fields',
      ['eventId', event().eventId, 'envelope', JSON.stringify({ payload: {} })],
    ],
    [
      'invalid payload',
      [
        'eventId',
        event().eventId,
        'envelope',
        JSON.stringify({ ...event(), payload: [] }),
      ],
    ],
  ])('leaves %s pending', async (_case, fields) => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0-0', [['1000-0', fields]], []]);

    await expect(
      consumer.poll(
        {
          batchSize: 1,
          consumerName: 'billing.projection',
          groupName: 'billing',
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).resolves.toEqual({ acknowledged: 0, claimed: 1, failed: 1, received: 1 });
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('ignores malformed Redis response tuples and rejects invalid names', async () => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0-0', [['bad', [1]]], []])
      .mockResolvedValueOnce(['invalid-stream-shape']);

    await expect(
      consumer.poll(
        {
          consumerName: 'billing.projection',
          groupName: 'billing',
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).resolves.toEqual({ acknowledged: 0, claimed: 0, failed: 0, received: 0 });
    await expect(
      consumer.poll(
        {
          consumerName: 'invalid consumer name',
          groupName: 'billing',
          streamKey: 'solis:outbox:v1',
        },
        handler,
      ),
    ).rejects.toThrow('Consumer name is invalid');
  });

  it('rejects an oversized serialized envelope before processing', async () => {
    call
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce([
        '0-0',
        [
          [
            '1000-0',
            ['eventId', event().eventId, 'envelope', 'x'.repeat(256 * 1024 + 1)],
          ],
        ],
        [],
      ]);

    const result = await consumer.poll(
      {
        batchSize: 1,
        consumerName: 'billing.projection',
        groupName: 'billing',
        streamKey: 'solis:outbox:v1',
      },
      handler,
    );

    expect(result.failed).toBe(1);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it('propagates group creation failures other than BUSYGROUP', async () => {
    const unavailable = new Error('Redis unavailable');
    call.mockRejectedValueOnce(unavailable);

    await expect(
      consumer.ensureGroup('solis:outbox:v1', 'billing'),
    ).rejects.toBe(unavailable);
  });
});
