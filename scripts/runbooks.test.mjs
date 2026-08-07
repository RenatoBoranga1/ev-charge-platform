import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const runbooks = [
  'api-down.md',
  'backup-failure.md',
  'database-unavailable.md',
  'deployment-rollback.md',
  'ocpp-disconnections.md',
  'outbox-backlog.md',
  'outbox-dlq.md',
  'payment-failures.md',
  'reconciliation-mismatch.md',
  'redis-unavailable.md',
  'remote-command-failures.md',
  'restore.md',
  'security-incident.md',
];

test('production runbooks contain the complete operational response contract', () => {
  const sections = [
    'Symptoms',
    'Impact',
    'Checks',
    'Metrics',
    'Logs',
    'Mitigation',
    'Recovery',
    'Validation',
    'Escalation',
    'Post-incident',
  ];
  for (const file of runbooks) {
    const content = readFileSync(resolve(root, 'docs/runbooks', file), 'utf8');
    for (const section of sections) {
      assert.match(content, new RegExp(`^## ${section}`, 'm'), `${file} is missing ${section}`);
    }
    assert.doesNotMatch(content, /@(?:gmail|outlook|company)\./i);
  }
});

test('incident process is severity-based and blameless', () => {
  const process = readFileSync(resolve(root, 'docs/operations/incident-management.md'), 'utf8');
  const template = readFileSync(resolve(root, 'docs/operations/postmortem-template.md'), 'utf8');
  assert.match(process, /SEV-1/);
  assert.match(process, /Incident commander/);
  assert.match(process, /blameless/);
  assert.match(template, /Corrective actions/);
  assert.match(template, /Acceptance evidence/);
});
