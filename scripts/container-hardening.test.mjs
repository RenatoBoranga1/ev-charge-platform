import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [dockerfile, adminDockerfile, compose, dockerignore] = await Promise.all([
  readFile(new URL('../Dockerfile', import.meta.url), 'utf8'),
  readFile(new URL('../apps/admin-web/Dockerfile', import.meta.url), 'utf8'),
  readFile(new URL('../docker-compose.yml', import.meta.url), 'utf8'),
  readFile(new URL('../.dockerignore', import.meta.url), 'utf8'),
]);

test('runtime images are immutable, multi-stage and non-root', () => {
  assert.match(dockerfile, /node:22\.\d+\.\d+-bookworm-slim@sha256:[a-f0-9]{64}/);
  assert.match(dockerfile, /FROM \$\{NODE_IMAGE\} AS runtime/);
  assert.match(dockerfile, /FROM runtime AS simulator/);
  assert.match(dockerfile, /FROM runtime AS backend/);
  assert.match(dockerfile, /USER node/g);
  assert.match(dockerfile, /deploy --prod --legacy/);
  assert.match(dockerfile, /rm -rf \/usr\/local\/lib\/node_modules\/npm/);
  assert.match(adminDockerfile, /nginx-unprivileged:1\.\d+\.\d+-alpine@sha256:[a-f0-9]{64}/);
  assert.match(adminDockerfile, /apk del curl libcurl/);
  assert.match(adminDockerfile, /libcrypto3=\d+\.\d+\.\d+-r\d+/);
  assert.match(adminDockerfile, /libexpat=\d+\.\d+\.\d+-r\d+/);
  assert.match(adminDockerfile, /libssl3=\d+\.\d+\.\d+-r\d+/);
  assert.match(adminDockerfile, /libxml2=\d+\.\d+\.\d+-r\d+/);
  assert.match(adminDockerfile, /USER 101:101/);
});

test('compose pins third-party images and isolates one-shot initialization', () => {
  const thirdPartyImages = compose.match(/^\s+image:\s+.+$/gm) ?? [];
  assert.ok(thirdPartyImages.length >= 3);
  for (const image of thirdPartyImages) {
    assert.match(image, /@sha256:[a-f0-9]{64}$/);
    assert.doesNotMatch(image, /:latest(?:\s|$)/);
  }
  assert.match(compose, /database-init:/);
  assert.match(compose, /condition: service_completed_successfully/);
  assert.match(compose, /outbox-worker:/);
  assert.doesNotMatch(
    compose.match(/^  backend:[\s\S]*?\n  outbox-worker:/m)?.[0] ?? '',
    /migrate:deploy|prisma db seed/,
  );
});

test('all long-running services inherit least-privilege controls', () => {
  assert.match(compose, /cap_drop:\n\s+- ALL/);
  assert.match(compose, /read_only: true/);
  assert.match(compose, /no-new-privileges:true/);
  assert.match(compose, /pids_limit: 256/);
  for (const service of [
    'postgres',
    'redis',
    'mailpit',
    'charger-simulator',
    'backend',
    'outbox-worker',
    'admin-web',
  ]) {
    assert.match(compose, new RegExp(`  ${service}:\\n    <<: \\*app-hardening`));
  }
});

test('build context excludes local state and secrets', () => {
  assert.match(dockerignore, /^\.local$/m);
  assert.match(dockerignore, /^\.codex-\*$/m);
  assert.match(dockerignore, /^\*\*\/\.env$/m);
  assert.match(dockerignore, /^!\*\*\/\.env\.example$/m);
});
