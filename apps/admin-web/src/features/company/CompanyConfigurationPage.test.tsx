import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TenantCompanyConfiguration } from '@solis/admin-contracts';
import type { ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { CompanyConfigurationPage } from './CompanyConfigurationPage';

vi.mock('../../services/api', () => ({ adminRequest: vi.fn() }));

const configuration: TenantCompanyConfiguration = {
  branding: {
    accentColor: '#FBC756', commercialName: 'Solis Plataformas', defaultTheme: 'SYSTEM',
    faviconUrl: null, loginSubtitle: 'Operação segura.', loginTitle: 'Rede Solis', logoUrl: null,
    primaryColor: '#0057A8', secondaryColor: '#071A38', sustainabilityColor: '#66B032',
    symbolUrl: null, version: 1,
  },
  currency: 'BRL',
  domains: [
    { hostname: 'tenant-a.example.com', id: '11111111-1111-4111-8111-111111111111', isPrimary: true, status: 'ACTIVE', verifiedAt: '2026-08-11T12:00:00.000Z', version: 1 },
    { hostname: 'pending.tenant-a.example.com', id: '22222222-2222-4222-8222-222222222222', isPrimary: false, status: 'PENDING', verifiedAt: null, version: 1 },
  ],
  features: [
    { enabled: true, key: 'RESERVATIONS', version: 1 },
    { enabled: false, key: 'SUPPORT', version: 1 },
  ],
  id: 'tenant-a', institutional: { address: null, registrationNumber: null, websiteUrl: null },
  legalName: null, locale: 'pt-BR', name: 'Tenant A',
  quotas: [{ enforced: true, key: 'STATIONS', limit: 10, period: 'STATIC', usage: 2, version: 1, warningThresholdPercent: 80 }],
  slug: 'tenant-a', support: { email: null, phone: null, websiteUrl: null },
  timezone: 'America/Sao_Paulo', version: 1,
};

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

describe('CompanyConfigurationPage', () => {
  beforeEach(() => {
    resetAdminSessionForTests();
    useAdminSession.getState().setSession({
      accessToken: 'access', expiresInSeconds: 900,
      membership: {
        id: 'membership', name: 'Tenant Admin',
        permissions: ['tenant_configuration.read', 'tenant_configuration.manage', 'tenant_branding.manage', 'tenant_domains.manage', 'tenant_features.manage', 'tenant_quotas.manage'],
        roles: ['TENANT_ADMIN'], tenantId: 'tenant-a', tenantName: 'Tenant A',
      },
    });
    vi.mocked(adminRequest).mockReset();
    vi.mocked(adminRequest).mockResolvedValue(configuration);
  });

  it('submits company data without a client-selected tenant', async () => {
    render(<CompanyConfigurationPage />, { wrapper });
    await screen.findByDisplayValue('Tenant A');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company',
      expect.objectContaining({ method: 'PATCH' }),
    ));
    const mutation = vi.mocked(adminRequest).mock.calls.find(([path, init]) => path === '/v1/admin/company' && init?.method === 'PATCH');
    expect(mutation?.[1]?.body).not.toContain('tenantId');
  });

  it('submits runtime branding and semantic theme configuration', async () => {
    render(<CompanyConfigurationPage />, { wrapper });
    await screen.findByText('Empresa e marca');
    fireEvent.click(screen.getByRole('button', { name: 'Marca' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar identidade' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company/branding',
      expect.objectContaining({ method: 'PATCH' }),
    ));
  });

  it('creates and activates only normalized tenant domains', async () => {
    render(<CompanyConfigurationPage />, { wrapper });
    await screen.findByText('Empresa e marca');
    fireEvent.click(screen.getByRole('button', { name: 'Domínios' }));
    expect(screen.getByText('tenant-a.example.com')).toBeVisible();
    fireEvent.change(screen.getByPlaceholderText('recarga.empresa.com.br'), {
      target: { value: 'nova.tenant-a.example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company/domains',
      expect.objectContaining({ method: 'POST' }),
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Ativar após DNS/TLS' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company/domains/22222222-2222-4222-8222-222222222222',
      expect.objectContaining({ method: 'PATCH' }),
    ));
  });

  it('updates quotas through the tenant-owned endpoint', async () => {
    render(<CompanyConfigurationPage />, { wrapper });
    await screen.findByText('Empresa e marca');
    fireEvent.click(screen.getByRole('button', { name: 'Quotas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company/quotas/STATIONS',
      expect.objectContaining({ method: 'PATCH' }),
    ));
  });

  it('updates a feature without sending tenantId', async () => {
    render(<CompanyConfigurationPage />, { wrapper });
    await screen.findByText('Empresa e marca');
    fireEvent.click(screen.getByRole('button', { name: 'Features' }));
    fireEvent.click(screen.getByText('Ativo'));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/company/features/RESERVATIONS',
      expect.objectContaining({ method: 'PATCH' }),
    ));
    const featureMutation = vi.mocked(adminRequest).mock.calls.find(([path]) => path.includes('/features/'));
    expect(featureMutation?.[1]?.body).not.toContain('tenantId');
  });

  it('keeps configuration visible but immutable without manage permissions', async () => {
    useAdminSession.getState().setSession({
      accessToken: 'access', expiresInSeconds: 900,
      membership: {
        id: 'viewer', name: 'Viewer', permissions: ['tenant_configuration.read'],
        roles: ['VIEWER'], tenantId: 'tenant-a', tenantName: 'Tenant A',
      },
    });
    render(<CompanyConfigurationPage />, { wrapper });
    expect(await screen.findByDisplayValue('Tenant A')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar dados' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Features' }));
    expect(screen.getByRole('button', { name: 'Ativo' })).toBeDisabled();
  });
});
