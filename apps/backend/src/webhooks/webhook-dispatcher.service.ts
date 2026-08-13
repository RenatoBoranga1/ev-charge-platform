import { createHmac } from 'node:crypto';
import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Prisma, WebhookDeliveryStatus } from '@solis/database';

import { SafeLogger } from '../common/safe-logger';
import { environment } from '../config/environment';
import { PrismaService } from '../database/prisma.service';
import { applicationMetrics } from '../observability/metrics/prometheus-metrics.service';
import { RuntimeStateService } from '../runtime/runtime-state.service';
import { WebhookCryptoService } from './webhook-crypto.service';
import { publicWebhookEvent } from './webhook-mapping';
import { assertWebhookDestinationSafe } from './webhook-url.policy';

interface ClaimedDelivery {
  endpointId: string;
  eventType: keyof typeof import('@solis/database').WebhookEventType;
  id: string;
}

@Injectable()
export class WebhookDispatcherService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new SafeLogger(WebhookDispatcherService.name);
  private running = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: WebhookCryptoService,
    private readonly runtime: RuntimeStateService,
  ) {}

  onApplicationBootstrap(): void {
    if (!environment.outboxWorkerEnabled) return;
    this.timer = setInterval(
      () => void this.runOnce(),
      environment.webhookPollIntervalMs,
    );
    this.timer.unref();
    void this.runOnce();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let release: (() => void) | undefined;
    try {
      release = this.runtime.beginOperation();
      const claimed = await this.claim(now);
      for (const delivery of claimed) await this.deliver(delivery, now);
      const dlq = await this.prisma.webhookDelivery.count({
        where: { status: WebhookDeliveryStatus.DEAD_LETTER },
      });
      applicationMetrics.setGauge('webhook_dlq_deliveries', dlq);
      return claimed.length;
    } finally {
      release?.();
      this.running = false;
    }
  }

  private async claim(now: Date): Promise<ClaimedDelivery[]> {
    const leaseUntil = new Date(now.getTime() + Math.max(environment.webhookTimeoutMs * 2, 30_000));
    return this.prisma.$transaction(async (transaction) => {
      const rows = await transaction.$queryRaw<ClaimedDelivery[]>(Prisma.sql`
        SELECT "id", "endpoint_id" AS "endpointId", "event_type" AS "eventType"
        FROM "webhook_deliveries"
        WHERE (
          ("status" IN ('PENDING', 'FAILED') AND "available_at" <= ${now})
          OR ("status" = 'PROCESSING' AND "lock_expires_at" < ${now})
        )
        ORDER BY "available_at" ASC, "created_at" ASC
        LIMIT 25
        FOR UPDATE SKIP LOCKED
      `);
      if (!rows.length) return [];
      await transaction.webhookDelivery.updateMany({
        data: {
          lockedAt: now,
          lockedBy: environment.instanceId,
          lockExpiresAt: leaseUntil,
          status: WebhookDeliveryStatus.PROCESSING,
        },
        where: { id: { in: rows.map((row) => row.id) } },
      });
      return rows;
    });
  }

  private async deliver(delivery: ClaimedDelivery, now: Date): Promise<void> {
    const current = await this.prisma.webhookDelivery.findFirst({
      include: { endpoint: true },
      where: {
        id: delivery.id,
        lockedBy: environment.instanceId,
        status: WebhookDeliveryStatus.PROCESSING,
      },
    });
    if (!current) return;
    if (current.endpoint.status !== 'ACTIVE') {
      await this.prisma.webhookDelivery.update({
        data: {
          lastError: 'ENDPOINT_NOT_ACTIVE',
          lockExpiresAt: null,
          lockedAt: null,
          lockedBy: null,
          status: WebhookDeliveryStatus.DEAD_LETTER,
        },
        where: { id: current.id },
      });
      return;
    }
    const started = Date.now();
    const timestamp = String(Math.floor(started / 1000));
    const body = JSON.stringify(current.payload);
    let responseStatus: number | undefined;
    let errorCode: string | undefined;
    try {
      await assertWebhookDestinationSafe(current.endpoint.url);
      const secret = this.crypto.decrypt(current.endpoint);
      const signature = createHmac('sha256', secret)
        .update(`${timestamp}.${body}`)
        .digest('hex');
      const response = await fetch(current.endpoint.url, {
        body,
        headers: {
          'content-type': 'application/json',
          'solis-webhook-id': current.id,
          'solis-webhook-signature': `v1=${signature}`,
          'solis-webhook-timestamp': timestamp,
          'user-agent': `Solis-Webhooks/${environment.appVersion}`,
        },
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(environment.webhookTimeoutMs),
      });
      responseStatus = response.status;
      if (response.status < 200 || response.status >= 300) {
        errorCode = `HTTP_${response.status}`;
      }
    } catch (error) {
      errorCode = error instanceof Error ? error.name : 'DELIVERY_ERROR';
    }
    const durationMs = Date.now() - started;
    const event = publicWebhookEvent.get(current.eventType) ?? 'unknown';
    if (!errorCode) {
      await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.webhookDelivery.updateMany({
          data: {
            attempts: { increment: 1 },
            deliveredAt: new Date(),
            lastError: null,
            lockExpiresAt: null,
            lockedAt: null,
            lockedBy: null,
            responseStatus,
            status: WebhookDeliveryStatus.DELIVERED,
          },
          where: {
            id: current.id,
            lockedBy: environment.instanceId,
            status: WebhookDeliveryStatus.PROCESSING,
          },
        });
        if (updated.count !== 1) throw new Error('Webhook delivery lease was lost.');
        await transaction.webhookDeliveryAttempt.create({
          data: {
            attemptNumber: current.attempts + 1,
            completedAt: new Date(),
            deliveryId: current.id,
            durationMs,
            responseStatus,
            startedAt: new Date(started),
          },
        });
        await transaction.webhookEndpoint.update({
          data: { lastDeliveredAt: new Date() },
          where: { id: current.endpointId },
        });
      });
      applicationMetrics.increment('webhook_deliveries_total', {
        event,
        result: 'delivered',
      });
      applicationMetrics.observe('webhook_delivery_duration_seconds', durationMs / 1_000, {
        result: 'delivered',
      });
      return;
    }

    const attempts = current.attempts + 1;
    const deadLetter = attempts >= environment.webhookMaxAttempts;
    const backoff = Math.min(
      environment.webhookMaxBackoffMs,
      environment.webhookBaseBackoffMs * 2 ** Math.max(0, attempts - 1),
    );
    await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.webhookDelivery.updateMany({
        data: {
          attempts: { increment: 1 },
          availableAt: new Date(now.getTime() + backoff),
          lastError: errorCode.slice(0, 256),
          lockExpiresAt: null,
          lockedAt: null,
          lockedBy: null,
          responseStatus,
          status: deadLetter
            ? WebhookDeliveryStatus.DEAD_LETTER
            : WebhookDeliveryStatus.FAILED,
        },
        where: {
          id: current.id,
          lockedBy: environment.instanceId,
          status: WebhookDeliveryStatus.PROCESSING,
        },
      });
      if (updated.count !== 1) throw new Error('Webhook delivery lease was lost.');
      await transaction.webhookDeliveryAttempt.create({
        data: {
          attemptNumber: attempts,
          completedAt: new Date(),
          deliveryId: current.id,
          durationMs,
          errorCode: errorCode.slice(0, 128),
          responseStatus,
          startedAt: new Date(started),
        },
      });
    });
    applicationMetrics.increment('webhook_deliveries_total', {
      event,
      result: deadLetter ? 'dead_letter' : 'retry',
    });
    applicationMetrics.observe('webhook_delivery_duration_seconds', durationMs / 1_000, {
      result: 'failed',
    });
    this.logger.event('warn', 'webhooks.delivery.failed', {
      attempts,
      deliveryId: current.id,
      endpointId: current.endpointId,
      errorCode,
      status: deadLetter ? 'dead_letter' : 'retry',
    });
  }
}
