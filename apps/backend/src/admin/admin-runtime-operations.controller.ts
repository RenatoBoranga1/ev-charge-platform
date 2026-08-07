import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequireAdminPermissions } from './access/admin-access';
import { AdminPermissionGuard } from './access/admin-permission.guard';
import { AdminRuntimeOperationsService } from './admin-runtime-operations.service';

@ApiBearerAuth()
@ApiTags('admin-runtime-operations')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/operations')
export class AdminRuntimeOperationsController {
  constructor(private readonly operations: AdminRuntimeOperationsService) {}

  @RequireAdminPermissions('operations.read')
  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.operations.overview(user.tenantId);
  }

  @RequireAdminPermissions('operations.read')
  @Get('instances')
  instances() {
    return this.operations.listInstances();
  }

  @RequireAdminPermissions('operations.read')
  @Get('workers')
  workers(@CurrentUser() user: AuthUser) {
    return this.operations.listWorkers(user.tenantId);
  }

  @RequireAdminPermissions('operations.backup.read')
  @Get('backups')
  backups() {
    return this.operations.backupStatus();
  }

  @RequireAdminPermissions('operations.backup.read')
  @Get('restore-tests')
  restoreTests() {
    return this.operations.restoreTestStatus();
  }
}
