import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  CreatedServiceAccountCredential,
  ServiceAccountDetail,
} from '@solis/admin-contracts';
import { useState, type ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { OneTimeSecretDialog, ServiceAccountsPage } from './ServiceAccountsPage';

vi.mock('../../services/api', () => ({ adminRequest: vi.fn() }));
const clipboardWriteText = vi.fn();

const account: ServiceAccountDetail = {
  createdAt: '2026-08-13T12:00:00.000Z',
  credentials: [],
  description: 'ERP operacional',
  id: '11111111-1111-4111-8111-111111111111',
  lastUsedAt: null,
  name: 'ERP Solis',
  revokedAt: null,
  scopes: ['stations:read'],
  status: 'ACTIVE',
  updatedAt: '2026-08-13T12:00:00.000Z',
  version: 1,
};

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}

function SecretHarness({ credential }: { credential: CreatedServiceAccountCredential }) {
  const [visible, setVisible] = useState(true);
  return visible ? <OneTimeSecretDialog credential={credential} onClose={() => setVisible(false)} /> : null;
}

function session(permissions: Parameters<typeof useAdminSession.getState> extends never ? never : string[]) {
  useAdminSession.getState().setSession({
    accessToken: 'admin-access',
    expiresInSeconds: 900,
    membership: {
      id: 'membership',
      name: 'Tenant Admin',
      permissions: permissions as never,
      roles: ['TENANT_ADMIN'],
      tenantId: 'tenant-a',
      tenantName: 'Tenant A',
    },
  });
}

describe('ServiceAccountsPage', () => {
  beforeEach(() => {
    resetAdminSessionForTests();
    session([
      'service_accounts.read',
      'service_accounts.manage',
      'service_accounts.credentials.rotate',
    ]);
    vi.mocked(adminRequest).mockReset();
    vi.mocked(adminRequest).mockImplementation((path) => {
      if (path.endsWith(account.id)) return Promise.resolve(account);
      return Promise.resolve([account]);
    });
    Object.assign(navigator, {
      clipboard: { writeText: clipboardWriteText },
    });
    clipboardWriteText.mockReset().mockResolvedValue(undefined);
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
  });

  it('creates an account without accepting a client-selected tenant', async () => {
    vi.mocked(adminRequest).mockImplementation((path, init) => {
      if (path === '/v1/admin/integrations/service-accounts' && init?.method === 'POST') return Promise.resolve(account);
      if (path.endsWith(account.id)) return Promise.resolve(account);
      return Promise.resolve([]);
    });
    render(<ServiceAccountsPage />, { wrapper });
    await screen.findByText('Nova Service Account');
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'ERP Solis' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar Service Account' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      '/v1/admin/integrations/service-accounts',
      expect.objectContaining({ method: 'POST' }),
    ));
    const body = vi.mocked(adminRequest).mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body;
    expect(body).not.toContain('tenantId');
  });

  it('keeps a newly generated secret only in the ephemeral dialog and clears it on close', async () => {
    const credential: CreatedServiceAccountCredential = {
      clientId: 'solis_client_abcdefghijklmnopqrstuvwxyz123456',
      clientSecret: 'solis_secret_this-is-visible-exactly-once-and-never-cached-abcdefghijklmnopqrstuvwxyz',
      credentialId: '22222222-2222-4222-8222-222222222222',
      expiresAt: null,
    };
    render(<SecretHarness credential={credential} />);
    expect(screen.getByText(credential.clientSecret)).toBeVisible();
    expect(screen.getByText(/não poderá ser exibido novamente/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Copiar secret' }));
    await waitFor(() => expect(clipboardWriteText).toHaveBeenCalledWith(credential.clientSecret));
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    expect(screen.queryByText(credential.clientSecret)).not.toBeInTheDocument();
  });

  it('is read-only when the operator lacks management permissions', async () => {
    session(['service_accounts.read']);
    render(<ServiceAccountsPage />, { wrapper });
    expect(await screen.findByText('ERP Solis')).toBeVisible();
    expect(screen.queryByText('Nova Service Account')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ERP Solis/ }));
    expect(await screen.findByLabelText('Nome')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Nova credencial' })).not.toBeInTheDocument();
  });
});
