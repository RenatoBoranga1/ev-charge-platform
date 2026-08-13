import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantFeatureKey } from '@solis/admin-contracts';

import type { AuthenticatedRequest } from '../auth/auth-user';
import { PrismaService } from '../database/prisma.service';
import { tenantFeaturesMetadata } from './tenant-feature';

@Injectable()
export class TenantFeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const features = this.reflector.getAllAndMerge<TenantFeatureKey[]>(
      tenantFeaturesMetadata,
      [context.getHandler(), context.getClass()],
    );
    if (!features.length) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const enabled = await this.prisma.tenantFeatureFlag.count({
      where: {
        enabled: true,
        key: { in: [...new Set(features)] },
        tenantId: request.user.tenantId,
      },
    });
    if (enabled !== new Set(features).size) {
      throw new ForbiddenException({
        code: 'TENANT_FEATURE_DISABLED',
        message: 'Este recurso não está habilitado para a empresa.',
      });
    }
    return true;
  }
}
