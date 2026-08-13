import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { tenantRuntimeRequest } from '../services/api';
import { TenantBrandingProvider, useTenantBranding } from './TenantBrandingProvider';

vi.mock('../services/api', () => ({ tenantRuntimeRequest: vi.fn() }));

function BrandingProbe() {
  const runtime = useTenantBranding();
  return <span>{runtime.branding.commercialName}</span>;
}

describe('TenantBrandingProvider', () => {
  it('applies trusted runtime tokens and tenant metadata', async () => {
    vi.mocked(tenantRuntimeRequest).mockResolvedValue({
      branding: {
        accentColor: '#FFB000',
        commercialName: 'Enterprise B Energia',
        defaultTheme: 'LIGHT',
        faviconUrl: 'https://assets.example/favicon.png',
        loginSubtitle: 'Operação do tenant B.',
        loginTitle: 'Tenant B',
        logoUrl: null,
        primaryColor: '#5B21B6',
        secondaryColor: '#24113D',
        sustainabilityColor: '#22C55E',
        symbolUrl: null,
      },
      enabledFeatures: ['RESERVATIONS'],
      locale: 'pt-BR',
      support: { email: null, phone: null, websiteUrl: null },
      timezone: 'America/Sao_Paulo',
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TenantBrandingProvider><BrandingProbe /></TenantBrandingProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Enterprise B Energia')).toBeVisible();
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#5B21B6');
    expect(document.title).toContain('Enterprise B Energia');
  });
});
