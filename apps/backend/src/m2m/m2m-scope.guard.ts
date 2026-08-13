import {
  CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { M2MScope } from '@solis/admin-contracts';

import { verifyAccessToken } from '../auth/access-token';
import type { ServiceAccountPrincipal } from '../auth/auth-user';
import { updateObservabilityContext } from '../common/observability-context';
import { PrismaService } from '../database/prisma.service';
import { strictTenantMismatch, type TenantAwareRequest } from '../tenancy/tenant-context';
import { fromDatabaseScopes, m2mScopesMetadata } from './m2m-scope';

export interface M2MRequest extends TenantAwareRequest {
  m2m: ServiceAccountPrincipal;
}

@Injectable()
export class M2MScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<M2MScope[]>(m2mScopesMetadata, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required === undefined) return true;
    const request = context.switchToHttp().getRequest<M2MRequest>();
    const [scheme, token] = request.header('authorization')?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException('Token M2M ausente.');
    try {
      const principal = await verifyAccessToken(this.jwt, token);
      if (principal.principalType !== 'SERVICE_ACCOUNT') throw new Error('wrong principal');
      if (strictTenantMismatch(request.tenantContext, principal.tenantId)) throw new Error('tenant mismatch');
      const active = await this.prisma.serviceAccountCredential.findFirst({
        include: { serviceAccount: { include: { tenant: true } } },
        where: {
          id: principal.credentialId,
          serviceAccountId: principal.sub,
          status: 'ACTIVE',
        },
      });
      const now = new Date();
      if (
        !active ||
        active.revokedAt ||
        (active.expiresAt && active.expiresAt <= now) ||
        active.serviceAccount.status !== 'ACTIVE' ||
        active.serviceAccount.tenantId !== principal.tenantId ||
        active.serviceAccount.tenant.status !== 'ACTIVE' ||
        active.serviceAccount.tenant.deletedAt
      ) throw new Error('revoked');
      const currentScopes = fromDatabaseScopes(active.serviceAccount.scopes);
      if (principal.scopes.some((scope) => !currentScopes.includes(scope))) {
        throw new Error('scope revoked');
      }
      if (required.some((scope) => !principal.scopes.includes(scope))) {
        throw new ForbiddenException({
          code: 'M2M_SCOPE_DENIED',
          message: 'A credencial não possui o escopo necessário.',
        });
      }
      request.m2m = principal;
      request.tenantContext = {
        binding: 'STRICT',
        slug: active.serviceAccount.tenant.slug,
        source: 'JWT',
        tenantId: principal.tenantId,
      };
      updateObservabilityContext({
        serviceAccountId: principal.sub,
        tenantId: principal.tenantId,
      });
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new UnauthorizedException('Token M2M inválido ou expirado.');
    }
  }
}
