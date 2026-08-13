import { SetMetadata } from '@nestjs/common';
import type { TenantFeatureKey } from '@solis/admin-contracts';

export const tenantFeaturesMetadata = 'solis:tenant-features';

export const RequireTenantFeatures = (
  ...features: TenantFeatureKey[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(tenantFeaturesMetadata, features);
