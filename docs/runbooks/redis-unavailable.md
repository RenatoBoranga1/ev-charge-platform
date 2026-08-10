# Runbook: Redis unavailable

## Symptoms
Readiness reports Redis down, distributed rate limiting degrades closed, realtime delivery drops, or ownership/lock heartbeats fail.

## Impact
Authoritative database state remains intact, but realtime, cross-instance commands, leases and distributed coordination are degraded. Split-brain prevention must take precedence over availability.

## Checks
Check Redis ping, storage/memory, connection count, persistence errors and network policy. Compare instance-registry and OCPP lease timestamps in PostgreSQL.

## Metrics
Inspect `redis_errors_total`, `redis_latency_seconds`, readiness, OCPP disconnects/command failures and Outbox backlog age.

## Logs
Filter `redis.*`, registry heartbeat, lock and event-bus errors by instance. Do not expose `REDIS_URL` credentials.

## Mitigation
Stop unsafe distributed commands, keep local reads where valid, and restore Redis. Do not bypass fencing, rate limits or tenant isolation.

## Recovery
Reconnect clients, allow leases to expire/reacquire, resume consumers and invalidate authoritative queries after realtime recovery.

## Validation
Verify readiness, two-instance registry, distributed lock exclusivity, Socket.IO propagation and routed OCPP command completion.

## Escalation
SEV-1 if command ownership is ambiguous; otherwise SEV-2 while user-facing coordination is degraded.

## Post-incident
Document degraded features, lease safety, queued work, recovery order and any duplicate/conflict detection.
