import { Module } from '@nestjs/common';

import { OcppModule } from '../ocpp/ocpp.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { VersionController } from './version.controller';

@Module({
  controllers: [HealthController, VersionController],
  imports: [OcppModule],
  providers: [HealthService],
})
export class HealthModule {}
