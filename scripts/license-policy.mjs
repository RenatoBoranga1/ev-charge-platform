import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateLicenses } from './security-policy.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const reportDirectory = resolve(root, process.env.SECURITY_REPORT_DIR ?? '.local/security');
const policy = JSON.parse(readFileSync(resolve(root, 'config/license-policy.json'), 'utf8'));
const pnpmEntrypoint = process.env.npm_execpath;

if (!pnpmEntrypoint) {
  throw new Error('security:licenses must be executed through pnpm');
}

const result = spawnSync(
  process.execPath,
  [pnpmEntrypoint, 'licenses', 'list', '--prod', '--json'],
  {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
    maxBuffer: 20 * 1024 * 1024,
  },
);

if (result.error) throw result.error;
if (result.status !== 0) {
  process.stderr.write(result.stderr);
  throw new Error(`pnpm licenses failed with status ${result.status}`);
}

const inventory = JSON.parse(result.stdout);
const evaluation = evaluateLicenses(inventory, policy);
const summary = {
  generatedAt: new Date().toISOString(),
  acceptedLicenseExpressions: evaluation.accepted.map(({ license }) => license).sort(),
  blocked: evaluation.blocked,
  packageCount: Object.values(inventory).reduce(
    (total, packages) => total + (Array.isArray(packages) ? packages.length : 1),
    0,
  ),
};

mkdirSync(reportDirectory, { recursive: true });
writeFileSync(
  resolve(reportDirectory, 'production-licenses.json'),
  `${JSON.stringify(inventory, null, 2)}\n`,
);
writeFileSync(
  resolve(reportDirectory, 'license-policy-result.json'),
  `${JSON.stringify(summary, null, 2)}\n`,
);

console.log(
  `License policy: ${summary.packageCount} production package entries, ${evaluation.blocked.length} blocked expression(s).`,
);
if (evaluation.blocked.length > 0) {
  for (const finding of evaluation.blocked) {
    console.error(`Blocked license: ${finding.license} - ${finding.reason}.`);
  }
  process.exitCode = 1;
}
