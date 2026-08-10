import { Module } from '@nestjs/common';

import { OutboxModule } from '../outbox/outbox.module';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { AdminNotificationsController } from './admin-notifications.controller';
import { EmailGateway } from './email/email.gateway';
import { SmtpEmailGateway } from './email/smtp-email.gateway';
import { NotificationConsumerService } from './notification-consumer.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [OutboxModule],
  controllers: [AdminNotificationsController, NotificationsController],
  providers: [
    NotificationConsumerService,
    NotificationDeliveryService,
    NotificationsService,
    SmtpEmailGateway,
    AdminPermissionGuard,
    { provide: EmailGateway, useExisting: SmtpEmailGateway },
  ],
  exports: [NotificationConsumerService, NotificationDeliveryService, NotificationsService],
})
export class NotificationsModule {}
