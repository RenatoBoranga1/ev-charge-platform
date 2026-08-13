import { createHmac } from 'node:crypto';
import { WebhookDeliveryStatus } from '@solis/database';

import { environment } from '../src/config/environment';
import type { PrismaService } from '../src/database/prisma.service';
import type { RuntimeStateService } from '../src/runtime/runtime-state.service';
import type { WebhookCryptoService } from '../src/webhooks/webhook-crypto.service';
import { WebhookDispatcherService } from '../src/webhooks/webhook-dispatcher.service';

describe('WebhookDispatcherService', () => {
  const originalFetch = global.fetch;
  const originalMaxAttempts = environment.webhookMaxAttempts;
  const originalMetrics = environment.metricsEnabled;

  afterEach(() => {
    global.fetch = originalFetch;
    environment.webhookMaxAttempts = originalMaxAttempts;
    environment.metricsEnabled = originalMetrics;
    jest.restoreAllMocks();
  });

  function harness(attempts = 0) {
    const payload = { id: 'event-a', type: 'charging.session.completed' };
    const current = {
      attempts,
      endpoint: {
        id: 'endpoint-a',
        secretCiphertext: 'cipher',
        secretIv: 'iv',
        secretKeyId: 'key',
        secretTag: 'tag',
        status: 'ACTIVE',
        url: 'https://hooks.example.com/solis',
      },
      endpointId: 'endpoint-a',
      eventType: 'CHARGING_SESSION_COMPLETED',
      id: 'delivery-a',
      payload,
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      webhookDelivery: { updateMany },
      webhookDeliveryAttempt: { create: jest.fn().mockResolvedValue({}) },
      webhookEndpoint: { update: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        Promise.resolve(callback(transaction)),
      ),
      webhookDelivery: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(current),
      },
    };
    const service = new WebhookDispatcherService(
      prisma as unknown as PrismaService,
      { decrypt: jest.fn().mockReturnValue('signing-secret') } as unknown as WebhookCryptoService,
      { beginOperation: jest.fn().mockReturnValue(jest.fn()) } as unknown as RuntimeStateService,
    );
    return { current, service: service as unknown as { deliver: (input: unknown, now: Date) => Promise<void> }, transaction, updateMany };
  }

  it('signs timestamp and body and marks a 2xx delivery as delivered', async () => {
    const { current, service, updateMany } = harness();
    let receivedHeaders: Headers | undefined;
    global.fetch = jest.fn((_url, init) => {
      receivedHeaders = new Headers(init?.headers);
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    await service.deliver(current, new Date('2026-08-13T12:00:00.000Z'));
    const timestamp = receivedHeaders?.get('solis-webhook-timestamp') ?? '';
    const expected = createHmac('sha256', 'signing-secret')
      .update(`${timestamp}.${JSON.stringify(current.payload)}`)
      .digest('hex');
    expect(receivedHeaders?.get('solis-webhook-signature')).toBe(`v1=${expected}`);
    expect(updateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        status: WebhookDeliveryStatus.DELIVERED,
      }) as unknown,
      where: expect.any(Object) as unknown,
    });
  });

  it('uses exponential retry and moves the final failed attempt to the DLQ', async () => {
    environment.webhookMaxAttempts = 2;
    const { current, service, updateMany } = harness(1);
    global.fetch = jest.fn().mockResolvedValue(new Response('', { status: 503 }));
    await service.deliver(current, new Date('2026-08-13T12:00:00.000Z'));
    expect(updateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lastError: 'HTTP_503',
        status: WebhookDeliveryStatus.DEAD_LETTER,
      }) as unknown,
      where: expect.any(Object) as unknown,
    });
  });
});
