# Runbook: deployment rollback

## Symptoms and impact

Use this runbook when a newly promoted version causes readiness failures, elevated error rate or latency, growing Outbox backlog, incorrect OCPP ownership, charging/payment invariant failures or data-access regressions. User impact ranges from degraded administrative reads to inability to start or settle charging sessions.

## Checks

1. Freeze further promotion and identify the candidate commit, image digests and schema version from the release manifest.
2. Check `/health/live`, `/health/ready`, `/version`, SLO burn alerts and recent structured errors by correlation ID.
3. Check database migration status, locks, Redis availability, Outbox pending/failed/oldest age and active OCPP owners.
4. Confirm whether any migration is incompatible with the previous application version.

## Mitigation decision

- If the fault is configuration-only, restore the last known-good configuration through the authorized secret/configuration system and restart gradually.
- If code is faulty and the schema remains backward compatible, replace the canary with the prior **digest**, then roll back remaining replicas gradually.
- If the new schema is not backward compatible, do not start the old application. Stop traffic-changing operations and prepare a tested roll-forward migration.
- Restore a database backup only for corruption or unrecoverable migration failure, with explicit acceptance of the recovery point and reconciliation plan.

Do not mark active charging sessions completed because a replica is replaced. Preserve OCPP fencing and allow ownership leases to expire or transfer normally.

## Recovery and validation

1. Apply the selected rollback or roll-forward to one canary.
2. Confirm readiness and version identity.
3. Validate auth, station listing, active sessions, OCPP command routing, Outbox publishing, payment idempotency and admin tenant isolation.
4. Confirm metrics return to normal and no duplicate financial or charging side effects occurred.
5. Complete the rollout and keep heightened monitoring for at least one normal traffic interval.

## Escalation and post-incident

Escalate immediately for suspected cross-tenant access, duplicate charges/credits, irrecoverable data loss, exposed secrets or split-brain OCPP command delivery. Preserve logs, traces, audit records and manifests. Open a blameless postmortem with timeline, contributing conditions, recovery evidence and corrective actions.
