import { Module } from '@nestjs/common';

import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { OutboxModule } from '../outbox/outbox.module';
import { AdminSupportController } from './admin-support.controller';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

@Module({
  imports: [OutboxModule],
  controllers: [AdminSupportController, SupportController],
  providers: [AdminPermissionGuard, SupportService],
  exports: [SupportService],
})
export class SupportModule {}
