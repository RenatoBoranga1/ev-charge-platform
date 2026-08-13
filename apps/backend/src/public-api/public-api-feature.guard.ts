import { CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

import { PrismaService } from '../database/prisma.service';
import type { M2MRequest } from '../m2m/m2m-scope.guard';

@Injectable()
export class PublicApiFeatureGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<M2MRequest>();
    const feature = await this.prisma.tenantFeatureFlag.findUnique({
      where: { tenantId_key: { key: 'PUBLIC_API', tenantId: request.m2m.tenantId } },
    });
    if (!feature?.enabled) {
      throw new ForbiddenException({
        code: 'PUBLIC_API_DISABLED',
        message: 'A Public API nÃ£o estÃ¡ habilitada para este tenant.',
      });
    }
    return true;
  }
}
