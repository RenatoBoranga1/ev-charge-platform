# Data retention policy

This is an engineering policy for Solis data lifecycle controls. It does not replace a legal
retention schedule. Production deletion must remain in dry-run until the controller approves
the applicable legal basis, contractual obligations and legal-hold procedure.

## Default categories

| Category | Default | Eligibility and protection |
| --- | ---: | --- |
| Expired/revoked refresh tokens | 30 days | Expiry or revocation must be older than the cutoff |
| OCPP message response cache | 90 days | Protocol messages only; transactions and sessions remain |
| Meter values | 365 days | Only terminal sessions completed before the cutoff; aggregated session energy/cost remains |
| Published Outbox events | 30 days | Only `PUBLISHED` rows without an administrative request |
| DLQ | Indefinite (`0`) | Only explicitly discarded events become eligible when a non-zero policy is approved |
| Processed/duplicate payment webhooks | 180 days | Failed and `REQUIRES_REVIEW` records are preserved |
| Expired unused invitations | 30 days | Only `INVITED`, unaccepted memberships without a linked user |
| Audit logs | Indefinite (`0`) | Deletion is disabled until legal/audit requirements and holds are implemented |
| Application logs | Initial target: 30 days | Enforced by the logging platform, not the database job |
| Traces | Initial target: 7 days | Enforced by the telemetry backend; no sensitive payload attributes |
| Exported reports | Initial target: 7 days | Enforced by the future report storage adapter |
| Smart recommendation evaluations | Proposed: 180 days | Stores scores and feedback only; never prompt text or requested coordinates. Not yet enforced by the retention job |
| Smart prediction snapshots | Proposed: 365 days | Required for reconciliation and quality evaluation. Not yet enforced by the retention job |

Ledger accounts, ledger transactions, ledger entries, payment intents, receipts and financial
reconciliation records are never selected by the retention job. Charging sessions are also
preserved; only old detailed meter samples from terminal sessions can be removed.

## Execution controls

`RETENTION_DRY_RUN=true` is the safe default. `RETENTION_ENABLED=true` schedules the job only
when the shared scheduler is enabled. Every run:

1. acquires the global `retention:database` Redis lease with heartbeat and fencing;
2. creates a `retention_runs` audit record with cutoffs and mode;
3. counts eligible rows;
4. in delete mode, processes bounded pages and checks lock ownership before each batch;
5. pauses between full batches;
6. records matched/deleted counts, duration, metrics and terminal status.

The defaults cap work at 20 batches of 500 records per category per run. Interrupted runs are
safe to repeat because eligibility is cutoff-based and each delete is idempotent. A lost lock
fails the run instead of continuing on another owner's lease.

## Configuration and approval

All category periods, batch size, maximum batches, pause and interval are validated at startup.
`RETENTION_DLQ_DAYS=0` and `RETENTION_AUDIT_LOG_DAYS=0` mean indefinite preservation. Moving
either value above zero requires an approved policy change and a verified backup/restore test.

Before changing from dry-run to deletion:

- review at least two dry-run reports;
- confirm backup and isolated restore evidence;
- document legal holds and exceptions;
- validate dashboards/alerts for failures and unusual volume;
- approve the change separately in staging and production.

No UI or public endpoint can trigger arbitrary retention in this phase.
