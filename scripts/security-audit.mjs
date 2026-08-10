import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateAudit } from './security-policy.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const reportDirectory = resolve(root, process.env.SECURITY_REPORT_DIR ?? '.local/security');
const policy = JSON.parse(
  readFileSync(resolve(root, 'config/security-audit-exceptions.json'), 'utf8'),
);
const pnpmEntrypoint = process.env.npm_execpath;

if (!pnpmEntrypoint) {
  throw new Error('security:audit must be executed through pnpm');
}

const result = spawnSync(process.execPath, [pnpmEntrypoint, 'audit', '--prod', '--json'], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, NO_COLOR: '1' },
  maxBuffer: 20 * 1024 * 1024,
});

if (result.error) throw result.error;

let audit;
try {
  audit = JSON.parse(result.stdout);
} catch {
  process.stderr.write(result.stderr);
  throw new Error('pnpm audit did not return valid JSON');
}

const evaluation = evaluateAudit(audit, policy);
const report = {
  generatedAt: new Date().toISOString(),
  metadata: audit.metadata,
  acceptedExceptions: evaluation.accepted,
  blocked: evaluation.blocked,
};

mkdirSync(reportDirectory, { recursive: true });
writeFileSync(
  resolve(reportDirectory, 'dependency-audit.json'),
  `${JSON.stringify(audit, null, 2)}\n`,
);
writeFileSync(
  resolve(reportDirectory, 'dependency-audit-policy.json'),
  `${JSON.stringify(report, null, 2)}\n`,
);

console.log(
  `Dependency audit: ${evaluation.blocked.length} blocked, ${evaluation.accepted.length} time-bound exception(s), ` +
    `${audit.metadata?.vulnerabilities?.moderate ?? 0} moderate advisory(ies).`,
);
for (const exception of evaluation.accepted) {
  console.log(
    `Accepted temporarily: ${exception.advisoryId} (${exception.package}) until ${exception.expiresOn}.`,
  );
}

if (evaluation.blocked.length > 0) {
  for (const finding of evaluation.blocked) {
    console.error(`Blocked: ${finding.advisoryId} (${finding.package}) - ${finding.reason}.`);
  }
  process.exitCode = 1;
}
