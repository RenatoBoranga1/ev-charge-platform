import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ChargingSessionStatus, Prisma } from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import type { EventEnvelope } from '../outbox/event-bus/event-bus';
import { RedisStreamsConsumer } from '../outbox/event-bus/redis-streams-consumer';
import { databaseWebhookEvent } from './webhook-mapping';

function mappedEvent(event: EventEnvelope) {
  if (event.eventType === 'ChargingSessionStateChanged') {
    const state = event.payload.to;
    const type =
      state === ChargingSessionStatus.CHARGING
        ? databaseWebhookEvent['charging.session.started']
        : state === ChargingSessionStatus.COMPLETED
          ? databaseWebhookEvent['charging.session.completed']
          : databaseWebhookEvent['charging.session.updated'];
    return { eventType: type, publicName: type.toLowerCase().replaceAll('_', '.') };
  }
  if (event.eventType === 'ChargingSessionChargerDisconnected') {
    return {
      eventType: databaseWebhookEvent['charging.session.updated'],
      publicName: 'charging.session.updated',
    };
  }
  if (event.eventType === 'ConnectorStatusChanged' || event.eventType === 'ChargePointStatusChanged') {
    return {
      eventType: databaseWebhookEvent['charger.status.changed'],
      publicName: 'charger.status.changed',
    };
  }
  if (event.eventType === 'PaymentCAPTURED' || event.eventType === 'PaymentCOMPLETED') {
    return {
      eventType: databaseWebhookEvent['payment.completed'],
      publicName: 'payment.completed',
    };
  }
  if (event.eventType === 'PaymentFAILED' || event.eventType === 'AutoRechargeFailed') {
    return {
      eventType: databaseWebhookEvent['payment.failed'],
      publicName: 'payment.failed',
    };
  }
  return undefined;
}

@Injectable()
export class WebhookEventConsumer
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new SafeLogger(WebhookEventConsumer.name);
  private loop?: Promise<void>;
  private stopping = false;

  constructor(private readonly consumer: RedisStreamsConsumer) {}

  onApplicationBootstrap(): void {
    if (!environment.outboxWorkerEnabled || environment.eventBusDriver !== 'redis-streams') {
      return;
    }
    this.loop = this.runLoop();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.loop;
  }

  async pollOnce(blockMs = 50) {
    return this.consumer.poll(
      {
        batchSize: 25,
        blockMs,
        consumerName: 'webhooks-v1',
        groupName: 'webhooks-v1',
        memberName: environment.instanceId,
        minimumIdleMs: 30_000,
        streamKey: environment.outboxStreamKey,
      },
      async (event, transaction) => this.materialize(event, transaction),
    );
  }

  async materialize(event: EventEnvelope, transaction: Prisma.TransactionClient) {
    const mapped = mappedEvent(event);
    if (!mapped) return { created: 0, ignored: true };
    const outboxEvent = await transaction.outboxEvent.findUnique({
      select: { id: true },
      where: { id: event.eventId },
    });
    if (!outboxEvent) {
      return { created: 0, ignored: true };
    }
    const endpoints = await transaction.webhookEndpoint.findMany({
      select: { id: true },
      where: {
        eventTypes: { has: mapped.eventType },
        status: 'ACTIVE',
        tenantId: event.tenantId,
      },
    });
    if (!endpoints.length) return { created: 0, ignored: false };
    const result = await transaction.webhookDelivery.createMany({
      data: endpoints.map((endpoint) => ({
        endpointId: endpoint.id,
        eventType: mapped.eventType,
        outboxEventId: event.eventId,
        payload: {
          apiVersion: '2026-08-13',
          data: event.payload,
          id: event.eventId,
          occurredAt: event.occurredAt,
          type: mapped.publicName,
        } as Prisma.InputJsonValue,
        tenantId: event.tenantId,
      })),
      skipDuplicates: true,
    });
    return { created: result.count, ignored: false };
  }

  private async runLoop(): Promise<void> {
    while (!this.stopping) {
      try {
        await this.pollOnce(1_000);
      } catch (error) {
        this.logger.event('error', 'webhooks.consumer.failed', {
          errorName: error instanceof Error ? error.name : 'UnknownError',
        });
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }
}
