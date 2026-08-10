import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const BACKUP_MANIFEST_VERSION = 1;
export const CRITICAL_TABLES = Object.freeze([
  'users',
  'stations',
  'charging_sessions',
  'ledger_transactions',
  'ledger_entries',
  'payment_intents',
  'outbox_events',
  'audit_logs',
  'operator_memberships',
  'remote_commands',
]);

const SAFE_DATABASE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

export function parsePositiveInteger(value, fallback, name) {
  const parsed = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

export function validateDatabaseName(value) {
  if (!SAFE_DATABASE_NAME.test(value)) {
    throw new Error('Database name must contain only lowercase letters, digits and underscores.');
  }
  return value;
}

export function databaseNameFromUrl(databaseUrl) {
  const parsed = new URL(databaseUrl);
  return validateDatabaseName(decodeURIComponent(parsed.pathname.replace(/^\//, '')));
}

export function databaseUrlFor(databaseUrl, databaseName) {
  const parsed = new URL(databaseUrl);
  parsed.pathname = `/${validateDatabaseName(databaseName)}`;
  return parsed.toString();
}

export function redactDatabaseUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.password) parsed.password = '[REDACTED]';
    return parsed.toString();
  } catch {
    return '[REDACTED_DATABASE_URL]';
  }
}

function sanitizeError(value, databaseUrl) {
  return value
    .replaceAll(databaseUrl, redactDatabaseUrl(databaseUrl))
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[REDACTED_DATABASE_URL]')
    .trim();
}

export function backupConfiguration(env = process.env, cwd = process.cwd()) {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required.');
  const toolMode = env.BACKUP_DATABASE_TOOL ?? 'local';
  if (!['local', 'docker-compose'].includes(toolMode)) {
    throw new Error('BACKUP_DATABASE_TOOL must be local or docker-compose.');
  }
  return {
    backupDirectory: path.resolve(cwd, env.BACKUP_DIRECTORY ?? '.local/backups'),
    composeService: env.BACKUP_COMPOSE_SERVICE ?? 'postgres',
    databaseName: databaseNameFromUrl(databaseUrl),
    databaseUrl,
    databaseUser: env.BACKUP_DATABASE_USER ?? new URL(databaseUrl).username,
    retentionDays: parsePositiveInteger(env.BACKUP_RETENTION_DAYS, 14, 'BACKUP_RETENTION_DAYS'),
    toolMode,
  };
}

export class PostgresTools {
  constructor(configuration, options = {}) {
    this.configuration = configuration;
    this.cwd = options.cwd ?? process.cwd();
    this.spawn = options.spawn ?? spawn;
  }

  async query(databaseName, sql) {
    const result = await this.run(
      'psql',
      this.connectionArgs(databaseName, ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql]),
      { capture: true },
    );
    return result.trim();
  }

  async dump(databaseName, outputFile) {
    await this.run(
      'pg_dump',
      this.connectionArgs(databaseName, ['--format=custom', '--no-owner', '--no-acl']),
      { outputFile },
    );
  }

  async list(inputFile) {
    return this.run('pg_restore', ['--list'], { capture: true, inputFile });
  }

  async createDatabase(databaseName) {
    validateDatabaseName(databaseName);
    const args = this.configuration.toolMode === 'docker-compose'
      ? ['-U', this.configuration.databaseUser, '--maintenance-db=postgres', databaseName]
      : [`--maintenance-db=${this.configuration.databaseUrl}`, databaseName];
    await this.run('createdb', args);
  }

  async dropDatabase(databaseName) {
    validateDatabaseName(databaseName);
    const args = this.configuration.toolMode === 'docker-compose'
      ? ['-U', this.configuration.databaseUser, '--maintenance-db=postgres', '--if-exists', '--force', databaseName]
      : [`--maintenance-db=${this.configuration.databaseUrl}`, '--if-exists', '--force', databaseName];
    await this.run('dropdb', args);
  }

  async restore(databaseName, inputFile) {
    await this.run(
      'pg_restore',
      this.connectionArgs(databaseName, ['--no-owner', '--no-acl', '--exit-on-error']),
      { inputFile },
    );
  }

  connectionArgs(databaseName, trailing) {
    validateDatabaseName(databaseName);
    if (this.configuration.toolMode === 'docker-compose') {
      return ['-U', this.configuration.databaseUser, '-d', databaseName, ...trailing];
    }
    return [`--dbname=${databaseUrlFor(this.configuration.databaseUrl, databaseName)}`, ...trailing];
  }

  run(tool, args, options = {}) {
    const docker = this.configuration.toolMode === 'docker-compose';
    const command = docker ? 'docker' : tool;
    const commandArgs = docker
      ? ['compose', 'exec', '-T', this.configuration.composeService, tool, ...args]
      : args;

    return new Promise((resolve, reject) => {
      const child = this.spawn(command, commandArgs, {
        cwd: this.cwd,
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const stdout = [];
      const stderr = [];
      let output;

      child.stdout.on('data', (chunk) => {
        if (options.outputFile) {
          if (!output) output = createWriteStream(options.outputFile, { flags: 'wx', mode: 0o600 });
          output.write(chunk);
        } else if (options.capture) {
          stdout.push(chunk);
        }
      });
      child.stderr.on('data', (chunk) => stderr.push(chunk));
      child.on('error', (error) => reject(new Error(`${tool} could not start: ${error.message}`)));

      if (options.inputFile) {
        const input = createReadStream(options.inputFile);
        input.on('error', reject);
        input.pipe(child.stdin);
      } else {
        child.stdin.end();
      }

      child.on('close', (code) => {
        const finish = () => {
          if (code === 0) {
            resolve(Buffer.concat(stdout).toString('utf8'));
            return;
          }
          const detail = sanitizeError(
            Buffer.concat(stderr).toString('utf8'),
            this.configuration.databaseUrl,
          );
          reject(new Error(`${tool} failed with exit code ${code}${detail ? `: ${detail}` : '.'}`));
        };
        if (output) output.end(finish);
        else finish();
      });
    });
  }
}

export async function sha256File(file) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const input = createReadStream(file);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', resolve);
    input.on('error', reject);
  });
  return hash.digest('hex');
}

export async function databaseSnapshot(tools, databaseName) {
  const countFields = CRITICAL_TABLES.map(
    (table) => `'${table}', (SELECT count(*)::text FROM public.${table})`,
  ).join(', ');
  const counts = JSON.parse(
    await tools.query(databaseName, `SELECT json_build_object(${countFields})::text;`),
  );
  const schemaVersion = await tools.query(
    databaseName,
    `SELECT COALESCE((SELECT migration_name FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC LIMIT 1), 'unmigrated');`,
  );
  const ledgerImbalances = Number(
    await tools.query(
      databaseName,
      `SELECT count(*) FROM (SELECT le.transaction_id FROM public.ledger_entries le JOIN public.ledger_transactions lt ON lt.id = le.transaction_id WHERE lt.status = 'POSTED' GROUP BY le.transaction_id HAVING SUM(CASE WHEN le.direction = 'DEBIT' THEN le.amount_minor ELSE -le.amount_minor END) <> 0) invalid;`,
    ),
  );
  return { counts, ledgerImbalances, schemaVersion };
}

export function validateManifest(value) {
  if (!value || typeof value !== 'object') throw new Error('Backup manifest must be an object.');
  if (value.manifestVersion !== BACKUP_MANIFEST_VERSION) {
    throw new Error(`Unsupported backup manifest version: ${value.manifestVersion}.`);
  }
  if (!/^[a-f0-9]{64}$/.test(value.sha256 ?? '')) throw new Error('Backup checksum is invalid.');
  if (!Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    throw new Error('Backup size is invalid.');
  }
  if (typeof value.backupFile !== 'string' || !/^solis-[0-9]{14}\.dump$/.test(value.backupFile)) {
    throw new Error('Backup filename is invalid.');
  }
  if (!value.counts || CRITICAL_TABLES.some((table) => !/^\d+$/.test(String(value.counts[table])))) {
    throw new Error('Backup manifest does not contain all critical table counts.');
  }
  if (typeof value.schemaVersion !== 'string' || value.schemaVersion.length === 0) {
    throw new Error('Backup schema version is missing.');
  }
  return value;
}

export async function verifyBackupFile(backupFile, manifestFile, tools) {
  const manifest = validateManifest(JSON.parse(await fs.readFile(manifestFile, 'utf8')));
  const stat = await fs.stat(backupFile);
  if (stat.size !== manifest.sizeBytes) throw new Error('Backup size does not match its manifest.');
  const checksum = await sha256File(backupFile);
  if (checksum !== manifest.sha256) throw new Error('Backup checksum does not match its manifest.');
  const archive = await tools.list(backupFile);
  const missing = CRITICAL_TABLES.filter(
    (table) => !archive.includes(`TABLE DATA public ${table}`) && !archive.includes(`TABLE public ${table}`),
  );
  if (missing.length > 0) throw new Error(`Backup archive is missing critical tables: ${missing.join(', ')}.`);
  return manifest;
}

export async function latestManifest(directory) {
  const entries = await fs.readdir(directory);
  const manifests = entries.filter((entry) => entry.endsWith('.manifest.json')).sort().reverse();
  if (manifests.length === 0) throw new Error(`No backup manifest found in ${directory}.`);
  return path.join(directory, manifests[0]);
}

export function manifestPathFor(requested) {
  if (requested.endsWith('.manifest.json')) return path.resolve(requested);
  if (requested.endsWith('.dump')) return path.resolve(requested.replace(/\.dump$/, '.manifest.json'));
  return path.resolve(`${requested}.manifest.json`);
}

export function backupFileFromManifest(manifestFile, manifest) {
  const candidate = path.resolve(path.dirname(manifestFile), manifest.backupFile);
  const directory = `${path.resolve(path.dirname(manifestFile))}${path.sep}`;
  if (!candidate.startsWith(directory)) throw new Error('Backup manifest points outside its directory.');
  return candidate;
}

export async function pruneExpiredBackups(directory, retentionDays, now = Date.now()) {
  const cutoff = now - retentionDays * 86_400_000;
  const entries = await fs.readdir(directory);
  let removed = 0;
  for (const entry of entries.filter((name) => name.startsWith('solis-') && name.endsWith('.manifest.json'))) {
    const manifestFile = path.join(directory, entry);
    let manifest;
    try {
      manifest = validateManifest(JSON.parse(await fs.readFile(manifestFile, 'utf8')));
    } catch {
      continue;
    }
    if (Date.parse(manifest.createdAt) >= cutoff) continue;
    const backupFile = backupFileFromManifest(manifestFile, manifest);
    if (existsSync(backupFile)) await fs.unlink(backupFile);
    await fs.unlink(manifestFile);
    removed += 1;
  }
  return removed;
}

export function createRestoreDatabaseName(now = new Date(), entropy = randomBytes(3).toString('hex')) {
  const timestamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return validateDatabaseName(`solis_restore_${timestamp}_${entropy}`);
}

export async function runMigrations(databaseUrl, cwd = process.cwd()) {
  const pnpmEntry = process.env.npm_execpath;
  const executable = pnpmEntry ? process.execPath : process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const args = pnpmEntry
    ? [pnpmEntry, '--filter', '@solis/database', 'migrate:deploy']
    : ['--filter', '@solis/database', 'migrate:deploy'];
  await new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    const stderr = [];
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => reject(new Error(`Migration command could not start: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else {
        reject(
          new Error(
            `Migration validation failed with exit code ${code}: ${sanitizeError(Buffer.concat(stderr).toString('utf8'), databaseUrl)}`,
          ),
        );
      }
    });
  });
}

export async function writeJsonAtomic(file, value) {
  const temporary = `${file}.partial`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  await fs.rename(temporary, file);
}
