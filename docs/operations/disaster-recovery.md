# Disaster recovery

This document defines initial engineering objectives and executable recovery procedures for
Solis. They are not commercial availability commitments and must be revised after staging
capacity, managed storage and regional-failure exercises exist.

## Initial objectives

| Control | Initial technical target | Evidence required |
| --- | --- | --- |
| Database RPO | 24 hours for the local/staging reference profile | Successful scheduled dump, immutable external copy and checksum |
| Database RTO | 4 hours | Timed restore into an isolated database plus application smoke tests |
| Backup frequency | Daily, with an additional pre-deployment backup for risky migrations | Scheduler history and backup manifest |
| Local retention | 14 days by default | `BACKUP_RETENTION_DAYS` and manifest cleanup log |
| Restore exercise | Monthly in staging and before a production-readiness review | `latest-restore-test.json`, incident/ticket reference and operator sign-off |

Production targets depend on the selected PostgreSQL and object-storage services. Point-in-time
recovery, cross-region copies, encryption key ownership and immutable retention are deployment
requirements, not capabilities simulated by the local filesystem.

## Backup contract

`pnpm db:backup` uses PostgreSQL custom format (`pg_dump -Fc`) and creates a dump plus a JSON
manifest under the ignored `.local/backups` directory. The manifest records UTC creation time,
SHA-256, byte size, latest applied Prisma migration, critical table counts and the ledger
balance check. It contains no connection string or credential.

The local filesystem is the first `BackupStorage` contract implementation. A managed adapter
must preserve the same immutable dump/manifest pair and implement atomic upload, checksum on
read, listing by creation time, scoped deletion and retention/legal-hold enforcement. Database
credentials must come from the deployment secret provider, never filenames or command output.

Configuration:

- `BACKUP_DATABASE_TOOL=local` uses `pg_dump`, `pg_restore`, `psql`, `createdb` and `dropdb`
  from `PATH`;
- `BACKUP_DATABASE_TOOL=docker-compose` executes those tools in `BACKUP_COMPOSE_SERVICE`
  for local validation;
- `BACKUP_DIRECTORY` selects non-versioned storage;
- `BACKUP_RETENTION_DAYS` controls cleanup of recognized Solis dump/manifest pairs only.

## Executable procedure

With `DATABASE_URL` injected for the current process:

```text
pnpm db:backup
pnpm db:backup:verify
pnpm db:restore:test
```

The restore test verifies the manifest and archive, creates a random isolated database,
restores the dump, runs the current deploy migrations, compares critical row counts and schema
version, and rejects any unbalanced posted ledger transaction. It always drops the temporary
database unless `RESTORE_KEEP_DATABASE=true` is explicitly set for an investigation.

Critical invariants cover users, stations, charging sessions, ledger transactions/entries,
payment intents, Outbox, audit logs, operator memberships and remote commands. A checksum-only
verification is not accepted as restore evidence.

## Failure and escalation

Do not delete a failed dump or overwrite its manifest. Record the command, timestamp, schema
version and sanitized error, then follow the backup/restore runbook. A failed restore test
invalidates that backup for recovery claims even if `pg_dump` exited successfully. Keep the
last known-good immutable copy until a newer backup passes a complete isolated restore.
