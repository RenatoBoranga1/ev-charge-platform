import {
  CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { updateObservabilityContext } from '../common/observability-context';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedRequest } from './auth-user';
import { verifyAccessToken } from './access-token';
import { publicRouteMetadata } from './public.decorator';
import {
  strictTenantMismatch,
  type TenantAwareRequest,
} from '../tenancy/tenant-context';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(publicRouteMetadata, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & TenantAwareRequest>();
    const authorization = request.header('authorization');
    const [scheme, token] = authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Token de acesso ausente.');
    }

    try {
      const user = await verifyAccessToken(this.jwt, token);
      if (user.principalType === 'SERVICE_ACCOUNT' || !('email' in user)) {
        throw new UnauthorizedException('Token M2M não é válido nesta área.');
      }
      if (strictTenantMismatch(request.tenantContext, user.tenantId)) {
        throw new UnauthorizedException('Token não pertence ao tenant resolvido.');
      }
      const active = await this.prisma.user.findFirst({
        select: { id: true },
        where: {
          deletedAt: null,
          id: user.sub,
          isBlocked: false,
          tenantId: user.tenantId,
          tenant: { deletedAt: null, status: 'ACTIVE' },
        },
      });
      if (!active) {
        throw new UnauthorizedException('Sessão revogada ou usuário bloqueado.');
      }
      request.user = user;
      updateObservabilityContext({ tenantId: user.tenantId, userId: user.sub });
      return true;
    } catch {
      throw new UnauthorizedException('Token de acesso inválido ou expirado.');
    }
  }

}
