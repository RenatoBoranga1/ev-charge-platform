import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
const security = readFileSync(resolve(root, '.github/workflows/security.yml'), 'utf8');

test('GitHub Actions and service images use immutable references', () => {
  for (const workflow of [ci, security]) {
    const actionReferences = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)].map((match) => match[1]);
    assert.ok(actionReferences.length > 0);
    for (const reference of actionReferences) {
      assert.match(reference, /@[0-9a-f]{40}$/);
    }
  }

  const serviceImages = [...ci.matchAll(/^\s*image:\s*(\S+)/gm)].map((match) => match[1]);
  assert.ok(serviceImages.length >= 2);
  for (const image of serviceImages) {
    assert.match(image, /@sha256:[0-9a-f]{64}$/);
  }
});

test('quality workflow preserves database and coverage gates', () => {
  assert.match(ci, /pnpm db:migrate/);
  assert.match(ci, /pnpm db:status/);
  assert.equal((ci.match(/pnpm db:seed/g) ?? []).length, 2);
  assert.match(ci, /pnpm test -- -- --coverage/);
  assert.match(ci, /pnpm test:operations/);
});

test('security workflow enforces scans and publishes per-artifact SBOMs', () => {
  assert.match(security, /gitleaks\/gitleaks-action/);
  assert.match(security, /pnpm security:audit/);
  assert.match(security, /pnpm security:licenses/);
  assert.match(security, /aquasecurity\/trivy-action/);
  assert.match(security, /anchore\/sbom-action/);
  for (const artifact of ['backend', 'outbox-worker', 'simulator', 'admin-web']) {
    assert.match(security, new RegExp(`artifact: ${artifact}`));
  }
  assert.match(security, /sbom-mobile-bundle/);
});
