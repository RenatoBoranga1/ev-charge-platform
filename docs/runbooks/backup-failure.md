# Runbook: backup failure

## Symptoms
Scheduled backup exits nonzero, manifest/checksum is missing, or the isolated restore test fails.

## Impact
The recovery point objective is at risk. A dump without a passing restore test is not a valid recovery claim.

## Checks
Check storage capacity/access, PostgreSQL tool compatibility, database health, latest migration, manifest and SHA-256. Do not print credentials.

## Metrics
Use scheduler/job health, backup age/status and restore-test status; compare against the documented RPO.

## Logs
Preserve sanitized command, timestamp, tool version and error. Never upload the dump to tickets/chat.

## Mitigation
Keep the last known-good immutable backup. Restore storage/tool access and retry once under an incident record.

## Recovery
Run `pnpm db:backup`, `pnpm db:backup:verify` and `pnpm db:restore:test` with approved secret injection and storage.

## Validation
Require checksum, schema/migration match, critical row counts and balanced ledger in the isolated restore.

## Escalation
SEV-1 when no valid backup remains inside RPO; otherwise SEV-2 until a new backup passes restore.

## Post-incident
Record missed recovery points, storage/tool cause, timed recovery and retention/monitoring actions.
