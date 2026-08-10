# Database migration policy

Solis applies Prisma migrations once per release through a dedicated migration job. API and worker replicas never run migrations during startup. The release gate validates the same migration set against an empty PostgreSQL/PostGIS database and confirms `prisma migrate status` before an artifact can be promoted.

## Expand, migrate, contract

Schema changes must remain compatible with the currently deployed and next application versions:

1. **Expand:** add nullable columns, additive tables, indexes and enum values without changing existing readers.
2. **Migrate:** deploy dual-read/dual-write code where required and backfill in bounded, observable batches.
3. **Contract:** remove old reads first; destructive schema removal belongs to a later release after evidence that no active version depends on it.

`pnpm migration:check` examines migration SQL changed from `MIGRATION_BASE_REF` to `MIGRATION_HEAD_REF`. It fails on table/schema/type deletion, column deletion, truncation, in-place type changes, renames and immediate `SET NOT NULL`. Do not bypass the gate with annotations. Rewrite the change as an expand/backfill/contract sequence.

Creating an index on a large table may still require `CREATE INDEX CONCURRENTLY` and a non-transactional operational procedure. Review lock duration and disk headroom for every production-sized table even when the static gate passes.

## Release procedure

1. Confirm a recent verified backup when the migration risk assessment requires it.
2. Run the compatibility gate against the previous deployed commit.
3. Apply migrations from a single controlled job.
4. Run `pnpm db:status`; do not start new application replicas if it reports drift or a failed migration.
5. Deploy compatible application replicas gradually.
6. Validate readiness, error rate, latency, Outbox age and charging/payment invariants.

Prisma records migration history in `_prisma_migrations`. Never edit an applied migration. Correct a defect with a new forward migration.

## Failure and rollback

Application rollback is allowed only while the prior version remains compatible with the expanded schema. Database rollback defaults to **roll-forward** with a corrective migration. Restoring a backup is a disaster-recovery action because it can discard writes after the recovery point; use the restore runbook and reconcile external side effects before reopening traffic.
