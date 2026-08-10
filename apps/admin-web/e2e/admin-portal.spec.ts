import { expect, test, type Page } from '@playwright/test';

const session = {
  accessToken: 'short-lived-access-token',
  expiresInSeconds: 900,
  membership: {
    id: 'membership-1',
    name: 'Operador Solis',
    permissions: [
      'stations.read',
      'operations.read',
      'operations.backup.read',
      'reports.read',
      'reports.export',
    ],
    roles: ['VIEWER'],
    tenantId: 'tenant-1',
    tenantName: 'Solis Plataformas',
  },
};

async function mockAdminApi(page: Page): Promise<void> {
  await page.route('**/v1/admin/auth/login', async (route) => {
    await route.fulfill({
      body: JSON.stringify(session),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/auth/logout', async (route) => {
    await route.fulfill({ status: 204 });
  });
  await page.route('**/v1/admin/auth/refresh', async (route) => {
    await route.fulfill({
      body: JSON.stringify(session),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/dashboard', async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        generatedAt: '2026-08-03T12:00:00.000Z',
        metrics: {
          activeSessions: 2,
          completedSessionsThisMonth: 18,
          connectedChargePoints: 4,
          drivers: 21,
          failedCommands: 1,
          reconciliationIssues: 0,
          revenueThisMonth: '1530.50',
          stations: 3,
        },
      }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/health/live', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ service: 'solis-backend', status: 'ok', uptimeSeconds: 60 }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/health/ready', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ checks: {}, service: 'solis-backend', status: 'ok' }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/operations', async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        generatedAt: '2026-08-07T12:00:00.000Z',
        runtime: { inFlight: 0, phase: 'ready' },
        summary: { outboxDlq: 0, outboxPending: 1, reportFailed: 0, reportQueued: 0 },
        version: { application: '0.1.0', buildCommit: 'abc123', buildTime: 'now' },
      }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/operations/instances', async (route) => {
    await route.fulfill({
      body: JSON.stringify({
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
      }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/operations/workers', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ data: [], queues: { outboxPending: 1, reportProcessing: 0 } }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/operations/backups', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ available: false, data: [], message: 'Backups não habilitados.' }),
      contentType: 'application/json',
      status: 200,
    });
  });
  await page.route('**/v1/admin/operations/restore-tests', async (route) => {
    await route.fulfill({
      body: JSON.stringify({ available: false, data: [], message: 'Restore isolado.' }),
      contentType: 'application/json',
      status: 200,
    });
  });
}

async function login(page: Page): Promise<void> {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('E-mail').fill('operador@solis.local');
  await page.getByLabel('Senha').fill('senha-segura');
  await page.getByRole('button', { name: 'Entrar com segurança' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.beforeEach(async ({ page }) => {
  await mockAdminApi(page);
});

test('authenticates, renders the operational dashboard and logs out', async ({ page }) => {
  await login(page);

  await expect(page.getByRole('heading', { name: 'Visão geral operacional' })).toBeVisible();
  await expect(page.getByText('3', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Solis Plataformas')).toBeVisible();

  await page.getByLabel('Tema da interface').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.setViewportSize({ height: 800, width: 390 });
  await page.getByRole('button', { name: 'Abrir navegação' }).click();
  await expect(page.getByRole('navigation')).toBeVisible();

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('hides unauthorized actions and denies a protected direct route', async ({ page }) => {
  await login(page);

  await expect(page.getByRole('link', { name: 'Pagamentos' })).toHaveCount(0);
  await page.context().addCookies([
    {
      name: 'solis_admin_csrf',
      url: 'http://127.0.0.1:4173',
      value: 'csrf-token',
    },
  ]);
  await page.goto('/admin/stations/new');
  await expect(page.getByRole('alert').getByText('Acesso não autorizado')).toBeVisible();
});

test('opens the production operations view with safe runtime data', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { exact: true, name: 'Operações' }).click();
  await expect(page).toHaveURL(/\/admin\/operations$/);
  await expect(page.getByRole('heading', { name: 'Operações da plataforma' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Instâncias ativas da plataforma' })).toBeVisible();
  await expect(page.getByText('solis-backend')).toBeVisible();
  await expect(page.getByText(/password|secret|token/i)).toHaveCount(0);
});
