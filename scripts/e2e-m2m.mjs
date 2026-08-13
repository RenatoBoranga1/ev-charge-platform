const apiUrl = (process.env.E2E_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const tenantHost = process.env.E2E_TENANT_HOST ?? 'app.solis.local';
const email = process.env.E2E_ADMIN_EMAIL ?? 'admin@solis.local';
const password = process.env.E2E_ADMIN_PASSWORD ?? 'solis-admin-demo';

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
    throw new Error(`${step}: expected ${status}, got ${result.response.status}: ${JSON.stringify(result.body)}`);
  }
}

const login = await request('/v1/admin/auth/login', {
  body: JSON.stringify({ email, password }),
  method: 'POST',
});
expectStatus(login, 201, 'admin login');
const adminHeaders = { authorization: `Bearer ${login.body.accessToken}` };

const tenantOverride = await request('/v1/admin/integrations/service-accounts', {
  body: JSON.stringify({
    description: 'HTTP proof created by e2e:m2m',
    name: `M2M HTTP proof ${crypto.randomUUID()}`,
    scopes: ['stations:read'],
    tenantId: '21212121-2121-4121-8121-212121212121',
  }),
  headers: adminHeaders,
  method: 'POST',
});
expectStatus(tenantOverride, 400, 'arbitrary tenant ownership denial');

const account = await request('/v1/admin/integrations/service-accounts', {
  body: JSON.stringify({
    description: 'HTTP proof created by e2e:m2m',
    name: `M2M HTTP proof ${crypto.randomUUID()}`,
    scopes: ['stations:read'],
  }),
  headers: adminHeaders,
  method: 'POST',
});
expectStatus(account, 201, 'create service account');

const credential = await request(
  `/v1/admin/integrations/service-accounts/${account.body.id}/credentials`,
  { body: '{}', headers: adminHeaders, method: 'POST' },
);
expectStatus(credential, 201, 'create credential');
if (!credential.body.clientSecret?.startsWith('solis_secret_')) {
  throw new Error('one-time secret missing from credential creation');
}

const detail = await request(
  `/v1/admin/integrations/service-accounts/${account.body.id}`,
  { headers: adminHeaders },
);
expectStatus(detail, 200, 'service account detail');
if (JSON.stringify(detail.body).includes(credential.body.clientSecret) || JSON.stringify(detail.body).includes('secretHash')) {
  throw new Error('read endpoint leaked secret material');
}

const token = await request('/v1/m2m/token', {
  body: JSON.stringify({
    client_id: credential.body.clientId,
    client_secret: credential.body.clientSecret,
    grant_type: 'client_credentials',
  }),
  method: 'POST',
});
expectStatus(token, 201, 'M2M token');
const m2mHeaders = {
  authorization: `Bearer ${token.body.access_token}`,
  'x-solis-tenant-id': '21212121-2121-4121-8121-212121212121',
};

const queryOverride = await request('/v1/m2m/resources/stations?tenantId=21212121-2121-4121-8121-212121212121', {
  headers: m2mHeaders,
});
expectStatus(queryOverride, 400, 'arbitrary tenant query denial');

const stations = await request('/v1/m2m/resources/stations', { headers: m2mHeaders });
expectStatus(stations, 200, 'tenant A stations');
if (!Array.isArray(stations.body) || stations.body.length === 0) {
  throw new Error('tenant A station list is empty');
}

const forbidden = await request('/v1/m2m/resources/reports/probe', { headers: m2mHeaders });
expectStatus(forbidden, 403, 'missing scope denial');

const crossTenantId = '21212121-0002-4000-8000-000000000002';
const crossTenant = await request(`/v1/m2m/resources/stations/${crossTenantId}`, {
  headers: m2mHeaders,
});
expectStatus(crossTenant, 404, 'cross-tenant station denial');

const revoke = await request(
  `/v1/admin/integrations/service-accounts/${account.body.id}/credentials/${credential.body.credentialId}/revoke`,
  { headers: adminHeaders, method: 'POST' },
);
expectStatus(revoke, 201, 'credential revocation');

const revokedToken = await request('/v1/m2m/token', {
  body: JSON.stringify({
    client_id: credential.body.clientId,
    client_secret: credential.body.clientSecret,
    grant_type: 'client_credentials',
  }),
  method: 'POST',
});
expectStatus(revokedToken, 401, 'revoked credential token denial');

const revokedAccess = await request('/v1/m2m/resources/stations', { headers: m2mHeaders });
expectStatus(revokedAccess, 401, 'already-issued token revocation');

console.log(JSON.stringify({
  accountId: account.body.id,
  crossTenant: 'denied',
  missingScope: 'denied',
  revokedAccessToken: 'denied',
  secretReadback: 'absent',
  stations: stations.body.length,
  status: 'M2M_HTTP_PROOF_OK',
  tenantOwnershipOverride: 'rejected',
  tenantHeaderOverride: 'ignored',
  tenantQueryOverride: 'rejected',
}));
