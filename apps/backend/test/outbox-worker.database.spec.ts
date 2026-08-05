import { randomUUID } from 'node:crypto';

import { OutboxStatus } from '@solis/database';

import { runWithObservabilityContext } from '../src/common/observability-context';
import { environment } from '../src/config/environment';
import { PrismaService } from '../src/database/prisma.service';
import { EventBusConflictError, type EventEnvelope } from '../src/outbox/event-bus/event-bus';
import { RedisStreamsEventBus } from '../src/outbox/event-bus/redis-streams-event-bus';
import { OutboxEventPublisher } from '../src/outbox/outbox-event.publisher';
import { OutboxWorkerService } from '../src/outbox/outbox-worker.service';
import { OutboxLeaseLostError, OutboxRepository } from '../src/outbox/outbox.repository';
import { RedisService } from '../src/redis/redis.service';
import { RuntimeStateService } from '../src/runtime/runtime-state.service';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('Outbox worker persistence and Redis Streams integration', () => {
  const prisma = new PrismaService();
  const repository = new OutboxRepository(prisma);
  const publisher = new OutboxEventPublisher(prisma);
  const redis = new RedisService();
  const tenantId = randomUUID();
  const ownerA = `outbox-test-a-${randomUUID()}`;
  const ownerB = `outbox-test-b-${randomUUID()}`;
  const originalBatchSize = environment.outboxBatchSize;
  const originalStreamKey = environment.outboxStreamKey;
  const originalStreamMaxLength = environment.outboxStreamMaxLength;
  const streamKey = `solis:test:outbox:${randomUUID()}`;
  const clock = new Date('2000-01-01T00:00:00.000Z');

  beforeAll(async () => {
    await prisma.$connect();
    await redis.onModuleInit();
    await prisma.tenant.create({ data: { id: tenantId, name: 'Outbox Integration', slug: `outbox-${tenantId}` } });
    environment.outboxBatchSize = 1;
    environment.outboxStreamKey = streamKey;
    environment.outboxStreamMaxLength = 1_000;
  });

  beforeEach(async () => {
    await repository.releaseOwnedLeases(ownerA, clock);
    await repository.releaseOwnedLeases(ownerB, clock);
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.outboxEvent.deleteMany({ where: { tenantId } });
    await redis.client.del(streamKey, `${streamKey}:published`);
  });

  afterAll(async () => {
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.outboxEvent.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await redis.client.del(streamKey, `${streamKey}:published`);
    environment.outboxBatchSize = originalBatchSize;
    environment.outboxStreamKey = originalStreamKey;
    environment.outboxStreamMaxLength = originalStreamMaxLength;
    await redis.onModuleDestroy();
    await prisma.$disconnect();
  });

  async function createEvent(overrides: Record<string, unknown> = {}) {
    return prisma.outboxEvent.create({
      data: {
        aggregateId: randomUUID(),
        aggregateType: 'ChargingSession',
        availableAt: new Date('1999-12-31T23:59:00.000Z'),
        eventType: 'ChargingSessionStarted',
        occurredAt: new Date('1999-12-31T23:59:00.000Z'),
        payload: { status: 'CHARGING' },
        tenantId,
        ...overrides,
      },
    });
  }

  it('claims each event once across concurrent workers using expiring leases', async () => {
    await Promise.all(Array.from({ length: 4 }, () => createEvent()));

    const [first, second] = await Promise.all([
      repository.claimBatch(ownerA, clock, 4, 30_000, 5),
      repository.claimBatch(ownerB, clock, 4, 30_000, 5),
    ]);
    const claimedIds = [...first, ...second].map(({ id }) => id);

    expect(claimedIds).toHaveLength(4);
    expect(new Set(claimedIds)).toHaveProperty('size', 4);
    expect([...first, ...second]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attempts: 1, status: OutboxStatus.PROCESSING }),
      ]),
    );
  });

  it('recovers an expired lease and rejects the stale owner', async () => {
    const existing = await createEvent({
      attempts: 1,
      lockedAt: new Date('1999-12-31T23:58:00.000Z'),
      lockedBy: ownerA,
      lockExpiresAt: new Date('1999-12-31T23:59:00.000Z'),
      status: OutboxStatus.PROCESSING,
    });

    const [recovered] = await repository.claimBatch(ownerB, clock, 1, 30_000, 5);

    expect(recovered).toMatchObject({ attempts: 2, id: existing.id, lockedBy: ownerB });
    await expect(repository.renewLease(existing.id, ownerA, clock, 30_000)).rejects.toThrow(
      OutboxLeaseLostError,
    );
    await expect(repository.markPublished(existing.id, ownerA, clock)).rejects.toThrow(
      OutboxLeaseLostError,
    );
    await repository.markPublished(existing.id, ownerB, clock);
    await expect(prisma.outboxEvent.findUniqueOrThrow({ where: { id: existing.id } })).resolves.toMatchObject({
      lockedBy: null,
      publishedAt: clock,
      status: OutboxStatus.PUBLISHED,
    });
  });

  it('applies backoff and moves an exhausted event to dead letter without storing messages', async () => {
    const created = await createEvent();
    const [first] = await repository.claimBatch(ownerA, clock, 1, 30_000, 2);
    expect(first?.id).toBe(created.id);
    const retry = await repository.markFailed(
      created.id,
      ownerA,
      clock,
      new TypeError('secret=must-not-be-persisted'),
      2,
      1_000,
      10_000,
    );
    expect(retry).toMatchObject({ attempts: 1, status: OutboxStatus.FAILED });
    expect(retry.availableAt).toEqual(new Date(clock.getTime() + 1_000));
    await expect(
      repository.markFailed(
        created.id,
        ownerA,
        clock,
        new Error('stale retry'),
        2,
        1_000,
        10_000,
      ),
    ).rejects.toThrow(OutboxLeaseLostError);
    await expect(
      repository.claimBatch(ownerB, new Date(clock.getTime() + 999), 1, 30_000, 2),
    ).resolves.toHaveLength(0);

    const [second] = await repository.claimBatch(
      ownerB,
      new Date(clock.getTime() + 1_000),
      1,
      30_000,
      2,
    );
    expect(second).toMatchObject({ attempts: 2, id: created.id });
    const deadLetter = await repository.markFailed(
      created.id,
      ownerB,
      new Date(clock.getTime() + 1_001),
      new Error('provider payload must not persist'),
      2,
      1_000,
      10_000,
    );
    expect(deadLetter.status).toBe(OutboxStatus.DEAD_LETTER);
    await expect(prisma.outboxEvent.findUniqueOrThrow({ where: { id: created.id } })).resolves.toMatchObject({
      lastError: 'Error',
      status: OutboxStatus.DEAD_LETTER,
    });
  });

  it('normalizes non-Error failures and reports backlog age and counts', async () => {
    const initialBacklog = await repository.backlog();
    const pending = await createEvent();
    const deadLetter = await createEvent({
      availableAt: clock,
      lastError: 'Error',
      status: OutboxStatus.DEAD_LETTER,
    });
    const claimed = await repository.claimBatch(ownerA, clock, 1, 30_000, 5);
    expect(claimed[0]?.id).toBe(pending.id);
    await repository.markFailed(
      pending.id,
      ownerA,
      clock,
      'untyped failure',
      5,
      1_000,
      10_000,
    );

    await expect(prisma.outboxEvent.findUniqueOrThrow({ where: { id: pending.id } })).resolves.toMatchObject({
      lastError: 'UnknownError',
    });
    await expect(repository.backlog()).resolves.toEqual({
      deadLetter: initialBacklog.deadLetter + 1,
      oldestPendingAt: new Date('1999-12-31T23:59:00.000Z'),
      pending: initialBacklog.pending + 1,
    });
    await prisma.outboxEvent.delete({ where: { id: pending.id } });
    await prisma.outboxEvent.delete({ where: { id: deadLetter.id } });
    await expect(repository.backlog()).resolves.toEqual(initialBacklog);
  });

  it('rolls back the event with its domain transaction and stores correlation after commit', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        await publisher.publish(
          {
            aggregateId: randomUUID(),
            aggregateType: 'Vehicle',
            eventType: 'VehicleUpdated',
            payload: { status: 'ACTIVE' },
            tenantId,
          },
          transaction,
        );
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    await expect(prisma.outboxEvent.count({ where: { tenantId } })).resolves.toBe(0);

    await runWithObservabilityContext({ correlationId: 'outbox-integration-1' }, () =>
      publisher.publish({
        aggregateId: randomUUID(),
        aggregateType: 'Vehicle',
        eventType: 'VehicleUpdated',
        payload: { status: 'ACTIVE' },
        tenantId,
      }),
    );
    await expect(prisma.outboxEvent.findFirstOrThrow({ where: { tenantId } })).resolves.toMatchObject({
      correlationId: 'outbox-integration-1',
      schemaVersion: 1,
      status: OutboxStatus.PENDING,
    });
  });

  it('claims, publishes and confirms an event through the real worker stack', async () => {
    const created = await createEvent({
      availableAt: new Date('1979-12-31T23:59:00.000Z'),
      occurredAt: new Date('1979-12-31T23:59:00.000Z'),
    });
    const bus = new RedisStreamsEventBus(redis);
    const worker = new OutboxWorkerService(repository, bus, new RuntimeStateService());

    await expect(worker.runOnce(new Date())).resolves.toBeGreaterThanOrEqual(1);

    await expect(prisma.outboxEvent.findUniqueOrThrow({ where: { id: created.id } })).resolves.toMatchObject({
      attempts: 1,
      lastError: null,
      lockedBy: null,
      status: OutboxStatus.PUBLISHED,
    });
    await expect(redis.client.xlen(streamKey)).resolves.toBe(1);
  });

  it('publishes one Redis Stream entry for repeated delivery and detects conflicts', async () => {
    const bus = new RedisStreamsEventBus(redis);
    const envelope: EventEnvelope = {
      aggregateId: randomUUID(),
      aggregateType: 'ChargingSession',
      eventId: randomUUID(),
      eventType: 'ChargingSessionStarted',
      occurredAt: clock.toISOString(),
      payload: { status: 'CHARGING' },
      schemaVersion: 1,
      tenantId,
    };

    await expect(bus.publish(envelope)).resolves.toMatchObject({ duplicate: false });
    await expect(bus.publish(envelope)).resolves.toMatchObject({ duplicate: true });
    await expect(redis.client.xlen(streamKey)).resolves.toBe(1);
    await expect(
      bus.publish({ ...envelope, payload: { status: 'COMPLETED' } }),
    ).rejects.toThrow(EventBusConflictError);
    const entries = await redis.client.xrange(streamKey, '-', '+');
    expect(entries[0]?.[1]).toEqual(
      expect.arrayContaining(['eventId', envelope.eventId, 'envelope']),
    );
  });
});
