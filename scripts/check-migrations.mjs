import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateMigrationFiles } from './migration-policy.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.MIGRATION_BASE_REF ?? 'origin/main';
const head = process.env.MIGRATION_HEAD_REF ?? 'HEAD';
const safeRoot = root.replaceAll('\\', '/');
const diff = spawnSync(
  'git',
  [
    '-c',
    `safe.directory=${safeRoot}`,
    'diff',
    '--name-only',
    `${base}...${head}`,
    '--',
    'packages/database/prisma/migrations/*/migration.sql',
  ],
  { cwd: root, encoding: 'utf8' },
);

if (diff.error) throw diff.error;
if (diff.status !== 0) {
  process.stderr.write(diff.stderr);
  throw new Error(`Unable to compare migrations between ${base} and ${head}`);
}

const migrationPaths = diff.stdout
  .split(/\r?\n/)
  .map((path) => path.trim())
  .filter(Boolean);
const files = migrationPaths.map((path) => ({
  path,
  sql: readFileSync(resolve(root, path), 'utf8'),
}));
const blocked = evaluateMigrationFiles(files);

console.log(
  `Migration compatibility gate: ${migrationPaths.length} changed migration(s), ${blocked.length} destructive operation(s).`,
);
for (const finding of blocked) {
  console.error(`Blocked migration: ${finding.path} contains ${finding.operation}.`);
}

if (blocked.length > 0) {
  console.error(
    'Use an expand/backfill/contract sequence instead of an in-place destructive migration.',
  );
  process.exitCode = 1;
}
