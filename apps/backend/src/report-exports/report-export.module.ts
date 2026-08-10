import { Module } from '@nestjs/common';

import { AdminAuditService } from '../admin/audit/admin-audit.service';
import { AdminPermissionGuard } from '../admin/access/admin-permission.guard';
import { ReportExportController } from './report-export.controller';
import { ReportExportJob } from './report-export.job';
import { ReportExportService } from './report-export.service';
import { FileReportStorage, ReportStorage } from './report-storage';

@Module({
  controllers: [ReportExportController],
  exports: [ReportExportService, ReportStorage],
  providers: [
    AdminAuditService,
    AdminPermissionGuard,
    FileReportStorage,
    ReportExportJob,
    ReportExportService,
    { provide: ReportStorage, useExisting: FileReportStorage },
  ],
})
export class ReportExportModule {}
