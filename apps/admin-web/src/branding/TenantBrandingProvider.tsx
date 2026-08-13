import type { TenantRuntimeConfiguration } from '@solis/admin-contracts';
import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  useContext,
  useEffect,
  type PropsWithChildren,
} from 'react';

import { applyThemeTokens, resolveThemeMode } from '../design-system/theme';
import { tenantRuntimeRequest } from '../services/api';

export const solisRuntimeConfiguration: TenantRuntimeConfiguration = {
  branding: {
    accentColor: '#FBC756',
    commercialName: 'Solis Plataformas',
    defaultTheme: 'SYSTEM',
    faviconUrl: null,
    loginSubtitle: 'Estações, recargas e pagamentos em um ambiente seguro e auditável.',
    loginTitle: 'Operação inteligente da rede Solis.',
    logoUrl: null,
    primaryColor: '#0057A8',
    secondaryColor: '#071A38',
    sustainabilityColor: '#66B032',
    symbolUrl: null,
  },
  enabledFeatures: [],
  locale: 'pt-BR',
  support: { email: null, phone: null, websiteUrl: null },
  timezone: 'America/Sao_Paulo',
};

const TenantBrandingContext = createContext<TenantRuntimeConfiguration>(
  solisRuntimeConfiguration,
);

function applyDocumentBranding(
  branding: TenantRuntimeConfiguration['branding'],
): void {
  document.title = `${branding.commercialName} · Operações`;
  const existing = document.querySelector<HTMLLinkElement>('link[data-tenant-favicon]');
  if (!branding.faviconUrl) {
    existing?.remove();
    return;
  }
  const favicon = existing ?? document.createElement('link');
  favicon.dataset.tenantFavicon = 'true';
  favicon.rel = 'icon';
  favicon.href = branding.faviconUrl;
  if (!existing) document.head.append(favicon);
}

export function TenantBrandingProvider({ children }: PropsWithChildren) {
  const query = useQuery({
    queryFn: tenantRuntimeRequest,
    queryKey: ['tenant-runtime', window.location.hostname],
    retry: false,
    staleTime: 5 * 60_000,
  });
  const runtime = query.data ?? solisRuntimeConfiguration;

  useEffect(() => {
    applyDocumentBranding(runtime.branding);
    applyThemeTokens(
      resolveThemeMode(
        runtime.branding.defaultTheme.toLowerCase() as 'dark' | 'light' | 'system',
      ),
      runtime.branding,
    );
  }, [runtime]);

  return (
    <TenantBrandingContext.Provider value={runtime}>
      {children}
    </TenantBrandingContext.Provider>
  );
}

export function useTenantBranding(): TenantRuntimeConfiguration {
  return useContext(TenantBrandingContext);
}
