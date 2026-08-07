# Runbook: database restore

## Symptoms
Use only for confirmed corruption, unrecoverable migration failure or disaster-recovery exercise.

## Impact
Restore can lose changes after the selected recovery point and must never overwrite the source database during validation.

## Checks
Confirm incident authority, target environment, selected manifest/checksum, recovery timestamp, schema compatibility and accepted RPO loss.

## Metrics
Record backup age, restore duration, row/invariant checks, service readiness and backlog recovery time.

## Logs
Preserve operation/timestamps and sanitized errors. Connection strings, dumps and personal data stay in approved storage.

## Mitigation
Freeze writes and deployments, preserve the damaged system for evidence, and restore first into a randomly named isolated database.

## Recovery
Run `pnpm db:backup:verify` then `pnpm db:restore:test`. For real recovery, follow the same verified steps under two-person change control and update secrets/endpoints atomically.

## Validation
Verify migrations, critical row counts, ledger balance, tenant isolation, charging state, Outbox, auth and representative E2Es before traffic.

## Escalation
Always SEV-1 for real restore; database, security, product and finance owners must approve the recovery point.

## Post-incident
Record RPO/RTO, omitted transactions, reconciliation plan, evidence and next restore exercise.
