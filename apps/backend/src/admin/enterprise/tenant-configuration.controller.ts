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
  RequireAdminPermissions,
  type AdminRequest,
} from '../access/admin-access';
import { AdminPermissionGuard } from '../access/admin-permission.guard';
import {
  CreateTenantDomainDto,
  TenantFeatureKeyParamDto,
  TenantQuotaKeyParamDto,
  UpdateTenantBrandingDto,
  UpdateTenantCompanyDto,
  UpdateTenantDomainDto,
  UpdateTenantFeatureDto,
  UpdateTenantQuotaDto,
} from './tenant-configuration.dto';
import { TenantConfigurationService } from './tenant-configuration.service';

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
@ApiTags('admin-tenant-configuration')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/company')
export class TenantConfigurationController {
  constructor(private readonly configuration: TenantConfigurationService) {}

  @RequireAdminPermissions('tenant_configuration.read')
  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.configuration.overview(user.tenantId);
  }

  @RequireAdminPermissions('tenant_configuration.manage')
  @Patch()
  updateCompany(
    @CurrentUser() user: AuthUser,
    @Body() input: UpdateTenantCompanyDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.updateCompany(
      user.tenantId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('tenant_branding.manage')
  @Patch('branding')
  updateBranding(
    @CurrentUser() user: AuthUser,
    @Body() input: UpdateTenantBrandingDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.updateBranding(
      user.tenantId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('tenant_domains.manage')
  @Post('domains')
  createDomain(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateTenantDomainDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.createDomain(
      user.tenantId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('tenant_domains.manage')
  @Patch('domains/:id')
  updateDomain(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) domainId: string,
    @Body() input: UpdateTenantDomainDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.updateDomain(
      user.tenantId,
      domainId,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('tenant_features.manage')
  @Patch('features/:key')
  updateFeature(
    @CurrentUser() user: AuthUser,
    @Param() param: TenantFeatureKeyParamDto,
    @Body() input: UpdateTenantFeatureDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.updateFeature(
      user.tenantId,
      param.key,
      input,
      actionContext(request, user.sub),
    );
  }

  @RequireAdminPermissions('tenant_quotas.manage')
  @Patch('quotas/:key')
  updateQuota(
    @CurrentUser() user: AuthUser,
    @Param() param: TenantQuotaKeyParamDto,
    @Body() input: UpdateTenantQuotaDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ) {
    return this.configuration.updateQuota(
      user.tenantId,
      param.key,
      input,
      actionContext(request, user.sub),
    );
  }
}
