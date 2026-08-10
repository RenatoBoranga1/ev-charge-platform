import { Module } from '@nestjs/common';

import { OcppModule } from '../ocpp/ocpp.module';
import { ReportExportModule } from '../report-exports/report-export.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { VersionController } from './version.controller';

@Module({
  controllers: [HealthController, VersionController],
  imports: [OcppModule, ReportExportModule],
  providers: [HealthService],
})
export class HealthModule {}
