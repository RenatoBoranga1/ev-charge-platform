import { Module } from '@nestjs/common';

import { ChargingModule } from '../charging/charging.module';
import { AuthModule } from '../auth/auth.module';
import { DistributedModule } from '../distributed/distributed.module';
import { M2MModule } from '../m2m/m2m.module';
import { OutboxModule } from '../outbox/outbox.module';
import { PublicApiController } from './public-api.controller';
import { PublicApiFeatureGuard } from './public-api-feature.guard';
import { PublicApiRateLimitGuard } from './public-api-rate-limit.guard';
import { PublicApiService } from './public-api.service';

@Module({
  controllers: [PublicApiController],
  exports: [PublicApiService],
  imports: [AuthModule, ChargingModule, DistributedModule, M2MModule, OutboxModule],
  providers: [PublicApiFeatureGuard, PublicApiRateLimitGuard, PublicApiService],
})
export class PublicApiModule {}
