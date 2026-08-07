# Runbook: Outbox backlog

## Symptoms
`SolisOutboxBacklogOld` fires or pending events/oldest age rise continuously.

## Impact
Committed domain state exists, but downstream realtime and integrations are delayed. Events must not be deleted or republished manually outside the worker contract.

## Checks
Inspect worker readiness/lease, event-bus health, pending rows by type/attempt, oldest `availableAt`, and recent deployment/configuration.

## Metrics
Use `outbox_events_pending`, `outbox_oldest_pending_age_seconds`, `outbox_events_published_total`, `outbox_events_failed_total` and processing duration.

## Logs
Search `outbox.claim`, `outbox.publish`, retry and lease events by event ID/correlation ID; payloads stay redacted.

## Mitigation
Restore the worker/broker, scale workers only within locking capacity, and reduce nonessential producers if backlog threatens retention or SLOs.

## Recovery
Let `SKIP LOCKED` claims and leases drain the queue. Do not reset attempts globally. Handle poison events through DLQ procedure.

## Validation
Confirm oldest age decreases, publish counters rise, consumers remain idempotent and no event IDs are missing.

## Escalation
SEV-1 if financial/charging settlement delivery is blocked; otherwise SEV-2 when the alert persists beyond one operating interval.

## Post-incident
Record peak rows/age, throughput, bottleneck, retries, consumer impact and capacity/action items.
