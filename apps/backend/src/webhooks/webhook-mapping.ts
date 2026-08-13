import type { PublicWebhookEventType } from '@solis/admin-contracts';
import { WebhookEventType } from '@solis/database';

export const databaseWebhookEvent: Record<
  PublicWebhookEventType,
  WebhookEventType
> = {
  'charger.status.changed': WebhookEventType.CHARGER_STATUS_CHANGED,
  'charging.session.completed': WebhookEventType.CHARGING_SESSION_COMPLETED,
  'charging.session.started': WebhookEventType.CHARGING_SESSION_STARTED,
  'charging.session.updated': WebhookEventType.CHARGING_SESSION_UPDATED,
  'payment.completed': WebhookEventType.PAYMENT_COMPLETED,
  'payment.failed': WebhookEventType.PAYMENT_FAILED,
};

export const publicWebhookEvent = new Map<WebhookEventType, PublicWebhookEventType>(
  Object.entries(databaseWebhookEvent).map(([publicName, databaseName]) => [
    databaseName,
    publicName as PublicWebhookEventType,
  ]),
);
