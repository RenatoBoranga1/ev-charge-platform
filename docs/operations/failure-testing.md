# Failure and recovery testing

Failure tests are restricted to an isolated local/CI Compose project. They require `ALLOW_LOCAL_CHAOS=true`, a loopback API URL and an explicit `--confirm-local` flag. The helper rejects staging/production, accepts only allowlisted services/actions and restores services in `finally`.

## Executable flow

```powershell
$env:ALLOW_LOCAL_CHAOS="true"
pnpm e2e:resilience
```

`Isolated resilience validation` is a manual GitHub Actions workflow on a fresh runner. It builds a fresh stack, executes the same flow, archives sanitized Compose logs and always removes the isolated volumes afterward. It must never target a shared environment.

## Local evidence — 2026-08-07

The flow on the Phase 7 branch performed and recovered these faults:

- Redis stop: readiness became unavailable and returned `200` after Redis restoration;
- Outbox worker restart: the worker restarted and backend readiness returned `200`;
- OCPP owner/backend stop: sockets/ownership were interrupted and backend readiness returned `200` after restoration;
- PostgreSQL stop: readiness became unavailable and returned `200` after database restoration.

The final `/version` response identified `solis-backend` version `0.1.0-local`. No service remained intentionally stopped.

## Expected safety properties

- dependency failure changes readiness, not process liveness;
- no fallback to Redis or memory replaces PostgreSQL authority;
- Outbox rows remain committed while the worker is absent and leases recover on restart;
- an OCPP disconnect does not complete an active charging session;
- ownership fencing prevents a stale instance from issuing commands after recovery;
- telemetry exporter failure must not change a domain result;
- payment timeouts and duplicate webhooks preserve idempotency and balanced ledger invariants.

## Coverage and limitations

Database-backed suites cover Outbox retry/DLQ/idempotent consumers, OCPP ownership/routing, payment timeout/duplicates, webhook replay and backup/restore invariants. The local E2E deliberately does not inject packet corruption, disk exhaustion, regional loss, a real payment provider outage or production object-storage failure. Those require a dedicated staging game day and cannot be inferred from this Compose run.
