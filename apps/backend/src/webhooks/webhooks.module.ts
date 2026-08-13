import { Module } from '@nestjs/common';

import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { AdminAuditService } from '../admin/audit/admin-audit.service';
import { OutboxModule } from '../outbox/outbox.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { WebhookCryptoService } from './webhook-crypto.service';
import { WebhookDispatcherService } from './webhook-dispatcher.service';
import { WebhookEndpointService } from './webhook-endpoint.service';
import { WebhookEventConsumer } from './webhook-event.consumer';
import { WebhookController } from './webhook.controller';

@Module({
  controllers: [WebhookController],
  exports: [WebhookCryptoService, WebhookDispatcherService, WebhookEndpointService, WebhookEventConsumer],
  imports: [OutboxModule, TenancyModule],
  providers: [
    AdminAuditService,
    AdminPermissionGuard,
    WebhookCryptoService,
    WebhookDispatcherService,
    WebhookEndpointService,
    WebhookEventConsumer,
  ],
})
export class WebhooksModule {}
