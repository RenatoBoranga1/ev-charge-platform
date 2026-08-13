import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { M2MScope } from '@solis/admin-contracts';

export interface AuthUser {
  email: string;
  principalType: 'ADMIN' | 'USER';
  role: string;
  sub: string;
  tenantId: string;
}

export interface ServiceAccountPrincipal {
  credentialId: string;
  principalType: 'SERVICE_ACCOUNT';
  scopes: M2MScope[];
  sub: string;
  tenantId: string;
}

export type AccessPrincipal = AuthUser | ServiceAccountPrincipal;

export interface AuthenticatedRequest extends Request {
  user: AuthUser;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
