import crypto from 'k6/crypto';
import http from 'k6/http';
import { check, fail } from 'k6';

const baseUrl = __ENV.K6_BASE_URL ?? 'http://127.0.0.1:8000';
const webhookSecret =
  __ENV.PAYMENT_WEBHOOK_SECRET ?? 'local-compose-payment-webhook-secret-change-me';

export const options = {
  iterations: 1,
  vus: 1,
  thresholds: {
    checks: ['rate==1'],
    http_req_duration: ['p(95)<1500'],
    http_req_failed: ['rate==0'],
  },
};

function json(response) {
  try {
    return response.json();
  } catch {
    return undefined;
  }
}

export default function () {
  const login = http.post(
    `${baseUrl}/v1/auth/login`,
    JSON.stringify({
      email: __ENV.K6_DRIVER_EMAIL ?? 'marina.souza@example.com',
      password: __ENV.DEMO_USER_PASSWORD ?? 'solis-demo',
    }),
    { headers: { 'content-type': 'application/json' }, tags: { name: 'webhook_login' } },
  );
  if (login.status !== 201) fail(`Webhook setup login failed with ${login.status}`);
  const loginBody = json(login);
  const token = loginBody.tokens.accessToken;
  const runId = `${Date.now()}-${__VU}-${__ITER}`;
  const idempotencyKey = `k6-webhook-${runId}`;
  const topUpBody = JSON.stringify({
    amountMinor: '5000',
    currency: 'BRL',
    idempotencyKey,
    method: 'PIX',
    scenario: 'pending',
  });
  const topUpParameters = {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    tags: { name: 'topup_concurrent_replay' },
  };
  const topUps = http.batch([
    ['POST', `${baseUrl}/v1/users/me/wallet/top-ups`, topUpBody, topUpParameters],
    ['POST', `${baseUrl}/v1/users/me/wallet/top-ups`, topUpBody, topUpParameters],
  ]);
  const intents = topUps.map(json);
  if (
    !check(topUps, {
      'concurrent top-ups are successful': (responses) =>
        responses.every((response) => response.status === 201),
      'concurrent top-ups resolve to one intent': () => intents[0]?.id === intents[1]?.id,
    })
  ) {
    fail('Concurrent idempotency prerequisite failed.');
  }

  const providerKey = `topup:${loginBody.user.id}:${idempotencyKey}`;
  const providerReference = `mock_pix_${crypto
    .sha256(JSON.stringify(providerKey), 'hex')
    .slice(0, 24)}`;
  const rawBody = JSON.stringify({
    amountMinor: '5000',
    currency: 'BRL',
    eventType: 'PIX_CONFIRMED',
    providerEventId: `k6-provider-${runId}`,
    providerReference,
    status: 'APPROVED',
  });
  const timestamp = Date.now().toString();
  const signature = crypto.hmac('sha256', webhookSecret, `${timestamp}.${rawBody}`, 'hex');
  const webhookParameters = {
    headers: {
      'content-type': 'application/json',
      'x-payment-signature': signature,
      'x-payment-timestamp': timestamp,
    },
    tags: { name: 'payment_webhook_duplicate' },
  };
  const first = http.post(
    `${baseUrl}/v1/webhooks/payments/solis-mock`,
    rawBody,
    webhookParameters,
  );
  const duplicate = http.post(
    `${baseUrl}/v1/webhooks/payments/solis-mock`,
    rawBody,
    webhookParameters,
  );
  check([first, duplicate], {
    'webhook and replay return success': (responses) =>
      responses.every((response) => response.status === 202),
    'first delivery is processed once': () => json(first)?.duplicate === false,
    'duplicate delivery is acknowledged without processing': () => json(duplicate)?.duplicate === true,
  });
}
