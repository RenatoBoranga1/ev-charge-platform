import { Module } from '@nestjs/common';

import { IdempotencyService } from '../common/idempotency.service';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { OutboxModule } from '../outbox/outbox.module';
import { ReservationLifecycleService } from './reservation-lifecycle.service';
import { ReservationsController } from './reservations.controller';
import { AdminReservationsController } from './admin-reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [OutboxModule],
  controllers: [AdminReservationsController, ReservationsController],
  providers: [
    AdminPermissionGuard,
    IdempotencyService,
    ReservationLifecycleService,
    ReservationsService,
  ],
  exports: [ReservationsService],
})
export class ReservationsModule {}
