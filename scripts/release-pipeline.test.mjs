import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8');

test('release workflow uses immutable actions and service images', () => {
  const actions = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)].map((match) => match[1]);
  assert.ok(actions.length > 0);
  for (const action of actions) assert.match(action, /@[0-9a-f]{40}$/);

  const images = [...workflow.matchAll(/^\s*image:\s*(\S+)/gm)]
    .map((match) => match[1])
    .filter((image) => !image.startsWith('${{'));
  assert.ok(images.length >= 2);
  for (const image of images) assert.match(image, /@sha256:[0-9a-f]{64}$/);
  assert.doesNotMatch(workflow, /:latest\b/);
});

test('release workflow separates candidate publication from manual promotion', () => {
  assert.match(workflow, /if: github\.event_name == 'push'/);
  assert.match(workflow, /if: github\.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /environment:\s+name: \$\{\{ inputs\.target \}\}/);
  assert.match(workflow, /confirm_production/);
  assert.match(workflow, /git merge-base --is-ancestor/);
  assert.match(workflow, /pnpm migration:check/);
  assert.match(workflow, /pnpm db:status/);
});

test('release workflow publishes commit-addressed artifacts and evidence', () => {
  assert.match(workflow, /ev-charge-platform-backend:\$GITHUB_SHA/);
  assert.match(workflow, /ev-charge-platform-outbox-worker:\$GITHUB_SHA/);
  assert.match(workflow, /ev-charge-platform-simulator:\$GITHUB_SHA/);
  assert.match(workflow, /ev-charge-platform-admin-web:\$GITHUB_SHA/);
  const evidenceDirectory = workflow.indexOf('name: Prepare release evidence directory');
  const firstSbom = workflow.indexOf('name: Generate backend SBOM');
  assert.ok(evidenceDirectory >= 0 && evidenceDirectory < firstSbom);
  assert.match(workflow, /mkdir -p release-artifacts/);
  assert.match(workflow, /pnpm release:manifest/);
  assert.match(workflow, /sbom-backend\.cyclonedx\.json/);
  assert.match(workflow, /promotion-evidence/);
});
