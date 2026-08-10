import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');

test('release manifest records immutable artifacts and no implicit deployment', () => {
  const outputDirectory = mkdtempSync(join(tmpdir(), 'solis-release-'));
  const commit = 'a'.repeat(40);
  const result = spawnSync(process.execPath, ['scripts/release-manifest.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      RELEASE_ARTIFACT_DIR: outputDirectory,
      RELEASE_COMMIT: commit,
      RELEASE_ENVIRONMENT: 'staging',
      RELEASE_IMAGES_JSON: JSON.stringify({
        backend: `ghcr.io/solis/backend@sha256:${'b'.repeat(64)}`,
      }),
      RELEASE_VERSION: '0.1.0-aaaaaaaaaaaa',
    },
  });

  assert.equal(result.status, 0, result.stderr);
  const manifest = JSON.parse(
    readFileSync(join(outputDirectory, 'solis-staging-aaaaaaaaaaaa.json'), 'utf8'),
  );
  assert.equal(manifest.commit, commit);
  assert.equal(manifest.promotion.deployPerformed, false);
  assert.match(manifest.images.backend, /@sha256:/);
  assert.match(manifest.databaseSchemaVersion, /^\d{12,}_/);
});

test('release manifest rejects mutable image tags', () => {
  const result = spawnSync(process.execPath, ['scripts/release-manifest.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      RELEASE_COMMIT: 'a'.repeat(40),
      RELEASE_IMAGES_JSON: JSON.stringify({ backend: 'solis-backend:latest' }),
      RELEASE_VERSION: '0.1.0',
    },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /not pinned by registry digest/);
});
