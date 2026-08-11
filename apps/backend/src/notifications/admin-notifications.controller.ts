import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { RequireAdminPermissions } from '../admin/access/admin-access';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { type AuthUser, CurrentUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { NotificationsService } from './notifications.service';

@ApiBearerAuth()
@ApiTags('admin-notifications')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/notifications')
export class AdminNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @RequireAdminPermissions('notifications.read')
  @Get('deliveries')
  deliveries(@CurrentUser() user: AuthUser): Promise<unknown> {
    return this.notifications.listDeliveriesForAdmin(user.tenantId);
  }

  @RequireAdminPermissions('notifications.retry')
  @Post('deliveries/:id/retry')
  retry(
    @Param('id', ParseUUIDPipe) deliveryId: string,
    @CurrentUser() user: AuthUser,
    @Req() request: CorrelatedRequest,
  ): Promise<unknown> {
    return this.notifications.retryDelivery(deliveryId, user, request.correlationId);
  }
}
