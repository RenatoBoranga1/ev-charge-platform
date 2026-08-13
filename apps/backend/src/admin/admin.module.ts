import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChargingModule } from '../charging/charging.module';
import { OutboxModule } from '../outbox/outbox.module';
import { PaymentsModule } from '../payments/payments.module';
import { AdminPermissionGuard } from './access/admin-permission.guard';
import { AdminAuthController } from './access/admin-auth.controller';
import { AdminAuthService } from './access/admin-auth.service';
import { AdminOutboxController } from './admin-outbox.controller';
import { AdminOutboxService } from './admin-outbox.service';
import { AdminRuntimeOperationsController } from './admin-runtime-operations.controller';
import { AdminRuntimeOperationsService } from './admin-runtime-operations.service';
import { AdminOperationsController } from './admin-operations.controller';
import { AdminOperationsService } from './admin-operations.service';
import { AdminAuditService } from './audit/admin-audit.service';
import { TenantConfigurationController } from './enterprise/tenant-configuration.controller';
import { TenantConfigurationService } from './enterprise/tenant-configuration.service';

@Module({
  controllers: [
    AdminAuthController,
    AdminOperationsController,
    AdminOutboxController,
    AdminRuntimeOperationsController,
    TenantConfigurationController,
  ],
  imports: [AuthModule, ChargingModule, OutboxModule, PaymentsModule],
  providers: [
    AdminAuditService,
    AdminAuthService,
    AdminOperationsService,
    AdminOutboxService,
    AdminPermissionGuard,
    AdminRuntimeOperationsService,
    TenantConfigurationService,
  ],
})
export class AdminModule {}
