import { randomUUID } from 'node:crypto';

import {
  OutboxStatus,
  PrismaClient,
  WebhookDeliveryStatus,
  WebhookEventType,
} from '@solis/database';

import { AdminAuditService } from '../src/admin/audit/admin-audit.service';
import { PublicApiService } from '../src/public-api/public-api.service';
import { TenantQuotaService } from '../src/tenancy/tenant-quota.service';
import { WebhookCryptoService } from '../src/webhooks/webhook-crypto.service';
import { WebhookEndpointService } from '../src/webhooks/webhook-endpoint.service';
import { WebhookEventConsumer } from '../src/webhooks/webhook-event.consumer';

const describeDatabase =
  process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('Public API and external webhooks database security gate', () => {
  const prisma = new PrismaClient();
  const tenantA = '20202020-2020-4020-8020-202020202020';
  const tenantB = '21212121-2121-4121-8121-212121212121';
  const stationB = '21212121-0002-4000-8000-000000000002';
  const sessionB = '21212121-0009-4000-8000-000000000009';
  let adminA = '';
  let endpointId = '';
  let outboxEventId = '';

  const publicApi = new PublicApiService(
    prisma as never,
    { publish: jest.fn() },
    { start: jest.fn(), stop: jest.fn() } as never,
  );
  const webhooks = new WebhookEndpointService(
    prisma as never,
    new AdminAuditService(prisma as never),
    new TenantQuotaService(prisma as never),
    new WebhookCryptoService(),
  );
  const consumer = new WebhookEventConsumer({ poll: jest.fn() } as never);

  beforeAll(async () => {
    await prisma.$connect();
    adminA = (
      await prisma.user.findFirstOrThrow({ where: { tenantId: tenantA } })
    ).id;
  });

  afterAll(async () => {
    if (endpointId) {
      await prisma.webhookRedeliveryRequest.deleteMany({
        where: { tenantId: tenantA },
      });
      await prisma.webhookDeliveryAttempt.deleteMany({
        where: { delivery: { endpointId } },
      });
      await prisma.webhookDelivery.deleteMany({ where: { endpointId } });
      await prisma.auditLog.deleteMany({
        where: { entityId: { in: [endpointId, outboxEventId] } },
      });
      await prisma.webhookEndpoint.deleteMany({ where: { id: endpointId } });
    }
    if (outboxEventId) {
      await prisma.outboxEvent.deleteMany({ where: { id: outboxEventId } });
    }
    await prisma.$disconnect();
  });

  it('returns only the M2M principal tenant and hides cross-tenant detail', async () => {
    const stations = await publicApi.stations(tenantA, {
      limit: 100,
      sort: 'asc',
    });
    expect(stations.data.length).toBeGreaterThan(0);
    expect(stations.data.some(({ id }) => id === stationB)).toBe(false);
    await expect(publicApi.station(tenantA, stationB)).rejects.toThrow(
      'Estacao nao encontrada.',
    );
    await expect(publicApi.session(tenantA, sessionB)).rejects.toThrow(
      'Sessao nao encontrada.',
    );
  });

  it('stores webhook secret encrypted and never exposes it after creation', async () => {
    const created = await webhooks.create(
      tenantA,
      {
        eventTypes: ['charging.session.started'],
        name: `Database webhook ${randomUUID()}`,
        url: 'https://hooks.example.test/solis',
      },
      { correlationId: randomUUID(), userId: adminA },
    );
    endpointId = created.endpoint.id;
    expect(created.secret).toMatch(/^solis_whsec_/);
    const stored = await prisma.webhookEndpoint.findUniqueOrThrow({
      where: { id: endpointId },
    });
    expect(stored.secretCiphertext).not.toContain(created.secret);
    const serialized = JSON.stringify(await webhooks.list(tenantA));
    expect(serialized).not.toContain(created.secret);
    expect(serialized).not.toContain('secretCiphertext');
    expect(await webhooks.list(tenantB)).toEqual([]);
  });

  it('materializes an Outbox event once per tenant endpoint', async () => {
    outboxEventId = randomUUID();
    const event = {
      aggregateId: randomUUID(),
      aggregateType: 'ChargingSession',
      eventId: outboxEventId,
      eventType: 'ChargingSessionStateChanged',
      occurredAt: new Date().toISOString(),
      payload: { to: 'CHARGING' },
      schemaVersion: 1,
      tenantId: tenantA,
    };
    await prisma.outboxEvent.create({
      data: {
        aggregateId: event.aggregateId,
        aggregateType: event.aggregateType,
        eventType: event.eventType,
        id: event.eventId,
        payload: event.payload,
        status: OutboxStatus.PUBLISHED,
        tenantId: tenantA,
      },
    });
    const first = await prisma.$transaction((transaction) =>
      consumer.materialize(event, transaction),
    );
    const duplicate = await prisma.$transaction((transaction) =>
      consumer.materialize(event, transaction),
    );
    expect(first).toEqual({ created: 1, ignored: false });
    expect(duplicate).toEqual({ created: 0, ignored: false });
    const delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { endpointId, outboxEventId },
    });
    expect(delivery.eventType).toBe(WebhookEventType.CHARGING_SESSION_STARTED);
    expect(delivery.status).toBe(WebhookDeliveryStatus.PENDING);
    expect(delivery.tenantId).toBe(tenantA);
  });

  it('requeues a delivery idempotently and rejects cross-tenant access', async () => {
    const delivery = await prisma.webhookDelivery.findFirstOrThrow({
      where: { endpointId, outboxEventId },
    });
    const key = randomUUID();
    const first = await webhooks.redeliver(tenantA, delivery.id, key, {
      correlationId: randomUUID(),
      userId: adminA,
    });
    const replay = await webhooks.redeliver(tenantA, delivery.id, key, {
      correlationId: randomUUID(),
      userId: adminA,
    });
    expect(first.id).toBe(replay.id);
    expect(
      await prisma.webhookRedeliveryRequest.count({
        where: { idempotencyKey: key, tenantId: tenantA },
      }),
    ).toBe(1);
    await expect(
      webhooks.redeliver(tenantB, delivery.id, randomUUID(), {
        correlationId: randomUUID(),
        userId: adminA,
      }),
    ).rejects.toThrow('Entrega nao encontrada.');
  });
});
