import { randomUUID } from 'node:crypto';

import { PrismaService } from '../src/database/prisma.service';
import type { EventEnvelope } from '../src/outbox/event-bus/event-bus';
import {
  IdempotentEventProcessor,
  ProcessedEventConflictError,
  type TransactionalEventHandler,
} from '../src/outbox/idempotent-event-processor';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('IdempotentEventProcessor persistence', () => {
  const prisma = new PrismaService();
  const processor = new IdempotentEventProcessor(prisma);
  const tenantId = randomUUID();

  const envelope = (overrides: Partial<EventEnvelope> = {}): EventEnvelope => ({
    aggregateId: randomUUID(),
    aggregateType: 'ChargingSession',
    correlationId: 'processed-event-test',
    eventId: '88888888-8888-4888-8888-888888888801',
    eventType: 'ChargingSessionCompleted',
    occurredAt: '2026-08-05T12:00:00.000Z',
    payload: { energyKwh: '12.5', status: 'COMPLETED' },
    schemaVersion: 1,
    tenantId,
    ...overrides,
  });

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.create({
      data: {
        id: tenantId,
        name: 'Processed Event Integration',
        slug: `processed-event-${tenantId}`,
      },
    });
  });

  beforeEach(async () => {
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
  });

  afterAll(async () => {
    await prisma.processedEvent.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  function effectHandler(action: string): TransactionalEventHandler {
    return async (event, transaction) => {
      await transaction.auditLog.create({
        data: {
          action,
          actorType: 'SYSTEM',
          correlationId: event.correlationId,
          entityId: event.eventId,
          entityType: 'ProcessedEventTest',
          tenantId,
        },
      });
      return { action };
    };
  }

  it('commits one effect for concurrent duplicate delivery', async () => {
    const message = envelope();
    const results = await Promise.all([
      processor.process('billing.projection', message, effectHandler('projection.updated')),
      processor.process('billing.projection', message, effectHandler('projection.updated')),
    ]);

    expect(results.map(({ duplicate }) => duplicate).sort()).toEqual([false, true]);
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
    await expect(prisma.processedEvent.count({ where: { tenantId } })).resolves.toBe(1);
    expect(results[0]?.result).toEqual({ action: 'projection.updated' });
    expect(results[1]?.result).toEqual({ action: 'projection.updated' });
  });

  it('raises an incident when the same event ID has a different payload', async () => {
    const message = envelope();
    await processor.process('billing.projection', message, effectHandler('projection.updated'));

    await expect(
      processor.process(
        'billing.projection',
        envelope({
          aggregateId: message.aggregateId,
          eventId: message.eventId,
          payload: { energyKwh: '13.0', status: 'COMPLETED' },
        }),
        effectHandler('projection.conflict'),
      ),
    ).rejects.toThrow(ProcessedEventConflictError);
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
  });

  it('rolls back a failed effect and permits a safe retry', async () => {
    const message = envelope();
    const failing: TransactionalEventHandler = async (event, transaction) => {
      await transaction.auditLog.create({
        data: {
          action: 'projection.failed',
          actorType: 'SYSTEM',
          entityId: event.eventId,
          entityType: 'ProcessedEventTest',
          tenantId,
        },
      });
      throw new Error('consumer failed before commit');
    };

    await expect(processor.process('billing.projection', message, failing)).rejects.toThrow(
      'consumer failed before commit',
    );
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(0);
    await expect(prisma.processedEvent.count({ where: { tenantId } })).resolves.toBe(0);

    await expect(
      processor.process('billing.projection', message, effectHandler('projection.retried')),
    ).resolves.toMatchObject({ duplicate: false, result: { action: 'projection.retried' } });
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(1);
  });

  it('rejects invalid consumer names and oversized stored results', async () => {
    await expect(
      processor.process('invalid consumer', envelope(), effectHandler('never')),
    ).rejects.toThrow('Consumer name is invalid');

    const oversized: TransactionalEventHandler = () =>
      Promise.resolve({ value: 'x'.repeat(65 * 1024) });
    await expect(processor.process('billing.projection', envelope(), oversized)).rejects.toThrow(
      'result exceeds the 64 KiB limit',
    );
    await expect(prisma.processedEvent.count({ where: { tenantId } })).resolves.toBe(0);
  });

  it('acknowledges an event for a tenant that no longer exists without running effects', async () => {
    const handler = jest.fn(effectHandler('projection.orphaned'));

    await expect(
      processor.process(
        'billing.projection',
        envelope({ tenantId: randomUUID(), eventId: randomUUID() }),
        handler,
      ),
    ).resolves.toMatchObject({
      duplicate: false,
      orphaned: true,
      result: { ignored: 'tenant_not_found' },
    });

    expect(handler).not.toHaveBeenCalled();
    await expect(prisma.auditLog.count({ where: { tenantId } })).resolves.toBe(0);
  });
});
