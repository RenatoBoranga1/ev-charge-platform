import { spawnSync } from 'node:child_process';

const allowedActions = new Set([
  'kill-ocpp-owner',
  'restart-worker',
  'stop-backend',
  'stop-postgres',
  'stop-redis',
]);
const baseUrl = process.env.E2E_API_URL ?? 'http://localhost:8000';

function assertLocal(action) {
  if (!allowedActions.has(action)) throw new Error(`Unknown local chaos action ${action}.`);
  if (!process.argv.includes('--confirm-local')) {
    throw new Error('Refusing local chaos without the explicit --confirm-local flag.');
  }
  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') {
    throw new Error('Local chaos scripts are forbidden in deployed environments.');
  }
  const hostname = new URL(baseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error(`Local chaos requires a loopback API URL, received ${hostname}.`);
  }
}

function compose(...arguments_) {
  const result = spawnSync('docker', ['compose', ...arguments_], {
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`docker compose ${arguments_.join(' ')} failed with ${result.status}.`);
  }
}

async function readiness() {
  try {
    return (await fetch(`${baseUrl}/health/ready`, { signal: AbortSignal.timeout(3_000) })).status;
  } catch {
    return 0;
  }
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await readiness();
    if (predicate(status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

const definitions = {
  'stop-redis': {
    impact: 'Redis coordination, realtime, locks and distributed rate limiting become unavailable.',
    service: 'redis',
    verifyFailure: true,
  },
  'stop-backend': {
    impact: 'The API, OCPP owner and local realtime endpoint become unavailable.',
    service: 'backend',
    verifyFailure: true,
  },  'stop-postgres': {
    impact: 'Authoritative reads and writes stop; liveness remains independent while readiness fails.',
    service: 'postgres',
    verifyFailure: true,
  },
  'restart-worker': {
    impact: 'Outbox publishing pauses; committed events remain in PostgreSQL for lease recovery.',
    restart: true,
    service: 'outbox-worker',
    verifyFailure: false,
  },
  'kill-ocpp-owner': {
    impact: 'OCPP sockets disconnect; active sessions must remain recoverable and never complete falsely.',
    service: 'backend',
    verifyFailure: true,
  },
};

export async function runLocalChaos(action) {
  assertLocal(action);
  const definition = definitions[action];
  console.info(JSON.stringify({ action, expectedImpact: definition.impact, phase: 'starting' }));
  let restorationRequired = false;
  try {
    if (definition.restart) {
      compose('restart', definition.service);
    } else {
      compose('stop', definition.service);
      restorationRequired = true;
      if (definition.verifyFailure) {
        await waitFor((status) => status !== 200, 20_000, `${action} degradation`);
      }
    }
  } finally {
    if (restorationRequired) compose('start', definition.service);
    compose('up', '-d', definition.service);
  }
  await waitFor((status) => status === 200, 90_000, `${action} recovery`);
  console.info(
    JSON.stringify({
      action,
      expectedImpact: definition.impact,
      phase: 'recovered',
      readiness: 200,
    }),
  );
}
