# Graceful shutdown and probes

On SIGTERM or SIGINT the backend marks its runtime as `draining`, rejects new application
traffic with `INSTANCE_DRAINING`, keeps probe endpoints available, and waits up to
`GRACEFUL_SHUTDOWN_TIMEOUT_MS` for tracked requests and jobs. Nest then destroys modules:
scheduled polling stops, Socket.IO clients disconnect, OCPP connection state is persisted as
recoverable/offline, pending commands are rejected, Redis closes and Prisma disconnects.

A timeout is logged as a drain timeout; it is never reported as successful drainage. Charger
disconnect during an active session does not mark the charging session completed.

## Probe contracts

- `GET /health/live`: process/event-loop liveness only; no external dependency.
- `GET /health/ready`: database, Redis, migration state, OCPP listener, required workers/jobs
  and non-draining runtime.
- `GET /health`: backward-compatible safe readiness detail for local operations.

Readiness returns HTTP 503 when unavailable. Responses contain bounded status/count/latency
information, not credentials, URLs, exception messages or infrastructure topology.

## Rollout procedure

1. Remove the instance from load-balancer readiness.
2. Send SIGTERM.
3. Observe `runtime.shutdown.drain`.
4. Confirm OCPP sessions remain recoverable and no false completion/settlement occurs.
5. Escalate if the configured timeout is reached; inspect the in-flight category before retrying.
