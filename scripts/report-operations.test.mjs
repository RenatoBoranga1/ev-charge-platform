import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

test('asynchronous report exports are durable, bounded and tenant scoped', () => {
  const schema = read('packages/database/prisma/schema.prisma');
  const migration = read(
    'packages/database/prisma/migrations/202608070002_report_export_jobs/migration.sql',
  );
  const service = read('apps/backend/src/report-exports/report-export.service.ts');

  assert.match(schema, /model ReportExportJob/);
  assert.match(schema, /tenantId\s+String/);
  assert.match(schema, /@@index\(\[tenantId, status, createdAt\]\)/);
  assert.match(migration, /CHECK \("progress" BETWEEN 0 AND 100\)/);
  assert.match(service, /station: \{ tenantId: queued\.tenantId \}/);
  assert.match(service, /environment\.reportExportBatchSize/);
  assert.match(service, /environment\.reportExportMaxRows/);
  assert.match(service, /storage\.append/);
  assert.doesNotMatch(service, /readFile|readFileSync/);
});

test('report files have expiry, cancellation, recovery and non-root storage', () => {
  const service = read('apps/backend/src/report-exports/report-export.service.ts');
  const storage = read('apps/backend/src/report-exports/report-storage.ts');
  const dockerfile = read('Dockerfile');
  const compose = read('docker-compose.yml');

  assert.match(service, /ReportExportJobStatus\.CANCELLED/);
  assert.match(service, /STALE_WORKER_RECOVERY/);
  assert.match(service, /ReportExportJobStatus\.EXPIRED/);
  assert.match(storage, /Invalid report file reference/);
  assert.match(dockerfile, /mkdir -p \/app\/\.local\/reports/);
  assert.match(dockerfile, /USER node/);
  assert.match(compose, /solis_report_exports:\/app\/\.local\/reports/);
});

test('operations and report endpoints are permission protected and avoid backup execution', () => {
  const reportController = read('apps/backend/src/report-exports/report-export.controller.ts');
  const operationsController = read(
    'apps/backend/src/admin/admin-runtime-operations.controller.ts',
  );
  const contracts = read('packages/admin-contracts/src/index.ts');

  assert.match(reportController, /UseGuards\(AdminPermissionGuard\)/);
  assert.match(reportController, /RequireAdminPermissions\('reports\.export'\)/);
  assert.match(operationsController, /RequireAdminPermissions\('operations\.read'\)/);
  assert.match(operationsController, /RequireAdminPermissions\('operations\.backup\.read'\)/);
  assert.doesNotMatch(operationsController, /@Post\(['"]backups/);
  assert.match(contracts, /operations\.read/);
  assert.match(contracts, /operations\.retry/);
  assert.match(contracts, /operations\.backup\.read/);
});

test('operations E2E and administrative documentation are wired into delivery', () => {
  const rootPackage = read('package.json');
  const ci = read('.github/workflows/ci.yml');
  const reportsDoc = read('docs/operations/asynchronous-reports.md');

  assert.match(rootPackage, /"e2e:operations"/);
  assert.match(ci, /pnpm e2e:operations/);
  assert.match(reportsDoc, /object[- ]store/i);
  assert.match(reportsDoc, /tenant/i);
  assert.match(reportsDoc, /expir/i);
});
