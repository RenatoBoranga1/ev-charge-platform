import { NotFoundException } from '@nestjs/common';
import type { Request } from 'express';

export type TenantResolutionSource =
  | 'CUSTOM_DOMAIN'
  | 'DEVELOPMENT_DEFAULT'
  | 'INTERNAL_EVENT'
  | 'JWT';

export interface TrustedTenantContext {
  binding: 'FALLBACK' | 'STRICT';
  slug: string;
  source: TenantResolutionSource;
  tenantId: string;
}

export interface TenantAwareRequest extends Request {
  tenantContext?: TrustedTenantContext;
}

export function requireTenantContext(
  request: TenantAwareRequest,
): TrustedTenantContext {
  if (!request.tenantContext) {
    throw new NotFoundException({
      code: 'TENANT_NOT_RESOLVED',
      message: 'Nenhuma empresa ativa foi encontrada para este endereço.',
    });
  }
  return request.tenantContext;
}

export function strictTenantMismatch(
  context: TrustedTenantContext | undefined,
  tenantId: string,
): boolean {
  return context?.binding === 'STRICT' && context.tenantId !== tenantId;
}
