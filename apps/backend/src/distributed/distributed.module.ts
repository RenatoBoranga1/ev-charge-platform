import { Global, Module } from '@nestjs/common';

import { RedisModule } from '../redis/redis.module';
import { RuntimeModule } from '../runtime/runtime.module';
import { ChargePointOwnershipService } from './charge-point-ownership.service';
import { DistributedLockService } from './distributed-lock.service';
import { DistributedRateLimiterService } from './distributed-rate-limiter.service';
import { InstanceRegistry } from './instance-registry.service';

@Global()
@Module({
  exports: [
    ChargePointOwnershipService,
    DistributedLockService,
    DistributedRateLimiterService,
    InstanceRegistry,
  ],
  imports: [RedisModule, RuntimeModule],
  providers: [
    ChargePointOwnershipService,
    DistributedLockService,
    DistributedRateLimiterService,
    InstanceRegistry,
  ],
})
export class DistributedModule {}