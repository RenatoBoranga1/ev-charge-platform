import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');

test('database init retries migrations with bounded, non-secret diagnostics', () => {
  const compose = readFileSync(resolve(root, 'docker-compose.yml'), 'utf8');
  const packageJson = JSON.parse(
    readFileSync(resolve(root, 'packages/database/package.json'), 'utf8'),
  );
  const retry = readFileSync(
    resolve(root, 'packages/database/prisma/migrate-with-retry.mjs'),
    'utf8',
  );

  assert.equal(packageJson.scripts['migrate:deploy:retry'], 'node prisma/migrate-with-retry.mjs');
  assert.match(compose, /migrate:deploy:retry/);
  assert.match(retry, /Math\.min\(maximum, Math\.max\(minimum, parsed\)\)/);
  assert.match(retry, /MIGRATION_MAX_ATTEMPTS/);
  assert.match(retry, /database\.migration\.retry/);
  assert.doesNotMatch(retry, /DATABASE_URL|password|secret/i);
});
