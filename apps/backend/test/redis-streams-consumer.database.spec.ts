import { randomUUID } from 'node:crypto';

import { environment } from '../src/config/environment';
import { PrismaService } from '../src/database/prisma.service';
import {
  type EventEnvelope,
  serializeEventEnvelope,
} from '../src/outbox/event-bus/event-bus';
import { RedisStreamsConsumer } from '../src/outbox/event-bus/redis-streams-consumer';
import { RedisStreamsEventBus } from '../src/outbox/event-bus/redis-streams-event-bus';
import {
  IdempotentEventProcessor,
  type TransactionalEventHandler,
} from '../src/outbox/idempotent-event-processor';
import { RedisService } from '../src/redis/redis.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('Redis Streams consumer integration', () => {
  const prisma = new PrismaService();
  const redis = new RedisService();
  const processor = new IdempotentEventProcessor(prisma);
  const consumer = new RedisStreamsConsumer(redis, processor);
  const tenantId = randomUUID();
  const streamKey = `solis:test:consumer:${randomUUID()}`;
  const groupName = 'charging.projections';
  const originalStreamKey = environment.outboxStreamKey;
  const originalStreamMaxLength = environment.outboxStreamMaxLength;
  const handler: TransactionalEventHandler = async (event, transaction) => {
    await transaction.auditLog.create({
      data: {
        action: event.eventType,
        actorType: 'SYSTEM',
        correlationId: event.correlationId,
        entityId: event.eventId,
        entityType: 'RedisConsumerTest',
        tenantId,
      },
    });
    return { eventType: event.eventType };
  };

  const envelope = (eventId = randomUUID(), payload: Record<string, unknown> = { status: 'COMPLETED' }): EventEnvelope => ({
    aggregateId: randomUUID(),
    aggregateType: 'ChargingSession',
    correlationId: 'redis-consumer-integration',
    eventId,
    eventType: 'ChargingSessionCompleted',
    occurredAt: new Date().toISOString(),
    payload,
    schemaVersion: 1,
    tenantId,
  });

  beforeAll(async () => {
    await prisma.$connect();
    await redis.onModuleInit();
    await prisma.tenant.create({
      data: {
        id: tenantId,
        name: 'Redis Consumer Integration',
        slug: `redis-consumer-${tenantId}`,
      },
    });
    environment.outboxStreamKey = streamKey;
    environment.outboxStreamMaxLength = 1_000;
  });

  beforeEach(async () => {
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await redis.client.del(streamKey, `${streamKey}:published`);
  });

  afterAll(async () => {
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await redis.client.del(streamKey, `${streamKey}:published`);
    environment.outboxStreamKey = originalStreamKey;
    environment.outboxStreamMaxLength = originalStreamMaxLength;
    await redis.onModuleDestroy();
    await prisma.$disconnect();
  });

  it('acknowledges committed effects and deduplicates replayed entries', async () => {
    const bus = new RedisStreamsEventBus(redis);
    const message = envelope();
    await consumer.ensureGroup(streamKey, groupName);
    await bus.publish(message);

    const first = await consumer.poll(
      {
        batchSize: 10,
        blockMs: 5,
        consumerName: 'charging.projection',
        groupName,
        memberName: 'worker-a',
        minimumIdleMs: 10,
        streamKey,
      },
      handler,
    );
    expect(first).toEqual({ acknowledged: 1, claimed: 0, failed: 0, received: 1 });
    expect(await redis.client.xpending(streamKey, groupName)).toEqual(
      expect.arrayContaining([0]),
    );

    const serialized = serializeEventEnvelope(message);
    await redis.client.xadd(
      streamKey,
      '*',
      'eventId',
      message.eventId,
      'envelope',
      serialized.value,
    );
    const replay = await consumer.poll(
      {
        batchSize: 10,
        blockMs: 5,
        consumerName: 'charging.projection',
        groupName,
        memberName: 'worker-b',
        minimumIdleMs: 10,
        streamKey,
      },
      handler,
    );

    expect(replay).toEqual({ acknowledged: 1, claimed: 0, failed: 0, received: 1 });
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
    await expect(prisma.processedEvent.count({ where: { tenantId } })).resolves.toBe(1);
  });

  it('claims an abandoned entry after instance replacement', async () => {
    const bus = new RedisStreamsEventBus(redis);
    const message = envelope();
    await consumer.ensureGroup(streamKey, groupName);
    await bus.publish(message);
    await redis.client.call(
      'XREADGROUP',
      'GROUP',
      groupName,
      'crashed-worker',
      'COUNT',
      '1',
      'STREAMS',
      streamKey,
      '>',
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 15));

    const result = await consumer.poll(
      {
        batchSize: 10,
        blockMs: 5,
        consumerName: 'charging.projection',
        groupName,
        memberName: 'replacement-worker',
        minimumIdleMs: 1,
        streamKey,
      },
      handler,
    );

    expect(result).toEqual({ acknowledged: 1, claimed: 1, failed: 0, received: 1 });
    expect(await redis.client.xpending(streamKey, groupName)).toEqual(
      expect.arrayContaining([0]),
    );
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
  });

  it('leaves a conflicting replay pending and does not duplicate its effect', async () => {
    const bus = new RedisStreamsEventBus(redis);
    const message = envelope();
    await consumer.ensureGroup(streamKey, groupName);
    await bus.publish(message);
    await consumer.poll(
      {
        batchSize: 10,
        blockMs: 5,
        consumerName: 'charging.projection',
        groupName,
        memberName: 'worker-a',
        minimumIdleMs: 10,
        streamKey,
      },
      handler,
    );

    const conflict = { ...message, payload: { status: 'FAILED' } };
    await redis.client.xadd(
      streamKey,
      '*',
      'eventId',
      message.eventId,
      'envelope',
      serializeEventEnvelope(conflict).value,
    );
    const result = await consumer.poll(
      {
        batchSize: 10,
        blockMs: 5,
        consumerName: 'charging.projection',
        groupName,
        memberName: 'worker-b',
        minimumIdleMs: 10,
        streamKey,
      },
      handler,
    );

    expect(result).toEqual({ acknowledged: 0, claimed: 0, failed: 1, received: 1 });
    expect((await redis.client.xpending(streamKey, groupName))[0]).toBe(1);
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
  });
});
