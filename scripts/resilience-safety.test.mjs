import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const chaos = readFileSync(resolve(root, 'scripts/chaos/local-chaos.mjs'), 'utf8');
const resilience = readFileSync(resolve(root, 'scripts/e2e-resilience.mjs'), 'utf8');

test('local chaos is allowlisted, explicitly confirmed and always restores services', () => {
  for (const action of ['stop-redis', 'stop-postgres', 'stop-backend', 'restart-worker', 'kill-ocpp-owner']) {
    assert.match(chaos, new RegExp(`'${action}'`));
  }
  assert.match(chaos, /--confirm-local/);
  assert.match(chaos, /production.*staging|staging.*production/s);
  assert.match(chaos, /finally \{/);
  assert.match(chaos, /compose\('start'/);
  assert.match(chaos, /compose\('up', '-d'/);
  assert.doesNotMatch(chaos, /down.*--volumes/);
});

test('resilience E2E requires an explicit local-only switch', () => {
  assert.match(resilience, /ALLOW_LOCAL_CHAOS !== 'true'/);
  assert.match(resilience, /loopback API/);
  assert.match(resilience, /finalReadiness/);
});
