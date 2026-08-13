import { ChargingSessionStatus, WebhookEventType } from '@solis/database';

import type { RedisStreamsConsumer } from '../src/outbox/event-bus/redis-streams-consumer';
import { WebhookEventConsumer } from '../src/webhooks/webhook-event.consumer';

describe('WebhookEventConsumer', () => {
  const createMany = jest.fn().mockResolvedValue({ count: 2 });
  const transaction = {
    outboxEvent: { findUnique: jest.fn().mockResolvedValue({ id: 'outbox-a' }) },
    webhookDelivery: { createMany },
    webhookEndpoint: {
      findMany: jest.fn().mockResolvedValue([{ id: 'endpoint-a' }, { id: 'endpoint-b' }]),
    },
  };
  const consumer = new WebhookEventConsumer({} as RedisStreamsConsumer);
  const event = (type: string, payload: Record<string, unknown>) => ({
    aggregateId: 'session-a',
    aggregateType: 'ChargingSession',
    eventId: '11111111-1111-4111-8111-111111111111',
    eventType: type,
    occurredAt: '2026-08-13T12:00:00.000Z',
    payload,
    schemaVersion: 1,
    tenantId: 'tenant-a',
  });

  beforeEach(() => jest.clearAllMocks());

  it.each([
    [ChargingSessionStatus.CHARGING, WebhookEventType.CHARGING_SESSION_STARTED],
    [ChargingSessionStatus.COMPLETED, WebhookEventType.CHARGING_SESSION_COMPLETED],
    [ChargingSessionStatus.STOPPING, WebhookEventType.CHARGING_SESSION_UPDATED],
  ])('materializes state %s into %s for active endpoints', async (to, expected) => {
    await expect(
      consumer.materialize(
        event('ChargingSessionStateChanged', { to }),
        transaction as never,
      ),
    ).resolves.toEqual({ created: 2, ignored: false });
    expect(transaction.webhookEndpoint.findMany).toHaveBeenCalledWith({
      select: { id: true },
      where: {
        eventTypes: { has: expected },
        status: 'ACTIVE',
        tenantId: 'tenant-a',
      },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: expect.any(Array) as unknown,
      skipDuplicates: true,
    });
  });

  it('ignores internal events that are not part of the public catalog', async () => {
    await expect(consumer.materialize(event('UserProfileUpdated', {}), transaction as never))
      .resolves.toEqual({ created: 0, ignored: true });
    expect(createMany).not.toHaveBeenCalled();
  });

  it('acknowledges a stale stream event whose outbox record was already removed', async () => {
    transaction.outboxEvent.findUnique.mockResolvedValueOnce(null);

    await expect(
      consumer.materialize(
        event('ConnectorStatusChanged', { status: 'AVAILABLE' }),
        transaction as never,
      ),
    ).resolves.toEqual({ created: 0, ignored: true });

    expect(transaction.webhookEndpoint.findMany).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });
});
