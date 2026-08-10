import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { OperationsPage } from './OperationsPage';
import { ReportsPage } from '../reports/ReportsPage';

vi.mock('../../services/api', () => ({
  adminRequest: vi.fn(),
  downloadAdminReport: vi.fn(),
}));

const request = vi.mocked(adminRequest);

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}

describe('production operations pages', () => {
  beforeEach(() => {
    resetAdminSessionForTests();
    useAdminSession.getState().setSession({
      accessToken: 'access',
      expiresInSeconds: 900,
      membership: {
        id: 'membership',
        name: 'Operations',
        permissions: [
          'operations.read',
          'operations.backup.read',
          'reports.read',
          'reports.export',
        ],
        roles: ['TENANT_ADMIN'],
        tenantId: 'tenant-1',
        tenantName: 'Solis',
      },
    });
    request.mockReset();
  });

  it('renders safe runtime metadata and queue health', async () => {
    request.mockImplementation(async (path) => {
      await Promise.resolve();
      if (path === '/health/live' || path === '/health/ready') return { status: 'ok' };
      if (path === '/v1/admin/operations')
        return {
          generatedAt: '2026-08-07T12:00:00.000Z',
          runtime: { inFlight: 1, phase: 'ready' },
          summary: { outboxDlq: 0, outboxPending: 2, reportFailed: 0, reportQueued: 1 },
          version: { application: '0.1.0', buildCommit: 'abcdef123', buildTime: 'now' },
        };
      if (path.endsWith('/instances'))
        return {
          data: [
            {
              draining: false,
              instanceId: 'backend-1',
              lastHeartbeatAt: '2026-08-07T12:00:00.000Z',
              service: 'solis-backend',
              startedAt: '2026-08-07T11:00:00.000Z',
              status: 'READY',
              version: '0.1.0',
            },
          ],
          generatedAt: '2026-08-07T12:00:00.000Z',
        };
      if (path.endsWith('/workers'))
        return { data: [], queues: { outboxPending: 2, reportProcessing: 0 } };
      return { available: false, data: [], message: 'Não configurado neste ambiente.' };
    });
    render(<OperationsPage />, { wrapper });
    expect(await screen.findByRole('heading', { name: 'Operações da plataforma' })).toBeVisible();
    expect(screen.getByRole('table', { name: 'Instâncias ativas da plataforma' })).toBeVisible();
    expect(screen.getByText('solis-backend')).toBeVisible();
    expect(screen.queryByText(/secret/i)).not.toBeInTheDocument();
  }, 10_000);

  it('queues report exports and exposes progress without synchronous downloads', async () => {
    request.mockImplementation(async (path, init) => {
      await Promise.resolve();
      if (init?.method === 'POST') return { id: 'job-2', status: 'QUEUED' };
      return {
        data: [
          {
            completedAt: null,
            createdAt: '2026-08-07T12:00:00.000Z',
            errorCode: null,
            expiresAt: '2026-08-08T12:00:00.000Z',
            format: 'CSV',
            id: 'job-1',
            progress: 25,
            reportType: 'CHARGING_SESSIONS',
            rowCount: 500,
            status: 'PROCESSING',
          },
        ],
        nextCursor: null,
      };
    });
    render(<ReportsPage />, { wrapper });
    expect(await screen.findByRole('heading', { name: 'Relatórios assíncronos' })).toBeVisible();
    expect(screen.getByText('25%')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Novo CSV' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/v1/admin/operations/report-jobs',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
