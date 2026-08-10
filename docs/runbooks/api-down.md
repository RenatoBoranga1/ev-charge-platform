# Runbook: API unavailable

## Symptoms
`SolisApiUnavailable` fires, `/health/live` fails, or clients report connection failures.

## Impact
New mobile/admin operations stop; active charging must remain authoritative in PostgreSQL and must not be falsely completed.

## Checks
Confirm `/health/live`, `/health/ready`, `/version`, container state, recent deployment digest and whether all replicas or one replica are affected.

## Metrics
Inspect `up{job="solis-backend"}`, `http_errors_total`, `http_request_duration_seconds`, `event_loop_lag_seconds` and process restart count.

## Logs
Search structured logs by `instanceId`, `event`, `errorCode` and correlation ID. Never copy tokens or raw payloads.

## Mitigation
Remove unready replicas from traffic. Restart one failed replica only after preserving evidence. Roll back by immutable digest if failures began with a deployment.

## Recovery
Restore dependencies/configuration, start one canary, wait for readiness, then return replicas gradually.

## Validation
Verify auth, station discovery, active sessions, Outbox publishing, admin tenant isolation and OCPP ownership transfer.

## Escalation
Escalate as SEV-1 when all replicas are unavailable or charging/payment invariants are at risk; otherwise SEV-2.

## Post-incident
Record duration, failed probes, affected operations, recovery evidence and actions that prevent recurrence.
