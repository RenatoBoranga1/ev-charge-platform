import { NotFoundException } from '@nestjs/common';

import {
  requireTenantContext,
  strictTenantMismatch,
} from '../src/tenancy/tenant-context';

describe('trusted tenant context', () => {
  const strict = {
    binding: 'STRICT' as const,
    slug: 'tenant-a',
    source: 'CUSTOM_DOMAIN' as const,
    tenantId: 'tenant-a',
  };

  it('fails closed when a request has no resolved tenant', () => {
    expect(() => requireTenantContext({} as never)).toThrow(NotFoundException);
  });

  it('rejects a JWT tenant that differs from a strict domain tenant', () => {
    expect(strictTenantMismatch(strict, 'tenant-b')).toBe(true);
    expect(strictTenantMismatch(strict, 'tenant-a')).toBe(false);
  });

  it('keeps the local development fallback compatible with seeded tenants', () => {
    expect(
      strictTenantMismatch({ ...strict, binding: 'FALLBACK' }, 'tenant-b'),
    ).toBe(false);
  });
});
