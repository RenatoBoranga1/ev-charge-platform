import { Global, Module } from '@nestjs/common';

import { TenantResolutionMiddleware } from './tenant-resolution.middleware';
import { TenantResolverService } from './tenant-resolver.service';

@Global()
@Module({
  exports: [TenantResolverService, TenantResolutionMiddleware],
  providers: [TenantResolverService, TenantResolutionMiddleware],
})
export class TenancyModule {}
