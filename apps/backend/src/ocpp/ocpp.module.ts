import { Module } from '@nestjs/common';

import { ChargerEventRelay } from '../charging/gateway/charger-event-relay';
import { DistributedModule } from '../distributed/distributed.module';
import { OutboxModule } from '../outbox/outbox.module';
import { DistributedOcppCommandRouter } from './distributed-ocpp-command-router.service';
import { Ocpp16CentralSystemService } from './ocpp16-central-system.service';

@Module({
  imports: [DistributedModule, OutboxModule],
  providers: [
    ChargerEventRelay,
    Ocpp16CentralSystemService,
    DistributedOcppCommandRouter,
  ],
  exports: [
    ChargerEventRelay,
    Ocpp16CentralSystemService,
    DistributedOcppCommandRouter,
  ],
})
export class OcppModule {}
