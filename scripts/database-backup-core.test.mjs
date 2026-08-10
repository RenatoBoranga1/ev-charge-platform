import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BACKUP_MANIFEST_VERSION,
  CRITICAL_TABLES,
  backupConfiguration,
  backupFileFromManifest,
  createRestoreDatabaseName,
  databaseNameFromUrl,
  databaseUrlFor,
  pruneExpiredBackups,
  redactDatabaseUrl,
  validateManifest,
} from './database-backup-core.mjs';

function manifest(overrides = {}) {
  return {
    manifestVersion: BACKUP_MANIFEST_VERSION,
    backupFile: 'solis-20260807000000.dump',
    createdAt: '2026-08-01T00:00:00.000Z',
    counts: Object.fromEntries(CRITICAL_TABLES.map((table) => [table, 0])),
    schemaVersion: '202608050004_ocpp_connection_fencing',
    sha256: 'a'.repeat(64),
    sizeBytes: 42,
    ...overrides,
  };
}

test('database URL helpers preserve connection options without exposing passwords', () => {
  const source = 'postgresql://solis:top-secret@localhost:15432/solis?schema=public';
  assert.equal(databaseNameFromUrl(source), 'solis');
  assert.equal(
    databaseUrlFor(source, 'solis_restore_20260807'),
    'postgresql://solis:top-secret@localhost:15432/solis_restore_20260807?schema=public',
  );
  assert.equal(redactDatabaseUrl(source).includes('top-secret'), false);
});

test('backup configuration is explicit and validates its tool mode', () => {
  assert.throws(() => backupConfiguration({}), /DATABASE_URL is required/);
  assert.throws(
    () => backupConfiguration({ DATABASE_URL: 'postgresql://u:p@localhost/solis', BACKUP_DATABASE_TOOL: 'magic' }),
    /local or docker-compose/,
  );
  const configuration = backupConfiguration({
    DATABASE_URL: 'postgresql://solis:secret@localhost/solis',
    BACKUP_DATABASE_TOOL: 'docker-compose',
    BACKUP_RETENTION_DAYS: '30',
  });
  assert.equal(configuration.databaseName, 'solis');
  assert.equal(configuration.retentionDays, 30);
});

test('manifest validation rejects incomplete metadata and traversal', () => {
  assert.equal(validateManifest(manifest()).manifestVersion, 1);
  assert.throws(() => validateManifest(manifest({ sha256: 'bad' })), /checksum/);
  assert.throws(
    () =>
      backupFileFromManifest(
        path.join('backups', 'safe.manifest.json'),
        manifest({ backupFile: path.join('..', 'escape.dump') }),
      ),
    /outside/,
  );
});

test('restore database names are bounded and deterministic with injected entropy', () => {
  assert.equal(
    createRestoreDatabaseName(new Date('2026-08-07T12:34:56.000Z'), 'abcdef'),
    'solis_restore_20260807123456_abcdef',
  );
});

test('retention removes only expired Solis backup pairs', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'solis-backup-test-'));
  try {
    const oldManifest = manifest({
      backupFile: 'solis-20260801000000.dump',
      createdAt: '2026-08-01T00:00:00.000Z',
    });
    const freshManifest = manifest({
      backupFile: 'solis-20260807000000.dump',
      createdAt: '2026-08-07T00:00:00.000Z',
    });
    await writeFile(path.join(directory, oldManifest.backupFile), 'old');
    await writeFile(path.join(directory, 'solis-20260801000000.manifest.json'), JSON.stringify(oldManifest));
    await writeFile(path.join(directory, freshManifest.backupFile), 'fresh');
    await writeFile(path.join(directory, 'solis-20260807000000.manifest.json'), JSON.stringify(freshManifest));
    await writeFile(path.join(directory, 'unrelated.dump'), 'keep');

    const removed = await pruneExpiredBackups(directory, 3, Date.parse('2026-08-08T00:00:00.000Z'));
    assert.equal(removed, 1);
    await assert.rejects(() => import('node:fs/promises').then((module) => module.stat(path.join(directory, oldManifest.backupFile))));
    await import('node:fs/promises').then((module) => module.stat(path.join(directory, freshManifest.backupFile)));
    await import('node:fs/promises').then((module) => module.stat(path.join(directory, 'unrelated.dump')));
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
