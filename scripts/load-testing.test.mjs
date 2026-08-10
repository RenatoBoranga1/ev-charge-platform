import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const runner = readFileSync(resolve(root, 'scripts/run-k6.mjs'), 'utf8');
const api = readFileSync(resolve(root, 'tests/load/api.js'), 'utf8');
const ocpp = readFileSync(resolve(root, 'tests/load/ocpp.js'), 'utf8');
const fixtures = readFileSync(
  resolve(root, 'packages/database/prisma/ocpp-load-fixtures.ts'),
  'utf8',
);

test('k6 uses an immutable non-root image and explicit profiles', () => {
  assert.match(runner, /grafana\/k6:1\.8\.0@sha256:[0-9a-f]{64}/);
  assert.match(runner, /const image =/);
  for (const profile of ['smoke', 'baseline', 'load', 'stress', 'soak']) {
    assert.match(api, new RegExp(`${profile}:`));
  }
  assert.match(api, /http_req_failed/);
  assert.match(api, /http_req_duration/);
});

test('load scenarios cover operational reads, webhook replay and OCPP protocol traffic', () => {
  for (const path of [
    '/health/live',
    '/health/ready',
    '/v1/stations/nearby',
    '/v1/users/me/dashboard',
    '/v1/users/me/charging-sessions',
    '/v1/users/me/wallet',
    '/v1/admin/dashboard',
    '/v1/admin/charging-sessions',
    '/metrics',
  ]) {
    assert.match(api, new RegExp(path.replaceAll('/', '\\/')));
  }
  for (const action of ['BootNotification', 'Heartbeat', 'StatusNotification', 'MeterValues']) {
    assert.match(ocpp, new RegExp(action));
  }
});

test('OCPP fixture provisioning is bounded, local-only and explicitly confirmed', () => {
  assert.match(fixtures, /--confirm-local/);
  assert.match(fixtures, /production.*staging|staging.*production/s);
  assert.match(fixtures, /value < 2 \|\| value > 50/);
  assert.match(fixtures, /localhost/);
  assert.doesNotMatch(fixtures, /deleteMany\(\{\s*\}\)/);
});
