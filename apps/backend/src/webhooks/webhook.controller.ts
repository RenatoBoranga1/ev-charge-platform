import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';

import { CurrentUser, type AuthUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { RequireTenantFeatures } from '../tenancy/tenant-feature';
import { TenantFeatureGuard } from '../tenancy/tenant-feature.guard';
import {
  RequireAdminPermissions,
  type AdminRequest,
} from '../admin/access/admin-access';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import {
  CreateWebhookEndpointDto,
  RevokeWebhookEndpointDto,
  RotateWebhookSecretDto,
  SetWebhookEnabledDto,
  UpdateWebhookEndpointDto,
  WebhookDeliveryQueryDto,
} from './dto/webhook.dto';
import { WebhookEndpointService } from './webhook-endpoint.service';

function actionContext(
  request: AdminRequest & CorrelatedRequest,
  userId: string,
) {
  return {
    correlationId: request.correlationId,
    ipAddress: request.ip,
    userAgent: request.header('user-agent'),
    userId,
  };
}

function idempotencyKey(value: string | undefined): string {
  const key = value?.trim();
  if (!key || key.length > 160) {
    throw new BadRequestException('Idempotency-Key obrigatoria e limitada a 160 caracteres.');
  }
  return key;
}

@ApiBearerAuth()
@ApiTags('admin-webhooks')
@UseGuards(AdminPermissionGuard, TenantFeatureGuard)
@RequireTenantFeatures('WEBHOOKS')
@Controller('v1/admin/integrations/webhooks')
export class WebhookController {
  constructor(private readonly webhooks: WebhookEndpointService) {}

  @RequireAdminPermissions('webhooks.read')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.webhooks.list(user.tenantId);
  }

  @RequireAdminPermissions('webhooks.manage')
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateWebhookEndpointDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.create(
      user.tenantId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('webhooks.manage')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: UpdateWebhookEndpointDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.update(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('webhooks.manage')
  @Patch(':id/status')
  status(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: SetWebhookEnabledDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.setEnabled(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('webhooks.manage')
  @Post(':id/rotate-secret')
  rotate(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: RotateWebhookSecretDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.rotateSecret(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('webhooks.manage')
  @Post(':id/revoke')
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: RevokeWebhookEndpointDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.revoke(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('webhooks.read')
  @Get(':id/deliveries')
  deliveries(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: WebhookDeliveryQueryDto,
  ) {
    return this.webhooks.deliveries(user.tenantId, id, query);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @RequireAdminPermissions('webhooks.redeliver')
  @Post('deliveries/:deliveryId/redeliver')
  redeliver(
    @CurrentUser() user: AuthUser,
    @Param('deliveryId', new ParseUUIDPipe()) deliveryId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.webhooks.redeliver(
      user.tenantId,
      deliveryId,
      idempotencyKey(key),
      actionContext(request, user.sub),
    );
  }
}
