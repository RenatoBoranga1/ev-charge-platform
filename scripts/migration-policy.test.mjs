import assert from 'node:assert/strict';
import test from 'node:test';

import { evaluateMigrationFiles, findDestructiveMigrationOperations } from './migration-policy.mjs';

test('migration policy allows additive and index replacement operations', () => {
  const sql = `
    ALTER TABLE "events" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
    DROP INDEX "events_old_idx";
    CREATE INDEX "events_version_idx" ON "events"("version");
  `;
  assert.deepEqual(findDestructiveMigrationOperations(sql), []);
});

test('migration policy ignores examples written only in comments', () => {
  const sql = `
    -- DROP TABLE "events";
    /* ALTER TABLE "events" DROP COLUMN "payload"; */
    CREATE TABLE "events" ("id" UUID PRIMARY KEY);
  `;
  assert.deepEqual(findDestructiveMigrationOperations(sql), []);
});

test('migration policy blocks destructive and rolling-incompatible operations', () => {
  const files = [
    {
      path: 'migration.sql',
      sql: `
        ALTER TABLE "events" DROP COLUMN "payload";
        ALTER TABLE "events" ALTER COLUMN "kind" TYPE INTEGER;
        TRUNCATE TABLE "events";
      `,
    },
  ];
  assert.deepEqual(evaluateMigrationFiles(files), [
    { path: 'migration.sql', operation: 'DROP_COLUMN' },
    { path: 'migration.sql', operation: 'TRUNCATE' },
    { path: 'migration.sql', operation: 'ALTER_COLUMN_TYPE' },
  ]);
});
