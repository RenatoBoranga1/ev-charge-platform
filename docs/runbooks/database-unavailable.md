# Runbook: database unavailable

## Symptoms
Readiness fails its PostgreSQL check, requests return 5xx, and Prisma reports bounded connection/query failures.

## Impact
Authoritative writes, charging transitions, payments, Outbox and audit recording are unavailable. Do not accept writes that cannot commit atomically.

## Checks
Check PostgreSQL health, connection limits, storage, locks, replication/recovery state and migration status. Confirm the failure is not a bad credential rotation.

## Metrics
Inspect readiness, HTTP 5xx ratio, database latency/pool saturation and Outbox pending age after recovery.

## Logs
Correlate sanitized database error types and instance IDs; do not log `DATABASE_URL`.

## Mitigation
Fail closed for writes, keep liveness independent, drain affected instances and restore database capacity/connectivity. Never switch to Redis as system of record.

## Recovery
Re-enable one instance, verify migrations, then release traffic gradually. Let the Outbox worker recover leases and backlog normally.

## Validation
Run `pnpm db:status`, health readiness, a tenant-scoped read/write smoke, ledger invariant checks and Outbox drain observation.

## Escalation
SEV-1 for multi-tenant outage, corruption, data loss or financial inconsistency; involve the database owner immediately.

## Post-incident
Capture outage window, transaction ambiguity assessment, RPO/RTO, capacity evidence and follow-up restore exercise.
