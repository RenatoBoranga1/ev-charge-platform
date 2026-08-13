import type {
  CreatedWebhookSecret,
  WebhookDeliveryView,
  WebhookEndpointView,
} from '@solis/admin-contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { resetAdminSessionForTests, useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { WebhooksPanel } from './WebhooksPanel';

vi.mock('../../services/api', () => ({ adminRequest: vi.fn() }));

const endpoint: WebhookEndpointView = {
  createdAt: '2026-08-13T12:00:00.000Z',
  eventTypes: ['charging.session.completed'],
  id: '11111111-1111-4111-8111-111111111111',
  lastDeliveredAt: null,
  name: 'ERP financeiro',
  status: 'ACTIVE',
  updatedAt: '2026-08-13T12:00:00.000Z',
  url: 'https://integration.example/solis',
  version: 1,
};

const delivery: WebhookDeliveryView = {
  attempts: 4,
  createdAt: '2026-08-13T12:05:00.000Z',
  deliveredAt: null,
  endpointId: endpoint.id,
  eventType: 'charging.session.completed',
  id: '22222222-2222-4222-8222-222222222222',
  lastError: 'HTTP 503',
  responseStatus: 503,
  status: 'DEAD_LETTER',
};

const created: CreatedWebhookSecret = {
  endpoint,
  secret: 'solis_whsec_visible-exactly-once-abcdefghijklmnopqrstuvwxyz',
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>
  );
}

function session(permissions: string[]) {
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

describe('WebhooksPanel', () => {
  beforeEach(() => {
    resetAdminSessionForTests();
    vi.mocked(adminRequest).mockReset();
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
  });

  it('keeps read-only operators away from mutations and loads empty delivery history', async () => {
    session(['webhooks.read']);
    vi.mocked(adminRequest).mockImplementation((path) => {
      if (path.endsWith('/deliveries')) return Promise.resolve([]);
      return Promise.resolve([endpoint]);
    });

    render(<WebhooksPanel />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /ERP financeiro/ }));

    expect(await screen.findByText('Nenhum evento foi entregue a este endpoint.')).toBeVisible();
    expect(screen.queryByText('Novo webhook')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desativar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reentregar' })).not.toBeInTheDocument();
  });

  it('creates a webhook and clears its one-time secret after copy and close', async () => {
    session(['webhooks.read', 'webhooks.manage']);
    let endpoints: WebhookEndpointView[] = [];
    vi.mocked(adminRequest).mockImplementation((path, init) => {
      if (path === '/v1/admin/integrations/webhooks' && init?.method === 'POST') {
        endpoints = [endpoint];
        return Promise.resolve(created);
      }
      return Promise.resolve(endpoints);
    });
    const clipboard = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: clipboard } });

    render(<WebhooksPanel />, { wrapper });
    await screen.findByText('Novo webhook');
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'ERP financeiro' } });
    fireEvent.change(screen.getByLabelText('URL HTTPS'), { target: { value: endpoint.url } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar webhook' }));

    expect(await screen.findByText(created.secret)).toBeVisible();
    const createBody = vi.mocked(adminRequest).mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body;
    expect(createBody).not.toContain('tenantId');
    fireEvent.click(screen.getByRole('button', { name: 'Copiar secret' }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith(created.secret));
    expect(screen.getByRole('button', { name: 'Copiado' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    expect(screen.queryByText(created.secret)).not.toBeInTheDocument();
  });

  it('toggles, rotates and manually redelivers a dead-letter event', async () => {
    session(['webhooks.read', 'webhooks.manage', 'webhooks.redeliver']);
    vi.mocked(adminRequest).mockImplementation((path, init) => {
      if (path.endsWith('/deliveries')) return Promise.resolve([delivery]);
      if (path.endsWith('/redeliver')) return Promise.resolve({ ...delivery, status: 'PENDING' });
      if (path.endsWith('/status')) return Promise.resolve({ ...endpoint, status: 'DISABLED', version: 2 });
      if (path.endsWith('/rotate-secret')) {
        return Promise.resolve({ ...created, endpoint: { ...endpoint, version: 2 } });
      }
      if (path === '/v1/admin/integrations/webhooks' && !init?.method) return Promise.resolve([endpoint]);
      return Promise.reject(new Error(`Unexpected request: ${path}`));
    });

    render(<WebhooksPanel />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: /ERP financeiro/ }));
    expect(await screen.findByText('DEAD LETTER')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Reentregar' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      `/v1/admin/integrations/webhooks/deliveries/${delivery.id}/redeliver`,
      expect.objectContaining({ method: 'POST' }),
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledWith(
      `/v1/admin/integrations/webhooks/${endpoint.id}/status`,
      expect.objectContaining({ method: 'PATCH' }),
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Regenerar secret' }));
    expect(await screen.findByText(created.secret)).toBeVisible();
  });

  it('renders list and delivery errors with retry affordances', async () => {
    session(['webhooks.read']);
    vi.mocked(adminRequest).mockRejectedValueOnce(new Error('API indisponivel'));
    render(<WebhooksPanel />, { wrapper });
    expect(await screen.findByRole('alert')).toHaveTextContent('API indisponivel');
    vi.mocked(adminRequest).mockResolvedValueOnce([endpoint]);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    const endpointButton = await screen.findByRole('button', { name: /ERP financeiro/ });
    vi.mocked(adminRequest).mockRejectedValueOnce(new Error('Falha de entrega'));
    fireEvent.click(endpointButton);
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha de entrega');
  });
});
