import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  CreatedWebhookSecret,
  WebhookDeliveryView,
  WebhookEndpointView,
} from '@solis/admin-contracts';
import { Prisma, WebhookEndpointStatus } from '@solis/database';

import type { AdminAuditInput } from '../admin/audit/admin-audit.service';
import { AdminAuditService } from '../admin/audit/admin-audit.service';
import { PrismaService } from '../database/prisma.service';
import { TenantQuotaService } from '../tenancy/tenant-quota.service';
import type {
  CreateWebhookEndpointDto,
  RevokeWebhookEndpointDto,
  RotateWebhookSecretDto,
  SetWebhookEnabledDto,
  UpdateWebhookEndpointDto,
  WebhookDeliveryQueryDto,
} from './dto/webhook.dto';
import { WebhookCryptoService } from './webhook-crypto.service';
import { databaseWebhookEvent, publicWebhookEvent } from './webhook-mapping';
import { validateWebhookUrl } from './webhook-url.policy';

type ActionContext = Pick<
  AdminAuditInput,
  'correlationId' | 'ipAddress' | 'userAgent' | 'userId'
>;

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

@Injectable()
export class WebhookEndpointService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
    private readonly quota: TenantQuotaService,
    private readonly crypto: WebhookCryptoService,
  ) {}

  async list(tenantId: string): Promise<WebhookEndpointView[]> {
    const records = await this.prisma.webhookEndpoint.findMany({
      orderBy: { createdAt: 'desc' },
      where: { tenantId },
    });
    return records.map((record) => this.endpointView(record));
  }

  async create(
    tenantId: string,
    input: CreateWebhookEndpointDto,
    context: ActionContext,
  ): Promise<CreatedWebhookSecret> {
    const secret = this.crypto.generate();
    const encrypted = this.crypto.encrypt(secret);
    try {
      const endpoint = await this.prisma.$transaction(async (transaction) => {
        await this.quota.assertWithinTransaction(
          transaction,
          tenantId,
          'WEBHOOK_ENDPOINTS',
          async () =>
            transaction.webhookEndpoint.count({
              where: { status: { not: 'REVOKED' }, tenantId },
            }),
        );
        const created = await transaction.webhookEndpoint.create({
          data: {
            ...encrypted,
            createdByUserId: context.userId,
            eventTypes: input.eventTypes.map((event) => databaseWebhookEvent[event]),
            name: input.name.trim(),
            tenantId,
            url: validateWebhookUrl(input.url),
          },
        });
        await this.audit.record(
          {
            ...context,
            action: 'WEBHOOK_ENDPOINT_CREATED',
            after: {
              eventTypes: input.eventTypes,
              name: created.name,
              status: created.status,
              url: created.url,
            },
            entityId: created.id,
            entityType: 'WEBHOOK_ENDPOINT',
            tenantId,
          },
          transaction,
        );
        return created;
      });
      return { endpoint: this.endpointView(endpoint), secret };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ja existe um webhook com este nome.');
      }
      throw error;
    }
  }

  async update(
    tenantId: string,
    id: string,
    input: UpdateWebhookEndpointDto,
    context: ActionContext,
  ): Promise<WebhookEndpointView> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') {
      throw new BadRequestException('Um webhook revogado e imutavel.');
    }
    const result = await this.prisma.$transaction(async (transaction) => {
      const update = await transaction.webhookEndpoint.updateMany({
        data: {
          ...(input.eventTypes
            ? { eventTypes: input.eventTypes.map((event) => databaseWebhookEvent[event]) }
            : {}),
          ...(input.name ? { name: input.name.trim() } : {}),
          ...(input.url ? { url: validateWebhookUrl(input.url) } : {}),
          version: { increment: 1 },
        },
        where: { id, tenantId, version: input.version },
      });
      if (update.count !== 1) throw this.versionConflict();
      const after = await transaction.webhookEndpoint.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        {
          ...context,
          action: 'WEBHOOK_ENDPOINT_UPDATED',
          after: this.endpointView(after),
          before: this.endpointView(before),
          entityId: id,
          entityType: 'WEBHOOK_ENDPOINT',
          tenantId,
        },
        transaction,
      );
      return after;
    });
    return this.endpointView(result);
  }

  async setEnabled(
    tenantId: string,
    id: string,
    input: SetWebhookEnabledDto,
    context: ActionContext,
  ): Promise<WebhookEndpointView> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') {
      throw new BadRequestException('Um webhook revogado nao pode ser reativado.');
    }
    const status = input.enabled
      ? WebhookEndpointStatus.ACTIVE
      : WebhookEndpointStatus.DISABLED;
    const after = await this.prisma.$transaction(async (transaction) => {
      const update = await transaction.webhookEndpoint.updateMany({
        data: {
          disabledAt: input.enabled ? null : new Date(),
          status,
          version: { increment: 1 },
        },
        where: { id, tenantId, version: input.version },
      });
      if (update.count !== 1) throw this.versionConflict();
      const updated = await transaction.webhookEndpoint.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        {
          ...context,
          action: input.enabled ? 'WEBHOOK_ENDPOINT_ENABLED' : 'WEBHOOK_ENDPOINT_DISABLED',
          after: { status },
          before: { status: before.status },
          entityId: id,
          entityType: 'WEBHOOK_ENDPOINT',
          tenantId,
        },
        transaction,
      );
      return updated;
    });
    return this.endpointView(after);
  }

  async rotateSecret(
    tenantId: string,
    id: string,
    input: RotateWebhookSecretDto,
    context: ActionContext,
  ): Promise<CreatedWebhookSecret> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') {
      throw new BadRequestException('Um webhook revogado nao pode rotacionar segredo.');
    }
    const secret = this.crypto.generate();
    const encrypted = this.crypto.encrypt(secret);
    const after = await this.prisma.$transaction(async (transaction) => {
      const update = await transaction.webhookEndpoint.updateMany({
        data: { ...encrypted, version: { increment: 1 } },
        where: { id, tenantId, version: input.version },
      });
      if (update.count !== 1) throw this.versionConflict();
      const updated = await transaction.webhookEndpoint.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        {
          ...context,
          action: 'WEBHOOK_SECRET_ROTATED',
          after: { secretRotated: true, version: updated.version },
          entityId: id,
          entityType: 'WEBHOOK_ENDPOINT',
          tenantId,
        },
        transaction,
      );
      return updated;
    });
    return { endpoint: this.endpointView(after), secret };
  }

  async revoke(
    tenantId: string,
    id: string,
    input: RevokeWebhookEndpointDto,
    context: ActionContext,
  ): Promise<WebhookEndpointView> {
    const before = await this.requireOwned(tenantId, id);
    if (before.status === 'REVOKED') return this.endpointView(before);
    const after = await this.prisma.$transaction(async (transaction) => {
      const update = await transaction.webhookEndpoint.updateMany({
        data: {
          disabledAt: new Date(),
          revokedAt: new Date(),
          status: 'REVOKED',
          version: { increment: 1 },
        },
        where: { id, tenantId, version: input.version },
      });
      if (update.count !== 1) throw this.versionConflict();
      const updated = await transaction.webhookEndpoint.findUniqueOrThrow({ where: { id } });
      await this.audit.record(
        {
          ...context,
          action: 'WEBHOOK_ENDPOINT_REVOKED',
          after: { reason: input.reason.trim(), status: updated.status },
          before: { status: before.status },
          entityId: id,
          entityType: 'WEBHOOK_ENDPOINT',
          justification: input.reason,
          tenantId,
        },
        transaction,
      );
      return updated;
    });
    return this.endpointView(after);
  }

  async deliveries(
    tenantId: string,
    endpointId: string,
    query: WebhookDeliveryQueryDto,
  ): Promise<WebhookDeliveryView[]> {
    await this.requireOwned(tenantId, endpointId);
    const deliveries = await this.prisma.webhookDelivery.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      where: { endpointId, status: query.status, tenantId },
    });
    return deliveries.map((delivery) => this.deliveryView(delivery));
  }

  async redeliver(
    tenantId: string,
    deliveryId: string,
    idempotencyKey: string,
    context: ActionContext,
  ): Promise<WebhookDeliveryView> {
    const requestHash = hash({ deliveryId });
    const existing = await this.prisma.webhookRedeliveryRequest.findUnique({
      where: { tenantId_idempotencyKey: { idempotencyKey, tenantId } },
    });
    if (existing) {
      if (existing.requestHash !== requestHash) throw this.idempotencyConflict();
      const replay = await this.prisma.webhookDelivery.findFirst({
        where: { id: existing.deliveryId, tenantId },
      });
      if (!replay) throw new NotFoundException('Entrega nao encontrada.');
      return this.deliveryView(replay);
    }
    const delivery = await this.prisma.webhookDelivery.findFirst({
      include: { endpoint: true },
      where: { id: deliveryId, tenantId },
    });
    if (!delivery) throw new NotFoundException('Entrega nao encontrada.');
    if (delivery.endpoint.status !== 'ACTIVE') {
      throw new BadRequestException('Ative o endpoint antes da reentrega.');
    }
    try {
      const queued = await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.webhookDelivery.update({
          data: {
            attempts: 0,
            availableAt: new Date(),
            deliveredAt: null,
            lastError: null,
            lockExpiresAt: null,
            lockedAt: null,
            lockedBy: null,
            responseStatus: null,
            status: 'PENDING',
          },
          where: { id: delivery.id },
        });
        await transaction.webhookRedeliveryRequest.create({
          data: {
            actorId: context.userId,
            deliveryId,
            idempotencyKey,
            requestHash,
            result: { deliveryId, status: updated.status },
            tenantId,
          },
        });
        await this.audit.record(
          {
            ...context,
            action: 'WEBHOOK_DELIVERY_REQUEUED',
            after: { status: updated.status },
            before: { status: delivery.status },
            entityId: delivery.id,
            entityType: 'WEBHOOK_DELIVERY',
            tenantId,
          },
          transaction,
        );
        return updated;
      });
      return this.deliveryView(queued);
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
      const raced = await this.prisma.webhookRedeliveryRequest.findUnique({
        where: { tenantId_idempotencyKey: { idempotencyKey, tenantId } },
      });
      if (!raced || raced.requestHash !== requestHash) throw this.idempotencyConflict();
      const replay = await this.prisma.webhookDelivery.findUniqueOrThrow({
        where: { id: raced.deliveryId },
      });
      return this.deliveryView(replay);
    }
  }

  private async requireOwned(tenantId: string, id: string) {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenantId },
    });
    if (!endpoint) throw new NotFoundException('Webhook nao encontrado.');
    return endpoint;
  }

  private endpointView(record: {
    createdAt: Date;
    eventTypes: Array<keyof typeof import('@solis/database').WebhookEventType>;
    id: string;
    lastDeliveredAt: Date | null;
    name: string;
    status: keyof typeof import('@solis/database').WebhookEndpointStatus;
    updatedAt: Date;
    url: string;
    version: number;
  }): WebhookEndpointView {
    return {
      createdAt: record.createdAt.toISOString(),
      eventTypes: record.eventTypes.map((event) => {
        const mapped = publicWebhookEvent.get(event);
        if (!mapped) throw new Error(`Unsupported webhook event type: ${event}`);
        return mapped;
      }),
      id: record.id,
      lastDeliveredAt: record.lastDeliveredAt?.toISOString() ?? null,
      name: record.name,
      status: record.status,
      updatedAt: record.updatedAt.toISOString(),
      url: record.url,
      version: record.version,
    };
  }

  private deliveryView(record: {
    attempts: number;
    createdAt: Date;
    deliveredAt: Date | null;
    endpointId: string;
    eventType: keyof typeof import('@solis/database').WebhookEventType;
    id: string;
    lastError: string | null;
    responseStatus: number | null;
    status: keyof typeof import('@solis/database').WebhookDeliveryStatus;
  }): WebhookDeliveryView {
    const eventType = publicWebhookEvent.get(record.eventType);
    if (!eventType) throw new Error(`Unsupported webhook event type: ${record.eventType}`);
    return {
      attempts: record.attempts,
      createdAt: record.createdAt.toISOString(),
      deliveredAt: record.deliveredAt?.toISOString() ?? null,
      endpointId: record.endpointId,
      eventType,
      id: record.id,
      lastError: record.lastError,
      responseStatus: record.responseStatus,
      status: record.status,
    };
  }

  private versionConflict(): ConflictException {
    return new ConflictException('O webhook foi alterado por outra sessao.');
  }

  private idempotencyConflict(): ConflictException {
    return new ConflictException({
      code: 'IDEMPOTENCY_PAYLOAD_CONFLICT',
      message: 'A chave ja foi usada para outra operacao.',
    });
  }
}
