import { Module } from '@nestjs/common';

import { ChargerEventRelay } from '../charging/gateway/charger-event-relay';
import { DistributedModule } from '../distributed/distributed.module';
import { Ocpp16CentralSystemService } from './ocpp16-central-system.service';

@Module({
  imports: [DistributedModule],
  providers: [ChargerEventRelay, Ocpp16CentralSystemService],
  exports: [ChargerEventRelay, Ocpp16CentralSystemService],
})
export class OcppModule {}