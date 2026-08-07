import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  PostgresTools,
  backupConfiguration,
  backupFileFromManifest,
  createRestoreDatabaseName,
  databaseSnapshot,
  databaseUrlFor,
  latestManifest,
  manifestPathFor,
  runMigrations,
  verifyBackupFile,
  writeJsonAtomic,
} from './database-backup-core.mjs';

async function resolveBackup(configuration, requested) {
  const manifestFile = requested
    ? manifestPathFor(requested)
    : await latestManifest(configuration.backupDirectory);
  const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
  return { backupFile: backupFileFromManifest(manifestFile, manifest), manifestFile };
}

async function main() {
  const configuration = backupConfiguration();
  const tools = new PostgresTools(configuration);
  const { backupFile, manifestFile } = await resolveBackup(configuration, process.argv[2]);
  const manifest = await verifyBackupFile(backupFile, manifestFile, tools);
  const restoreDatabase = createRestoreDatabaseName();
  const restoreStartedAt = new Date();
  let databaseCreated = false;

  try {
    await tools.createDatabase(restoreDatabase);
    databaseCreated = true;
    await tools.restore(restoreDatabase, backupFile);
    await runMigrations(databaseUrlFor(configuration.databaseUrl, restoreDatabase));
    const restored = await databaseSnapshot(tools, restoreDatabase);

    if (restored.schemaVersion !== manifest.schemaVersion) {
      throw new Error(`Schema version mismatch: expected ${manifest.schemaVersion}, restored ${restored.schemaVersion}.`);
    }
    for (const [table, expected] of Object.entries(manifest.counts)) {
      if (BigInt(restored.counts[table]) !== BigInt(expected)) {
        throw new Error(`Row count mismatch for ${table}: expected ${expected}, restored ${restored.counts[table]}.`);
      }
    }
    if (restored.ledgerImbalances !== 0) {
      throw new Error(`Restored database contains ${restored.ledgerImbalances} unbalanced ledger transactions.`);
    }

    const result = {
      backupFile: path.basename(backupFile),
      completedAt: new Date().toISOString(),
      counts: restored.counts,
      durationMs: Date.now() - restoreStartedAt.getTime(),
      ledgerImbalances: restored.ledgerImbalances,
      restoreDatabase,
      schemaVersion: restored.schemaVersion,
      status: 'passed',
    };
    await writeJsonAtomic(path.join(configuration.backupDirectory, 'latest-restore-test.json'), result);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    if (databaseCreated && process.env.RESTORE_KEEP_DATABASE !== 'true') {
      await tools.dropDatabase(restoreDatabase);
    }
  }
}

main().catch((error) => {
  process.stderr.write(`Restore test failed: ${error instanceof Error ? error.message : 'Unknown error.'}\n`);
  process.exitCode = 1;
});
