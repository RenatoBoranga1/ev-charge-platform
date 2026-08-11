import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  NotificationChannel,
  NotificationDeliveryStatus,
  Prisma,
} from '@solis/database';

import type { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import type { EventEnvelope } from '../outbox/event-bus/event-bus';
import type { ListNotificationsDto } from './dto/list-notifications.dto';
import type { UpdateNotificationPreferenceDto } from './dto/update-notification-preference.dto';
import {
  normalizeNotificationEvent,
  notificationCopyFor,
  notificationEventTypes,
} from './notification-event.catalog';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(input: ListNotificationsDto, user: AuthUser) {
    const rows = await this.prisma.notification.findMany({
      include: { deliveries: true },
      orderBy: { createdAt: 'desc' },
      take: input.limit,
      where: {
        archivedAt: null,
        ...(input.unreadOnly ? { readAt: null } : {}),
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    return rows.map((notification) => ({
      ...notification,
      createdAt: notification.createdAt.toISOString(),
      expiresAt: notification.expiresAt?.toISOString() ?? null,
      readAt: notification.readAt?.toISOString() ?? null,
    }));
  }

  async unreadCount(user: AuthUser) {
    return {
      count: await this.prisma.notification.count({
        where: {
          archivedAt: null,
          readAt: null,
          tenantId: user.tenantId,
          userId: user.sub,
        },
      }),
    };
  }

  async markRead(notificationId: string, user: AuthUser) {
    const result = await this.prisma.notification.updateMany({
      data: { readAt: new Date() },
      where: {
        id: notificationId,
        readAt: null,
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    if (result.count === 0) {
      const exists = await this.prisma.notification.findFirst({
        select: { id: true, readAt: true },
        where: { id: notificationId, tenantId: user.tenantId, userId: user.sub },
      });
      if (!exists) throw new NotFoundException('Notificacao nao encontrada.');
      return { id: exists.id, readAt: exists.readAt?.toISOString() ?? null };
    }
    const notification = await this.prisma.notification.findUniqueOrThrow({
      select: { id: true, readAt: true },
      where: { id: notificationId },
    });
    return { id: notification.id, readAt: notification.readAt?.toISOString() ?? null };
  }

  async markAllRead(user: AuthUser) {
    const readAt = new Date();
    const result = await this.prisma.notification.updateMany({
      data: { readAt },
      where: {
        archivedAt: null,
        readAt: null,
        tenantId: user.tenantId,
        userId: user.sub,
      },
    });
    return { count: result.count, readAt: readAt.toISOString() };
  }

  async preferences(user: AuthUser) {
    const stored = await this.prisma.notificationPreference.findMany({
      where: { tenantId: user.tenantId, userId: user.sub },
    });
    const byType = new Map(stored.map((preference) => [preference.eventType, preference]));
    return notificationEventTypes.map((eventType) => {
      const preference = byType.get(eventType);
      return {
        emailEnabled: preference?.emailEnabled ?? true,
        eventType,
        inAppEnabled: preference?.inAppEnabled ?? true,
        pushEnabled: preference?.pushEnabled ?? false,
        version: preference?.version ?? 0,
      };
    });
  }

  async updatePreference(
    eventType: string,
    input: UpdateNotificationPreferenceDto,
    user: AuthUser,
  ) {
    if (!notificationEventTypes.includes(eventType)) {
      throw new NotFoundException('Tipo de notificacao desconhecido.');
    }
    const current = await this.prisma.notificationPreference.findUnique({
      where: { userId_eventType: { eventType, userId: user.sub } },
    });
    if (current && input.version !== undefined && current.version !== input.version) {
      throw new ConflictException({
        code: 'OPTIMISTIC_LOCK_CONFLICT',
        message: 'As preferencias foram alteradas em outro dispositivo.',
      });
    }
    return this.prisma.notificationPreference.upsert({
      create: {
        emailEnabled: input.emailEnabled,
        eventType,
        inAppEnabled: input.inAppEnabled,
        pushEnabled: input.pushEnabled,
        tenantId: user.tenantId,
        userId: user.sub,
      },
      update: {
        emailEnabled: input.emailEnabled,
        inAppEnabled: input.inAppEnabled,
        pushEnabled: input.pushEnabled,
        version: { increment: 1 },
      },
      where: { userId_eventType: { eventType, userId: user.sub } },
    });
  }

  async listDeliveriesForAdmin(tenantId: string) {
    return this.prisma.notificationDelivery.findMany({
      include: {
        notification: {
          include: { user: { select: { email: true, id: true, name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      where: { notification: { tenantId } },
    });
  }

  async retryDelivery(deliveryId: string, user: AuthUser, correlationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const delivery = await tx.notificationDelivery.findFirst({
        include: { notification: true },
        where: { id: deliveryId, notification: { tenantId: user.tenantId } },
      });
      if (!delivery) throw new NotFoundException('Entrega nao encontrada.');
      if (delivery.status !== NotificationDeliveryStatus.FAILED) {
        throw new ConflictException('Somente entregas com falha podem ser reenviadas.');
      }
      const updated = await tx.notificationDelivery.update({
        data: {
          availableAt: new Date(),
          lastError: null,
          status: NotificationDeliveryStatus.PENDING,
        },
        where: { id: delivery.id },
      });
      await tx.auditLog.create({
        data: {
          action: 'NOTIFICATION_DELIVERY_RETRIED',
          after: { status: updated.status },
          before: { status: delivery.status },
          correlationId,
          entityId: delivery.id,
          entityType: 'NotificationDelivery',
          tenantId: user.tenantId,
          userId: user.sub,
        },
      });
      return updated;
    });
  }

  async materialize(
    event: EventEnvelope,
    tx: Prisma.TransactionClient,
  ): Promise<Prisma.InputJsonValue | undefined> {
    const eventType = normalizeNotificationEvent(event.eventType, event.payload);
    if (!eventType) return { ignored: true };
    const userId = event.payload.userId;
    if (typeof userId !== 'string') return { ignored: true };
    const user = await tx.user.findFirst({
      select: { email: true, id: true },
      where: { deletedAt: null, id: userId, tenantId: event.tenantId },
    });
    if (!user) return { ignored: true };
    const preference = await tx.notificationPreference.findUnique({
      where: { userId_eventType: { eventType, userId } },
    });
    const inAppEnabled = preference?.inAppEnabled ?? true;
    const emailEnabled = preference?.emailEnabled ?? true;
    const pushEnabled = preference?.pushEnabled ?? false;
    if (!inAppEnabled && !emailEnabled && !pushEnabled) return { ignored: true };

    const copy = notificationCopyFor(eventType, event.payload);
    const notification = await tx.notification.upsert({
      create: {
        body: copy.body,
        data: event.payload as Prisma.InputJsonValue,
        deduplicationKey: event.eventId,
        eventType,
        tenantId: event.tenantId,
        title: copy.title,
        userId,
      },
      update: {},
      where: {
        tenantId_userId_deduplicationKey: {
          deduplicationKey: event.eventId,
          tenantId: event.tenantId,
          userId,
        },
      },
    });
    const deliveries = [
      ...(inAppEnabled
        ? [
            {
              channel: NotificationChannel.IN_APP,
              deliveredAt: new Date(),
              status: NotificationDeliveryStatus.DELIVERED,
            },
          ]
        : []),
      ...(emailEnabled
        ? [
            {
              channel: NotificationChannel.EMAIL,
              deliveredAt: null,
              status: NotificationDeliveryStatus.PENDING,
            },
          ]
        : []),
      ...(pushEnabled
        ? [
            {
              channel: NotificationChannel.PUSH,
              deliveredAt: null,
              status: NotificationDeliveryStatus.PENDING,
            },
          ]
        : []),
    ];
    for (const delivery of deliveries) {
      await tx.notificationDelivery.upsert({
        create: { ...delivery, notificationId: notification.id },
        update: {},
        where: {
          notificationId_channel: {
            channel: delivery.channel,
            notificationId: notification.id,
          },
        },
      });
    }
    return { notificationId: notification.id };
  }
}
