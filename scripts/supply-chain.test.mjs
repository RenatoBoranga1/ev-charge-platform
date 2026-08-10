import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ci = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
const security = readFileSync(resolve(root, '.github/workflows/security.yml'), 'utf8');
const gitleaksIgnore = readFileSync(resolve(root, '.gitleaksignore'), 'utf8');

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
  assert.match(ci, /pnpm test -- --coverage/);
  assert.doesNotMatch(ci, /pnpm test -- -- --coverage/);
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
  const designTokensBuild = security.indexOf('pnpm --filter @solis/design-tokens build');
  const mobileBuild = security.indexOf('pnpm --filter @solis/mobile-driver build');
  assert.ok(designTokensBuild >= 0);
  assert.ok(mobileBuild > designTokensBuild);
});

test('secret scan exceptions are exact historical fingerprints', () => {
  const fingerprints = gitleaksIgnore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  assert.equal(fingerprints.length, 6);
  assert.equal(new Set(fingerprints).size, fingerprints.length);
  for (const fingerprint of fingerprints) {
    assert.match(
      fingerprint,
      /^947577b937c3e5fdb720772ab05a6c58dbbe9e89:(?:\.env\.example|apps\/backend\/(?:\.env\.example|test\/environment\.spec\.ts)):generic-api-key:\d+$/,
    );
  }
});
