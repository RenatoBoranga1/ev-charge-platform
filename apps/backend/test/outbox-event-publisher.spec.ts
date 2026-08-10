import type { Prisma } from '@solis/database';

import { runWithObservabilityContext } from '../src/common/observability-context';
import type { PrismaService } from '../src/database/prisma.service';
import { OutboxEventPublisher } from '../src/outbox/outbox-event.publisher';

function event(overrides: Record<string, unknown> = {}) {
  return {
    aggregateId: 'aggregate-1',
    aggregateType: 'Vehicle',
    eventType: 'VehicleUpdated',
    payload: { status: 'ACTIVE' },
    tenantId: '22222222-2222-4222-8222-222222222222',
    ...overrides,
  };
}

describe('OutboxEventPublisher', () => {
  it('persists schema and active correlation context through the supplied transaction', async () => {
    const create = jest.fn<Promise<unknown>, [unknown]>().mockResolvedValue({});
    const transaction = { outboxEvent: { create } } as unknown as Prisma.TransactionClient;
    const fallbackCreate = jest.fn<Promise<unknown>, [unknown]>();
    const publisher = new OutboxEventPublisher({
      outboxEvent: { create: fallbackCreate },
    } as unknown as PrismaService);

    await runWithObservabilityContext({ correlationId: 'correlation-1' }, () =>
      publisher.publish(event(), transaction),
    );

    expect(create).toHaveBeenCalledWith({
      data: {
        aggregateId: 'aggregate-1',
        aggregateType: 'Vehicle',
        correlationId: 'correlation-1',
        eventType: 'VehicleUpdated',
        payload: { status: 'ACTIVE' },
        schemaVersion: 1,
        tenantId: '22222222-2222-4222-8222-222222222222',
      },
    });
    expect(fallbackCreate).not.toHaveBeenCalled();
  });

  it('uses explicit correlation and schema values without a transaction', async () => {
    const create = jest.fn<Promise<unknown>, [unknown]>().mockResolvedValue({});
    const publisher = new OutboxEventPublisher({
      outboxEvent: { create },
    } as unknown as PrismaService);

    await publisher.publish(event({ correlationId: 'explicit-1', schemaVersion: 2 }));

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      data: { correlationId: 'explicit-1', schemaVersion: 2 },
    });
  });

  it('rejects an invalid schema version before touching storage', async () => {
    const create = jest.fn<Promise<unknown>, [unknown]>();
    const publisher = new OutboxEventPublisher({
      outboxEvent: { create },
    } as unknown as PrismaService);

    await expect(publisher.publish(event({ schemaVersion: 0 }))).rejects.toThrow(
      'schemaVersion must be a positive integer',
    );
    expect(create).not.toHaveBeenCalled();
  });
});
