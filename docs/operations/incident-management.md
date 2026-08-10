# Incident management

## Severity

| Severity | Definition | Examples |
| --- | --- | --- |
| SEV-1 | Critical integrity/security risk or broad outage | duplicate money movement, cross-tenant access, split-brain OCPP, data loss, all API replicas down |
| SEV-2 | Major feature or tenant/site group unavailable | sustained Redis/Outbox/OCPP degradation, payment outage with no wrong balances |
| SEV-3 | Limited degradation with workaround | one station/integration issue, elevated latency below error-budget exhaustion |

## Roles

- Incident commander owns severity, decisions and handoffs.
- Operations lead executes mitigations and records commands/results.
- Domain owner protects charging/payment/data invariants.
- Communications lead issues sanitized, time-stamped updates.
- Scribe maintains the timeline, hypotheses and evidence references.

One person may cover multiple roles for a small incident, but destructive restore, financial correction and production secret rotation require independent review.

## Process

1. Declare severity, scope and incident ID; open a restricted timeline.
2. Contain immediate harm before optimizing availability.
3. Preserve logs, audit records, manifests and affected digests without copying secrets/personal payloads.
4. State a falsifiable hypothesis, action owner, expected result and rollback before each material change.
5. Recover one canary or bounded scope, validate domain invariants, then expand.
6. Communicate status at a cadence appropriate to severity; distinguish facts, hypotheses and unknowns.
7. Close only after monitoring is stable, queued work reconciled and customer/data impact assessed.

## Postmortem and corrective actions

SEV-1 and SEV-2 require a blameless postmortem. Actions need an owner, due date, measurable acceptance criterion and link to tests/alerts/runbooks. The incident commander tracks actions until verified, not merely merged.
