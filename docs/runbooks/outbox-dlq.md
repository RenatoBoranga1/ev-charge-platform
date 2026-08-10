# Runbook: Outbox dead-letter queue

## Symptoms
`SolisOutboxDeadLetterPresent` fires or `/v1/admin/operations/outbox/dlq` returns events.

## Impact
A committed event exhausted bounded retries. Its downstream effect may be missing; blind replay can duplicate external side effects.

## Checks
Inspect safe metadata, event type, attempts, error code, consumer processing record and whether the cause is transient or deterministic. Never expose the stored payload in the UI.

## Metrics
Inspect `outbox_dlq_events`, failed/published totals, oldest pending age and the affected domain metric.

## Logs
Correlate event ID, aggregate ID and correlation ID across publisher/consumer. Use redacted logs only.

## Mitigation
Contain the dependency or code defect. Do not discard ledger/payment/charging events. Obtain an explicit operator justification before retry/discard.

## Recovery
Use the RBAC-protected retry endpoint after the cause is fixed. The event gets a new eligible time; the idempotent consumer decides replay safety.

## Validation
Confirm one audit record, DLQ count decreases, consumer processing is successful exactly once and domain invariants hold.

## Escalation
SEV-1 for money, charging settlement, cross-tenant or repeated poison events; otherwise SEV-2.

## Post-incident
Document root cause, replay decision, idempotency evidence and whether schema/version compatibility needs strengthening.
