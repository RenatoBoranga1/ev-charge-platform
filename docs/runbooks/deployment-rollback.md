# Runbook: deployment rollback

## Symptoms
A newly promoted version causes readiness failures, elevated error/latency, Outbox backlog, incorrect OCPP ownership, charging/payment invariant failures or data-access regressions.

## Impact
Impact ranges from degraded administrative reads to inability to start or settle charging. A rollback must not complete active sessions or repeat financial effects.

## Checks
Freeze promotion; identify candidate commit, image digests, release manifest and schema version. Check probes, migrations, locks, Redis, Outbox and OCPP owners. Confirm the prior application remains compatible with the current schema.

## Metrics
Inspect availability/error-budget burn, request latency/5xx, Outbox pending age/DLQ, OCPP disconnect/command failures and payment reconciliation mismatches.

## Logs
Correlate structured errors by deployment version, instance and correlation ID. Preserve release evidence and never copy credentials or raw payment/OCPP payloads.

## Mitigation
Restore last-known-good configuration for configuration-only faults. If code is faulty and schema backward-compatible, replace the canary with the prior immutable digest. Otherwise stop traffic-changing operations and prepare a tested roll-forward migration.

## Recovery
Restore a backup only for corruption/unrecoverable migration failure with accepted RPO and reconciliation. Otherwise roll back/forward one canary, then expand gradually.

## Validation
Confirm readiness/version, auth, station listing, active sessions, OCPP routing, Outbox publishing, payment idempotency and admin tenant isolation. Monitor one normal traffic interval.

## Escalation
Escalate immediately for cross-tenant access, duplicate charges/credits, data loss, secret exposure, incompatible schema or split-brain OCPP delivery.

## Post-incident
Preserve logs, traces, audit records and manifests. Record timeline, contributing conditions, recovery evidence and measurable corrective actions in a blameless postmortem.