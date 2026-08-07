import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { RequireAdminPermissions, type AdminRequest } from '../admin/access/admin-access';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import type { CorrelatedRequest } from '../common/correlation-id.middleware';
import { CreateReportExportDto, ReportExportListQueryDto } from './report-export.dto';
import { ReportExportService } from './report-export.service';

function context(request: AdminRequest & CorrelatedRequest) {
  return {
    correlationId: request.correlationId,
    ipAddress: request.ip,
    userAgent: request.header('user-agent'),
  };
}

@ApiBearerAuth()
@ApiTags('admin-report-exports')
@UseGuards(AdminPermissionGuard)
@Controller('v1/admin/operations/report-jobs')
export class ReportExportController {
  constructor(private readonly reports: ReportExportService) {}

  @RequireAdminPermissions('reports.export')
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() input: CreateReportExportDto,
    @Req() request: AdminRequest & CorrelatedRequest,
  ): Promise<unknown> {
    return this.reports.create(user, input, context(request));
  }

  @RequireAdminPermissions('reports.read')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ReportExportListQueryDto): Promise<unknown> {
    return this.reports.list(user.tenantId, query);
  }

  @RequireAdminPermissions('reports.read')
  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<unknown> {
    return this.reports.get(user.tenantId, id);
  }

  @RequireAdminPermissions('reports.export')
  @Post(':id/cancel')
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AdminRequest & CorrelatedRequest,
  ): Promise<unknown> {
    return this.reports.cancel(user, id, context(request));
  }

  @RequireAdminPermissions('reports.read')
  @Get(':id/download')
  async download(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AdminRequest & CorrelatedRequest,
  ): Promise<StreamableFile> {
    const file = await this.reports.download(user, id, context(request));
    return new StreamableFile(file.stream, {
      disposition: `attachment; filename="${file.filename}"`,
      type: 'text/csv; charset=utf-8',
    });
  }
}
