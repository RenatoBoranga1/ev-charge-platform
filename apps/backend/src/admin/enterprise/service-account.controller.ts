import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, type AuthUser } from '../../auth/auth-user';
import type { CorrelatedRequest } from '../../common/correlation-id.middleware';
import {
  CreateCredentialDto,
  CreateServiceAccountDto,
  RevokeServiceAccountDto,
  SetServiceAccountEnabledDto,
  UpdateServiceAccountDto,
} from '../../m2m/dto/m2m.dto';
import { ServiceAccountService } from '../../m2m/service-account.service';
import {
  RequireAdminPermissions,
  type AdminRequest,
} from '../access/admin-access';
import { AdminPermissionGuard } from '../access/admin-permission.guard';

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

@ApiBearerAuth()
@ApiTags('admin-service-accounts')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/integrations/service-accounts')
export class ServiceAccountController {
  constructor(private readonly serviceAccounts: ServiceAccountService) {}

  @RequireAdminPermissions('service_accounts.read')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.serviceAccounts.list(user.tenantId);
  }

  @RequireAdminPermissions('service_accounts.manage')
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateServiceAccountDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.create(
      user.tenantId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('service_accounts.read')
  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.serviceAccounts.get(user.tenantId, id);
  }

  @RequireAdminPermissions('service_accounts.manage')
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: UpdateServiceAccountDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.update(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('service_accounts.manage')
  @Patch(':id/status')
  setEnabled(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: SetServiceAccountEnabledDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.setEnabled(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('service_accounts.manage')
  @Post(':id/revoke')
  revoke(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: RevokeServiceAccountDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.revoke(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('service_accounts.credentials.rotate')
  @Post(':id/credentials')
  createCredential(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: CreateCredentialDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.createCredential(
      user.tenantId,
      id,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('service_accounts.credentials.rotate')
  @Post(':id/credentials/:credentialId/revoke')
  revokeCredential(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('credentialId', new ParseUUIDPipe()) credentialId: string,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.serviceAccounts.revokeCredential(
      user.tenantId,
      id,
      credentialId,
      actionContext(request, user.sub),
    );
  }
}
