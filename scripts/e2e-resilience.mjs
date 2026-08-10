import { spawnSync } from 'node:child_process';

if (process.env.ALLOW_LOCAL_CHAOS !== 'true') {
  throw new Error('Set ALLOW_LOCAL_CHAOS=true to run the isolated local resilience flow.');
}
const baseUrl = process.env.E2E_API_URL ?? 'http://localhost:8000';
if (!['localhost', '127.0.0.1', '::1'].includes(new URL(baseUrl).hostname)) {
  throw new Error('Resilience E2E is restricted to a loopback API.');
}

for (const script of ['stop-redis.mjs', 'stop-postgres.mjs', 'restart-worker.mjs', 'kill-ocpp-owner.mjs']) {
  const result = spawnSync(
    process.execPath,
    [`scripts/chaos/${script}`, '--confirm-local'],
    { encoding: 'utf8', stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} failed with ${result.status}.`);
}

const [ready, version] = await Promise.all([
  fetch(`${baseUrl}/health/ready`, { signal: AbortSignal.timeout(5_000) }),
  fetch(`${baseUrl}/version`, { signal: AbortSignal.timeout(5_000) }),
]);
if (ready.status !== 200 || version.status !== 200) {
  throw new Error(`Final recovery failed: readiness=${ready.status}, version=${version.status}.`);
}
console.info(
  JSON.stringify({
    checks: 4,
    finalReadiness: ready.status,
    finalVersion: await version.json(),
    status: 'ok',
  }),
);
