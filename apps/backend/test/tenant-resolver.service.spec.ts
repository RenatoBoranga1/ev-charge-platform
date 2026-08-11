import { TenantResolverService, normalizeTenantHostname } from '../src/tenancy/tenant-resolver.service';

describe('TenantResolverService', () => {
  interface TenantDomainQuery {
    where: { hostname: string; status: string };
  }
  const findTenant = jest.fn<Promise<{ id: string; slug: string } | null>, [unknown]>();
  const findTenantDomain = jest.fn<
    Promise<{ tenant: { id: string; slug: string } } | null>,
    [TenantDomainQuery]
  >();
  const prisma = {
    tenant: { findFirst: findTenant },
    tenantDomain: { findFirst: findTenantDomain },
  };
  const resolver = new TenantResolverService(prisma as never);

  beforeEach(() => jest.clearAllMocks());

  it('normalizes hostnames and rejects values that can bypass host matching', () => {
    expect(normalizeTenantHostname('Enterprise-B.Solis.Local.')).toBe(
      'enterprise-b.solis.local',
    );
    expect(() => normalizeTenantHostname('tenant.example/path')).toThrow();
    expect(() => normalizeTenantHostname('tenant@example.com')).toThrow();
  });

  it('resolves only an active exact custom-domain binding', async () => {
    prisma.tenantDomain.findFirst.mockResolvedValue({
      tenant: { id: 'tenant-b', slug: 'enterprise-b' },
    });

    await expect(resolver.resolveHostname('enterprise-b.solis.local')).resolves.toEqual({
      binding: 'STRICT',
      slug: 'enterprise-b',
      source: 'CUSTOM_DOMAIN',
      tenantId: 'tenant-b',
    });
    expect(findTenantDomain.mock.calls[0]?.[0].where).toMatchObject({
      hostname: 'enterprise-b.solis.local',
      status: 'ACTIVE',
    });
  });

  it('does not fall back for an unknown public hostname', async () => {
    prisma.tenantDomain.findFirst.mockResolvedValue(null);
    await expect(resolver.resolveHostname('unknown.example.com')).resolves.toBeNull();
    expect(prisma.tenant.findFirst).not.toHaveBeenCalled();
  });
});
