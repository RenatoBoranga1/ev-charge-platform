import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const baseUrl = __ENV.K6_BASE_URL ?? 'http://127.0.0.1:8000';
const profile = __ENV.K6_PROFILE ?? 'smoke';

const profiles = {
  smoke: { vus: 1, duration: '5s', p95: 1000 },
  baseline: { vus: 5, duration: '1m', p95: 750 },
  load: {
    stages: [
      { duration: '30s', target: 20 },
      { duration: '2m', target: 20 },
      { duration: '30s', target: 0 },
    ],
    p95: 1000,
  },
  stress: {
    stages: [
      { duration: '1m', target: 25 },
      { duration: '2m', target: 50 },
      { duration: '1m', target: 0 },
    ],
    p95: 1500,
  },
  soak: { vus: 10, duration: '15m', p95: 1000 },
};
const selected = profiles[profile];
if (!selected) fail(`Unknown K6_PROFILE ${profile}`);
const { p95, ...execution } = selected;

export const options = {
  ...execution,
  discardResponseBodies: false,
  thresholds: {
    checks: ['rate>0.99'],
    http_req_duration: [`p(95)<${p95}`],
    http_req_failed: ['rate<0.01'],
  },
};

function postJson(path, body, name) {
  return http.post(`${baseUrl}${path}`, JSON.stringify(body), {
    headers: { 'content-type': 'application/json' },
    tags: { name },
  });
}

export function setup() {
  const driver = postJson(
    '/v1/auth/login',
    {
      email: __ENV.K6_DRIVER_EMAIL ?? 'marina.souza@example.com',
      password: __ENV.DEMO_USER_PASSWORD ?? 'solis-demo',
    },
    'driver_login_setup',
  );
  const admin = postJson(
    '/v1/admin/auth/login',
    {
      email: __ENV.K6_ADMIN_EMAIL ?? 'admin@solis.local',
      password: __ENV.DEMO_ADMIN_PASSWORD ?? 'solis-admin-demo',
    },
    'admin_login_setup',
  );
  if (!check(driver, { 'driver setup login is 201': (response) => response.status === 201 })) {
    fail(`Driver setup failed with ${driver.status}`);
  }
  if (!check(admin, { 'admin setup login is 201': (response) => response.status === 201 })) {
    fail(`Admin setup failed with ${admin.status}`);
  }
  return {
    adminToken: admin.json('accessToken'),
    driverToken: driver.json('tokens.accessToken'),
  };
}

function get(path, token, name, extraHeaders = {}) {
  return {
    method: 'GET',
    url: `${baseUrl}${path}`,
    params: {
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      tags: { name },
    },
  };
}

export default function (tokens) {
  const responses = http.batch([
    get('/health/live', undefined, 'health_live'),
    get('/health/ready', undefined, 'health_ready'),
    get(
      '/v1/stations/nearby?latitude=-23.55052&longitude=-46.633308&distanceKm=25',
      tokens.driverToken,
      'stations_nearby',
    ),
    get('/v1/users/me/dashboard', tokens.driverToken, 'driver_dashboard'),
    get('/v1/users/me/charging-sessions?limit=20', tokens.driverToken, 'driver_history'),
    get('/v1/charging-sessions/active', tokens.driverToken, 'active_session'),
    get('/v1/users/me/wallet', tokens.driverToken, 'wallet'),
    get('/v1/admin/dashboard', tokens.adminToken, 'admin_dashboard'),
    get('/v1/admin/charging-sessions?limit=20', tokens.adminToken, 'admin_sessions'),
    get('/metrics', undefined, 'metrics', {
      authorization: `Bearer ${__ENV.METRICS_AUTH_SECRET ?? 'development-metrics-auth-secret-change-me'}`,
    }),
  ]);

  check(responses, {
    'all read scenarios return 200': (items) => items.every((response) => response.status === 200),
    'metrics use Prometheus format': (items) =>
      (items.at(-1).headers['Content-Type'] ?? '').includes('text/plain'),
  });
  sleep(0.2);
}
