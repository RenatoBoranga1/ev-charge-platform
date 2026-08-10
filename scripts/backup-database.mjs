import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  BACKUP_MANIFEST_VERSION,
  PostgresTools,
  backupConfiguration,
  databaseSnapshot,
  pruneExpiredBackups,
  sha256File,
  writeJsonAtomic,
} from './database-backup-core.mjs';

async function main() {
  const configuration = backupConfiguration();
  await fs.mkdir(configuration.backupDirectory, { recursive: true, mode: 0o700 });

  const createdAt = new Date();
  const timestamp = createdAt.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const backupFile = path.join(configuration.backupDirectory, `solis-${timestamp}.dump`);
  const manifestFile = path.join(configuration.backupDirectory, `solis-${timestamp}.manifest.json`);
  const partialBackup = `${backupFile}.partial`;
  const tools = new PostgresTools(configuration);

  try {
    const snapshot = await databaseSnapshot(tools, configuration.databaseName);
    if (snapshot.ledgerImbalances !== 0) {
      throw new Error('Source database contains unbalanced posted ledger transactions.');
    }
    await tools.dump(configuration.databaseName, partialBackup);
    await fs.rename(partialBackup, backupFile);
    const stat = await fs.stat(backupFile);
    const manifest = {
      manifestVersion: BACKUP_MANIFEST_VERSION,
      backupFile: path.basename(backupFile),
      createdAt: createdAt.toISOString(),
      sha256: await sha256File(backupFile),
      sizeBytes: stat.size,
      schemaVersion: snapshot.schemaVersion,
      counts: snapshot.counts,
      ledgerImbalances: snapshot.ledgerImbalances,
    };
    await writeJsonAtomic(manifestFile, manifest);
    const expiredBackupsRemoved = await pruneExpiredBackups(
      configuration.backupDirectory,
      configuration.retentionDays,
    );
    process.stdout.write(
      `${JSON.stringify({
        backupFile,
        expiredBackupsRemoved,
        manifestFile,
        schemaVersion: manifest.schemaVersion,
        sha256: manifest.sha256,
        sizeBytes: manifest.sizeBytes,
        status: 'created',
      })}\n`,
    );
  } catch (error) {
    await fs.rm(partialBackup, { force: true });
    throw error;
  }
}

main().catch((error) => {
  process.stderr.write(`Backup failed: ${error instanceof Error ? error.message : 'Unknown error.'}\n`);
  process.exitCode = 1;
});
