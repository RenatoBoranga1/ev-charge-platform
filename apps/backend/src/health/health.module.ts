import { Module } from '@nestjs/common';

import { OcppModule } from '../ocpp/ocpp.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  controllers: [HealthController],
  imports: [OcppModule],
  providers: [HealthService],
})
export class HealthModule {}
