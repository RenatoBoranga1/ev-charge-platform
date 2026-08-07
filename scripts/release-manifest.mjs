import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = resolve(root, process.env.RELEASE_ARTIFACT_DIR ?? '.local/release');
const commit = process.env.RELEASE_COMMIT;
const version = process.env.RELEASE_VERSION;
const environment = process.env.RELEASE_ENVIRONMENT ?? 'candidate';
const validEnvironments = new Set(['candidate', 'staging', 'production']);

if (!commit || !/^[0-9a-f]{40}$/.test(commit)) {
  throw new Error('RELEASE_COMMIT must be a full lowercase Git commit SHA');
}
if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error('RELEASE_VERSION must be a semantic version');
}
if (!validEnvironments.has(environment)) {
  throw new Error(`Unsupported RELEASE_ENVIRONMENT: ${environment}`);
}

const images = JSON.parse(process.env.RELEASE_IMAGES_JSON ?? '{}');
for (const [artifact, reference] of Object.entries(images)) {
  if (!/^[a-z0-9./_-]+@sha256:[0-9a-f]{64}$/.test(String(reference))) {
    throw new Error(`Image ${artifact} is not pinned by registry digest`);
  }
}
if (Object.keys(images).length === 0) {
  throw new Error('RELEASE_IMAGES_JSON must contain at least one digest-pinned artifact');
}

const migrationsDirectory = resolve(root, 'packages/database/prisma/migrations');
const schemaVersion = readdirSync(migrationsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .at(-1);

const manifest = {
  schemaVersion: 1,
  product: 'Solis Plataformas',
  environment,
  version,
  commit,
  buildTimestamp: process.env.RELEASE_BUILD_TIMESTAMP ?? new Date().toISOString(),
  databaseSchemaVersion: schemaVersion,
  images,
  source: 'https://github.com/RenatoBoranga1/ev-charge-platform',
  promotion: {
    deployPerformed: false,
    note: 'This manifest identifies a validated artifact set; deployment is performed by an environment-specific authorized process.',
  },
};

mkdirSync(outputDirectory, { recursive: true });
const output = resolve(outputDirectory, `solis-${environment}-${commit.slice(0, 12)}.json`);
writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Release manifest written to ${output}`);
