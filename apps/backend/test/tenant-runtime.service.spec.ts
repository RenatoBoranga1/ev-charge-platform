import { TenantRuntimeService } from '../src/tenancy/tenant-runtime.service';

describe('TenantRuntimeService', () => {
  const findFirst = jest.fn();
  const service = new TenantRuntimeService({
    tenant: { findFirst },
  } as never);

  beforeEach(() => jest.clearAllMocks());

  it('returns only the trusted tenant runtime configuration', async () => {
    findFirst.mockResolvedValue({
      branding: {
        accentColor: '#FFB000',
        commercialName: 'Tenant B Energia',
        defaultTheme: 'DARK',
        faviconUrl: 'https://assets.example/favicon.png',
        loginSubtitle: 'Operação segura do tenant B.',
        loginTitle: 'Bem-vindo ao Tenant B',
        logoUrl: null,
        primaryColor: '#5B21B6',
        secondaryColor: '#24113D',
        sustainabilityColor: '#22C55E',
        symbolUrl: null,
      },
      featureFlags: [{ key: 'RESERVATIONS' }],
      locale: 'pt-BR',
      name: 'Tenant B',
      supportConfiguration: { email: 'support@example.com' },
      timezone: 'America/Sao_Paulo',
    });

    await expect(service.resolve('tenant-b')).resolves.toMatchObject({
      branding: { commercialName: 'Tenant B Energia', defaultTheme: 'DARK' },
      enabledFeatures: ['RESERVATIONS'],
    });
    expect(findFirst).toHaveBeenCalledWith({
      include: {
        branding: true,
        featureFlags: { where: { enabled: true } },
      },
      where: {
        deletedAt: null,
        id: 'tenant-b',
        status: 'ACTIVE',
      },
    });
  });

  it('falls back field by field when persisted branding is invalid', async () => {
    findFirst.mockResolvedValue({
      branding: {
        accentColor: 'orange',
        commercialName: '   ',
        defaultTheme: 'UNKNOWN',
        faviconUrl: 'http://unsafe.example/favicon.png',
        loginSubtitle: null,
        loginTitle: null,
        logoUrl: 'not-a-url',
        primaryColor: '#XYZXYZ',
        secondaryColor: '#071A38',
        sustainabilityColor: '#66B032',
        symbolUrl: null,
      },
      featureFlags: [],
      locale: 'pt-BR',
      name: 'Empresa Segura',
      supportConfiguration: null,
      timezone: 'America/Sao_Paulo',
    });

    const result = await service.resolve('tenant-a');
    expect(result.branding).toMatchObject({
      accentColor: '#FBC756',
      commercialName: 'Empresa Segura',
      defaultTheme: 'SYSTEM',
      faviconUrl: null,
      logoUrl: null,
      primaryColor: '#0057A8',
    });
  });
});
