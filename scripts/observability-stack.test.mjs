import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const compose = readFileSync(resolve(root, 'docker-compose.yml'), 'utf8');
const template = readFileSync(
  resolve(root, 'ops/observability/prometheus/prometheus.yml.template'),
  'utf8',
);
const rules = readFileSync(resolve(root, 'ops/observability/prometheus/alerts.yml'), 'utf8');

test('observability services are optional, pinned and non-root', () => {
  for (const service of ['prometheus', 'grafana', 'otel-collector']) {
    assert.match(compose, new RegExp(String.raw`  ${service}:\n    <<: \*app-hardening`));
  }
  assert.ok(
    (compose.match(/profiles:\s*\[(?:"|\u0027)observability(?:"|\u0027)\]/g) ?? []).length >= 3,
  );
  assert.match(compose, /prom\/prometheus:v3\.12\.0-distroless@sha256:[0-9a-f]{64}/);
  assert.match(compose, /grafana\/grafana:13\.1\.0@sha256:[0-9a-f]{64}/);
  assert.match(compose, /otel\/opentelemetry-collector-contrib:0\.155\.0@sha256:[0-9a-f]{64}/);
  assert.match(compose, /user: (?:"|\u0027)65532:65532(?:"|\u0027)/);
  assert.match(compose, /user: (?:"|\u0027)472:472(?:"|\u0027)/);
  assert.match(compose, /user: (?:"|\u0027)10001:10001(?:"|\u0027)/);
  assert.match(compose, /GF_PLUGINS_PREINSTALL_DISABLED: (?:"|\u0027)true(?:"|\u0027)/);
});

test('Prometheus template keeps the scrape credential out of version control', () => {
  assert.match(template, /__SOLIS_METRICS_AUTH_SECRET__/);
  assert.doesNotMatch(template, /development-metrics-auth-secret-change-me/);
  assert.match(template, /backend:8000/);
  assert.match(template, /outbox-worker:9100/);
});

test('alert rules cover availability, backlog, OCPP and payment health', () => {
  for (const alert of [
    'SolisApiUnavailable',
    'SolisOutboxBacklogOld',
    'SolisOutboxDeadLetterPresent',
    'SolisOcppDisconnectSpike',
    'SolisPaymentReconciliationMismatch',
  ]) {
    assert.match(rules, new RegExp(`alert: ${alert}`));
  }
});
