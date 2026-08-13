const apiUrl = (process.env.E2E_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const tenantHost = process.env.E2E_TENANT_HOST ?? 'app.solis.local';
const email = process.env.E2E_ADMIN_EMAIL ?? 'admin@solis.local';
const password = process.env.E2E_ADMIN_PASSWORD ?? 'solis-admin-demo';
const tenantBStation = '21212121-0002-4000-8000-000000000002';
const webhookUrl = process.env.E2E_WEBHOOK_URL;
const webhookControlUrl = process.env.E2E_WEBHOOK_CONTROL_URL;

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      host: tenantHost,
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => null);
  return { body, response };
}

function expectStatus(result, status, step) {
  if (result.response.status !== status) {
    throw new Error(
      `${step}: expected ${status}, got ${result.response.status}: ${JSON.stringify(result.body)}`,
    );
  }
}

const login = await request('/v1/admin/auth/login', {
  body: JSON.stringify({ email, password }),
  method: 'POST',
});
expectStatus(login, 201, 'admin login');
const adminHeaders = { authorization: `Bearer ${login.body.accessToken}` };

const company = await request('/v1/admin/company', { headers: adminHeaders });
expectStatus(company, 200, 'tenant configuration');
const publicFeature = company.body.features.find(({ key }) => key === 'PUBLIC_API');
if (!publicFeature) throw new Error('PUBLIC_API feature flag is missing.');
if (!publicFeature.enabled) {
  const enabled = await request('/v1/admin/company/features/PUBLIC_API', {
    body: JSON.stringify({ enabled: true, version: publicFeature.version }),
    headers: adminHeaders,
    method: 'PATCH',
  });
  expectStatus(enabled, 200, 'enable public API');
}

async function createCredential(scopes) {
  const account = await request('/v1/admin/integrations/service-accounts', {
    body: JSON.stringify({
      description: 'Public API HTTP proof',
      name: `Public API proof ${crypto.randomUUID()}`,
      scopes,
    }),
    headers: adminHeaders,
    method: 'POST',
  });
  expectStatus(account, 201, 'create service account');
  const credential = await request(
    `/v1/admin/integrations/service-accounts/${account.body.id}/credentials`,
    { body: '{}', headers: adminHeaders, method: 'POST' },
  );
  expectStatus(credential, 201, 'create service account credential');
  const token = await request('/v1/m2m/token', {
    body: JSON.stringify({
      client_id: credential.body.clientId,
      client_secret: credential.body.clientSecret,
      grant_type: 'client_credentials',
    }),
    method: 'POST',
  });
  expectStatus(token, 201, 'issue public API token');
  return { account, credential, token };
}

const reader = await createCredential(['stations:read']);
const readerHeaders = { authorization: `Bearer ${reader.token.body.access_token}` };
const stations = await request('/v1/public/stations?limit=10&sort=asc', {
  headers: readerHeaders,
});
expectStatus(stations, 200, 'public station list');
if (!Array.isArray(stations.body.data) || stations.body.data.length === 0) {
  throw new Error('Public station list is empty.');
}
if (JSON.stringify(stations.body).match(/secret|password|authorization/i)) {
  throw new Error('Public API response leaked secret-shaped fields.');
}

const crossTenant = await request(`/v1/public/stations/${tenantBStation}`, {
  headers: readerHeaders,
});
expectStatus(crossTenant, 404, 'cross-tenant station denial');

const missingScope = await request('/v1/public/connectors', {
  headers: readerHeaders,
});
expectStatus(missingScope, 403, 'missing scope denial');

const revoke = await request(
  `/v1/admin/integrations/service-accounts/${reader.account.body.id}/credentials/${reader.credential.body.credentialId}/revoke`,
  { headers: adminHeaders, method: 'POST' },
);
expectStatus(revoke, 201, 'revoke credential');
const revokedAccess = await request('/v1/public/stations', { headers: readerHeaders });
expectStatus(revokedAccess, 401, 'already-issued token revocation');

const rateLimitCredential = await createCredential(['stations:read']);
const rateLimitHeaders = {
  authorization: `Bearer ${rateLimitCredential.token.body.access_token}`,
};
const rateLimitRequests = Number(process.env.E2E_PUBLIC_API_RATE_LIMIT_REQUESTS ?? 125);
const rateLimitProof = await Promise.all(
  Array.from({ length: rateLimitRequests }, () =>
    request('/v1/public/stations?limit=1', { headers: rateLimitHeaders }),
  ),
);
if (!rateLimitProof.some(({ response }) => response.status === 429)) {
  throw new Error(
    `Public API rate limit was not reached after ${rateLimitRequests} requests.`,
  );
}

let webhookProof = 'not-requested';
if (webhookUrl) {
  const refreshedCompany = await request('/v1/admin/company', { headers: adminHeaders });
  expectStatus(refreshedCompany, 200, 'refresh tenant configuration');
  const webhookFeature = refreshedCompany.body.features.find(
    ({ key }) => key === 'WEBHOOKS',
  );
  if (!webhookFeature) throw new Error('WEBHOOKS feature flag is missing.');
  if (!webhookFeature.enabled) {
    const enabled = await request('/v1/admin/company/features/WEBHOOKS', {
      body: JSON.stringify({ enabled: true, version: webhookFeature.version }),
      headers: adminHeaders,
      method: 'PATCH',
    });
    expectStatus(enabled, 200, 'enable webhooks');
  }

  const existingWebhooks = await request('/v1/admin/integrations/webhooks', {
    headers: adminHeaders,
  });
  expectStatus(existingWebhooks, 200, 'list existing webhooks before proof');
  for (const endpoint of existingWebhooks.body) {
    if (
      endpoint.name?.startsWith('Webhook proof ') &&
      endpoint.status !== 'REVOKED'
    ) {
      const revoked = await request(
        `/v1/admin/integrations/webhooks/${endpoint.id}/revoke`,
        {
          body: JSON.stringify({ reason: 'E2E proof cleanup', version: endpoint.version }),
          headers: adminHeaders,
          method: 'POST',
        },
      );
      expectStatus(revoked, 201, 'revoke stale proof webhook');
    }
  }

  const webhook = await request('/v1/admin/integrations/webhooks', {
    body: JSON.stringify({
      eventTypes: ['charger.status.changed'],
      name: `Webhook proof ${crypto.randomUUID()}`,
      url: webhookUrl,
    }),
    headers: adminHeaders,
    method: 'POST',
  });
  expectStatus(webhook, 201, 'create webhook');
  if (!webhook.body.secret?.startsWith('solis_whsec_')) {
    throw new Error('Webhook one-time secret was not returned at creation.');
  }
  if (webhookControlUrl) {
    const configured = await fetch(`${webhookControlUrl.replace(/\/$/, '')}/configure`, {
      body: JSON.stringify({ secret: webhook.body.secret }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
    if (!configured.ok) throw new Error('Webhook receiver could not be configured.');
  }
  const webhookList = await request('/v1/admin/integrations/webhooks', {
    headers: adminHeaders,
  });
  expectStatus(webhookList, 200, 'list webhooks');
  if (JSON.stringify(webhookList.body).includes(webhook.body.secret)) {
    throw new Error('Webhook list returned the one-time secret.');
  }

  const station = await request(`/v1/admin/stations/${stations.body.data[0].id}`, {
    headers: adminHeaders,
  });
  expectStatus(station, 200, 'station detail for webhook trigger');
  const connector = station.body.chargePoints
    .flatMap(({ evses }) => evses)
    .flatMap(({ connectors }) => connectors)[0];
  if (!connector) throw new Error('No connector is available for webhook proof.');
  const nextStatus = connector.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE';
  const changed = await request(`/v1/admin/connectors/${connector.id}/status`, {
    body: JSON.stringify({ status: nextStatus, version: connector.version ?? 1 }),
    headers: adminHeaders,
    method: 'PATCH',
  });
  expectStatus(changed, 200, 'trigger connector webhook');

  let deliveries;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    deliveries = await request(
      `/v1/admin/integrations/webhooks/${webhook.body.endpoint.id}/deliveries`,
      { headers: adminHeaders },
    );
    expectStatus(deliveries, 200, 'webhook delivery history');
    if (deliveries.body.some(({ attempts }) => attempts >= 2)) break;
  }
  const delivery = deliveries?.body[0];
  if (!delivery || delivery.attempts < 2 || delivery.status !== 'DELIVERED') {
    throw new Error(`Webhook retry/delivery was not proven: ${JSON.stringify(delivery)}`);
  }
  if (webhookControlUrl) {
    const stats = await fetch(
      `${webhookControlUrl.replace(/\/$/, '')}/stats`,
    ).then((response) => response.json());
    if (stats.validSignatures < 2 || stats.invalidSignatures !== 0) {
      throw new Error(`Webhook signature was not proven: ${JSON.stringify(stats)}`);
    }
  }
  const redelivered = await request(
    `/v1/admin/integrations/webhooks/deliveries/${delivery.id}/redeliver`,
    {
      headers: { ...adminHeaders, 'idempotency-key': crypto.randomUUID() },
      method: 'POST',
    },
  );
  expectStatus(redelivered, 201, 'manual webhook redelivery');
  const cleanup = await request(
    `/v1/admin/integrations/webhooks/${webhook.body.endpoint.id}/revoke`,
    {
      body: JSON.stringify({
        reason: 'E2E proof cleanup',
        version: webhook.body.endpoint.version,
      }),
      headers: adminHeaders,
      method: 'POST',
    },
  );
  expectStatus(cleanup, 201, 'revoke current proof webhook');
  webhookProof = 'signature-retry-redelivery-proven';
}

console.log(
  JSON.stringify({
    crossTenant: 'denied',
    missingScope: 'denied',
    publicApiFeature: 'enabled',
    rateLimit: 'proven',
    revokedAccessToken: 'denied',
    secretLeakage: 0,
    stations: stations.body.data.length,
    status: 'PUBLIC_API_HTTP_PROOF_OK',
    webhook: webhookProof,
  }),
);
