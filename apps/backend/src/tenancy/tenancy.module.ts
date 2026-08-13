import { Global, Module } from '@nestjs/common';

import { TenantResolutionMiddleware } from './tenant-resolution.middleware';
import { TenantResolverService } from './tenant-resolver.service';
import { TenantFeatureGuard } from './tenant-feature.guard';
import { TenantRuntimeController } from './tenant-runtime.controller';
import { TenantRuntimeService } from './tenant-runtime.service';
import { TenantQuotaService } from './tenant-quota.service';

@Global()
@Module({
  controllers: [TenantRuntimeController],
  exports: [TenantFeatureGuard, TenantQuotaService, TenantResolverService, TenantResolutionMiddleware, TenantRuntimeService],
  providers: [TenantFeatureGuard, TenantQuotaService, TenantResolverService, TenantResolutionMiddleware, TenantRuntimeService],
})
export class TenancyModule {}
