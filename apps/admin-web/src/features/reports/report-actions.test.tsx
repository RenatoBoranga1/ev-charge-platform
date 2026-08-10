import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest, downloadAdminReport } from '../../services/api';
import { ReportsPage } from './ReportsPage';

vi.mock('../../services/api', () => ({ adminRequest: vi.fn(), downloadAdminReport: vi.fn() }));

const request = vi.mocked(adminRequest);
const download = vi.mocked(downloadAdminReport);

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}

function job(status: string) {
  return {
    completedAt: status === 'COMPLETED' ? '2026-08-07T12:01:00.000Z' : null,
    createdAt: '2026-08-07T12:00:00.000Z',
    errorCode: null,
    expiresAt: '2026-08-08T12:00:00.000Z',
    format: 'CSV',
    id: '11111111-1111-4111-8111-111111111111',
    progress: status === 'COMPLETED' ? 100 : 0,
    reportType: 'CHARGING_SESSIONS',
    rowCount: 2,
    status,
  };
}

describe('report actions', () => {
  beforeEach(() => {
    resetAdminSessionForTests();
    useAdminSession.getState().setSession({
      accessToken: 'access',
      expiresInSeconds: 900,
      membership: {
        id: 'membership',
        name: 'Admin',
        permissions: ['reports.read', 'reports.export'],
        roles: ['TENANT_ADMIN'],
        tenantId: 'tenant',
        tenantName: 'Solis',
      },
    });
    request.mockReset();
    download.mockReset();
  });

  it('downloads only a completed authorized job', async () => {
    request.mockResolvedValue({ data: [job('COMPLETED')], nextCursor: null });
    download.mockResolvedValue(new Blob(['csv']));
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:report'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<ReportsPage />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar' }));
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(
        '/v1/admin/operations/report-jobs/11111111-1111-4111-8111-111111111111/download',
      ),
    );
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it('cancels a queued job through the asynchronous API', async () => {
    request.mockImplementation(
      async (_path, init) =>
        await Promise.resolve().then(() =>
          init?.method === 'POST' ? job('CANCELLED') : { data: [job('QUEUED')], nextCursor: null },
        ),
    );
    render(<ReportsPage />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        '/v1/admin/operations/report-jobs/11111111-1111-4111-8111-111111111111/cancel',
        { method: 'POST' },
      ),
    );
  });
});
