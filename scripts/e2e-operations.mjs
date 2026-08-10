import assert from 'node:assert/strict';

const baseUrl = process.env.E2E_API_URL ?? 'http://localhost:8000';
const email = process.env.E2E_ADMIN_EMAIL ?? 'admin@solis.local';
const password = process.env.E2E_ADMIN_PASSWORD ?? 'solis-admin-demo';

async function json(path, init = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null);
  assert.ok(
    response.ok,
    `${init.method ?? 'GET'} ${path}: ${response.status} ${JSON.stringify(body)}`,
  );
  return body;
}

const login = await json('/v1/admin/auth/login', {
  body: JSON.stringify({ email, password }),
  headers: { 'content-type': 'application/json' },
  method: 'POST',
});
const token = login.accessToken;
const authorized = (init = {}) => ({
  ...init,
  headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
});

const [overview, instances, workers, outbox, dlq, backups, restoreTests] = await Promise.all([
  json('/v1/admin/operations', authorized()),
  json('/v1/admin/operations/instances', authorized()),
  json('/v1/admin/operations/workers', authorized()),
  json('/v1/admin/operations/outbox?limit=5', authorized()),
  json('/v1/admin/operations/outbox/dlq?limit=5', authorized()),
  json('/v1/admin/operations/backups', authorized()),
  json('/v1/admin/operations/restore-tests', authorized()),
]);

assert.equal(overview.runtime.phase, 'ready');
assert.ok(Array.isArray(instances.data));
assert.ok(instances.data.some((instance) => instance.service === 'solis-backend'));
assert.ok(Array.isArray(workers.data));
assert.ok(Array.isArray(outbox.data));
assert.ok(Array.isArray(dlq.data));
assert.ok(Array.isArray(backups.data));
assert.ok(Array.isArray(restoreTests.data));
const safeRuntimePayload = JSON.stringify({ overview, instances, workers });
assert.doesNotMatch(safeRuntimePayload, /password|authorization|cookie|private[_-]?key/i);

const created = await json(
  '/v1/admin/operations/report-jobs',
  authorized({
    body: JSON.stringify({
      filters: { status: 'COMPLETED' },
      format: 'CSV',
      reportType: 'CHARGING_SESSIONS',
    }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  }),
);
assert.equal(created.status, 'QUEUED');
assert.equal(created.fileReference, undefined);

let report = created;
for (let attempt = 0; attempt < 40; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  report = await json(`/v1/admin/operations/report-jobs/${created.id}`, authorized());
  if (['COMPLETED', 'FAILED'].includes(report.status)) break;
}
assert.equal(report.status, 'COMPLETED', JSON.stringify(report));
assert.equal(report.progress, 100);
assert.equal(report.fileReference, undefined);

const download = await fetch(
  `${baseUrl}/v1/admin/operations/report-jobs/${created.id}/download`,
  authorized({ signal: AbortSignal.timeout(15_000) }),
);
assert.ok(download.ok, `report download returned ${download.status}`);
assert.match(download.headers.get('content-type') ?? '', /text\/csv/);
assert.match(await download.text(), /energia_kwh/);

const jobs = await json('/v1/admin/operations/report-jobs?limit=5', authorized());
assert.ok(jobs.data.some((job) => job.id === created.id));

console.info(
  JSON.stringify({
    checks: 16,
    instances: instances.data.length,
    reportId: created.id,
    reportRows: report.rowCount,
    status: 'ok',
    tenantId: login.membership.tenantId,
  }),
);
