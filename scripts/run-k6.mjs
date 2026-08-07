import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const image =
  'grafana/k6:1.8.0@sha256:b992f241070f3f3a7d78096fa6020db1edcda49297ee8ed9eb0ab847ef3dcb32';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const loadRoot = resolve(root, 'tests/load');
const fixturesRoot = resolve(root, '.local/load');
const resultRoot = resolve(root, '.local/load/results');
const [suite = 'smoke', requestedProfile] = process.argv
  .slice(2)
  .filter((argument) => argument !== '--');
const profile = requestedProfile ?? (suite === 'smoke' ? 'smoke' : suite);

const suites = {
  api: ['api.js'],
  ocpp: ['ocpp.js'],
  smoke: ['api.js', 'webhook-idempotency.js'],
};
const scripts = suites[suite];
if (!scripts) {
  throw new Error(`Unknown k6 suite ${suite}. Use smoke, api or ocpp.`);
}
if (!['smoke', 'baseline', 'load', 'stress', 'soak'].includes(profile)) {
  throw new Error(`Unknown k6 profile ${profile}.`);
}

let ocppIdentities;
if (suite === 'ocpp') {
  const manifestPath = resolve(fixturesRoot, 'ocpp-fixtures.json');
  if (!existsSync(manifestPath)) {
    throw new Error('OCPP load fixtures are missing. Run pnpm load:ocpp:prepare first.');
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.identities) || manifest.identities.length === 0) {
    throw new Error('OCPP load fixture manifest has no identities.');
  }
  ocppIdentities = manifest.identities.join(',');
}

mkdirSync(resultRoot, { recursive: true });
const isWindows = process.platform === 'win32';
const baseUrl =
  process.env.K6_BASE_URL ??
  (isWindows ? 'http://host.docker.internal:8000' : 'http://127.0.0.1:8000');
const websocketUrl =
  process.env.K6_WS_URL ??
  (isWindows ? 'ws://host.docker.internal:9000' : 'ws://127.0.0.1:9000');
const inheritedEnvironment = [
  'DEMO_ADMIN_PASSWORD',
  'DEMO_USER_PASSWORD',
  'METRICS_AUTH_SECRET',
  'OCPP_DEMO_PASSWORD',
  'PAYMENT_WEBHOOK_SECRET',
];

for (const script of scripts) {
  const resultName = `${script.replace(/\.js$/, '')}-${profile}-${Date.now()}.json`;
  const arguments_ = ['run', '--rm'];
  if (!isWindows) arguments_.push('--network', 'host');
  arguments_.push(
    '--volume',
    `${loadRoot}:/scripts:ro`,
    '--volume',
    `${fixturesRoot}:/fixtures:ro`,
    '--volume',
    `${resultRoot}:/results`,
    '--env',
    `K6_BASE_URL=${baseUrl}`,
    '--env',
    `K6_WS_URL=${websocketUrl}`,
    '--env',
    `K6_PROFILE=${profile}`,
  );
  if (ocppIdentities) arguments_.push('--env', `K6_OCPP_IDENTITIES=${ocppIdentities}`);
  for (const name of inheritedEnvironment) {
    if (process.env[name]) arguments_.push('--env', name);
  }
  arguments_.push(
    image,
    'run',
    `--summary-export=/results/${resultName}`,
    `/scripts/${script}`,
  );

  const outcome = spawnSync('docker', arguments_, {
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (outcome.error) throw outcome.error;
  if (outcome.status !== 0) process.exit(outcome.status ?? 1);
}