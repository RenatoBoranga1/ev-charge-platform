import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const secret = process.env.METRICS_AUTH_SECRET ?? 'development-metrics-auth-secret-change-me';
if (secret.length < 16 || /[\r\n]/.test(secret)) {
  throw new Error('METRICS_AUTH_SECRET must be at least 16 characters without line breaks');
}

const template = readFileSync(
  resolve(root, 'ops/observability/prometheus/prometheus.yml.template'),
  'utf8',
);
const marker = '__SOLIS_METRICS_AUTH_SECRET__';
if (!template.includes(marker)) throw new Error('Prometheus template is missing its secret marker');

const outputDirectory = resolve(root, '.local/observability');
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(
  resolve(outputDirectory, 'prometheus.yml'),
  template.replaceAll(marker, secret.replaceAll('\\', '\\\\').replaceAll('"', '\\"')),
  { encoding: 'utf8', mode: 0o600 },
);
console.log('Local Prometheus configuration prepared in .local/observability.');
