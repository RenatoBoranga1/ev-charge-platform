import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { SmartInsightsPage } from './SmartInsightsPage';

vi.mock('../../services/api', () => ({ adminRequest: vi.fn() }));

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

describe('SmartInsightsPage', () => {
  it('renders aggregate metrics without exposing user data or prompts', async () => {
    resetAdminSessionForTests();
    useAdminSession.getState().setSession({
      accessToken: 'access',
      expiresInSeconds: 900,
      membership: {
        id: 'membership', name: 'Admin', permissions: ['smart_features.read'], roles: ['TENANT_ADMIN'], tenantId: 'tenant-1', tenantName: 'Solis',
      },
    });
    vi.mocked(adminRequest).mockResolvedValue({
      assistantProvider: 'disabled',
      averagePredictionErrorSeconds: 90,
      averageRankingLatencyMs: 18,
      confidence: { high: 2, low: 1, medium: 3 },
      fallbackRate: 0.1,
      predictionCount: 6,
      recommendationCount: 10,
      selectionRate: 0.4,
    });
    render(<SmartInsightsPage />, { wrapper });
    expect(await screen.findByRole('heading', { name: 'Recursos inteligentes' })).toBeVisible();
    expect(screen.getByText('40.0%')).toBeVisible();
    expect(screen.queryByText(/driver@solis|user-123|latitude|longitude/i)).not.toBeInTheDocument();
  });
});
