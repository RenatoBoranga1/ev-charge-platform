import { Global, Module } from '@nestjs/common';

import { RedisModule } from '../redis/redis.module';
import { RuntimeModule } from '../runtime/runtime.module';
import { ChargePointOwnershipService } from './charge-point-ownership.service';
import { InstanceRegistry } from './instance-registry.service';

@Global()
@Module({
  exports: [ChargePointOwnershipService, InstanceRegistry],
  imports: [RedisModule, RuntimeModule],
  providers: [ChargePointOwnershipService, InstanceRegistry],
})
export class DistributedModule {}
