import {
  PostgresTools,
  backupConfiguration,
  backupFileFromManifest,
  latestManifest,
  manifestPathFor,
  verifyBackupFile,
} from './database-backup-core.mjs';

export async function resolveBackup(configuration, requested) {
  const manifestFile = requested
    ? manifestPathFor(requested)
    : await latestManifest(configuration.backupDirectory);
  const manifest = JSON.parse(await import('node:fs/promises').then((module) => module.readFile(manifestFile, 'utf8')));
  return { backupFile: backupFileFromManifest(manifestFile, manifest), manifestFile };
}

async function main() {
  const configuration = backupConfiguration();
  const tools = new PostgresTools(configuration);
  const { backupFile, manifestFile } = await resolveBackup(configuration, process.argv[2]);
  const manifest = await verifyBackupFile(backupFile, manifestFile, tools);
  process.stdout.write(
    `${JSON.stringify({
      backupFile,
      manifestFile,
      schemaVersion: manifest.schemaVersion,
      sha256: manifest.sha256,
      sizeBytes: manifest.sizeBytes,
      status: 'verified',
    })}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`Backup verification failed: ${error instanceof Error ? error.message : 'Unknown error.'}\n`);
  process.exitCode = 1;
});
