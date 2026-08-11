import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { RequireAdminPermissions } from '../admin/access/admin-access';
import { type AuthUser, CurrentUser } from '../auth/auth-user';
import { AdminSmartInsightsService } from './admin-smart-insights.service';

@ApiBearerAuth()
@ApiTags('admin-smart-features')
@Controller('v1/admin/smart-insights')
@UseGuards(AdminPermissionGuard)
@RequireAdminPermissions('smart_features.read')
export class AdminSmartInsightsController {
  constructor(private readonly insights: AdminSmartInsightsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.insights.get(user.tenantId);
  }
}
