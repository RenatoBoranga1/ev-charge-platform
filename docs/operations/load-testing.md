# Load testing

Solis uses the official k6 container pinned by digest and running as its image-defined non-root user. Tests never target a real payment provider and the webhook scenario is valid only with `PAYMENTS_MODE=mock` in an isolated environment.

## Profiles

| Profile | API shape | Purpose |
| --- | --- | --- |
| `smoke` | 1 VU for 5 seconds | Pull-request regression and contract check |
| `baseline` | 5 VUs for 1 minute | Stable reference on known hardware |
| `load` | ramp to 20 VUs for 3 minutes | Expected-load observation |
| `stress` | ramp to 50 VUs for 4 minutes | Controlled saturation discovery |
| `soak` | 10 VUs for 15 minutes | Short resource-leak check |

`pnpm load:smoke` exercises login setup, station discovery/map data, driver dashboard, history, active session, wallet, admin dashboard, administrative sessions, liveness, readiness, authenticated metrics and one concurrent top-up plus duplicated mock webhook. Thresholds fail the command on elevated HTTP errors, failed checks or excessive p95 latency.

Run larger API profiles only on an isolated environment:

```powershell
pnpm load:baseline
pnpm load:load
pnpm load:stress
pnpm load:soak
```

The manual `Manual load validation` workflow exposes the same profiles and archives the k6 JSON summary together with backend logs. A workflow run is evidence only for its exact commit, runner, suite and profile.

## OCPP workload

The OCPP workload requires deterministic, database-backed identities. Fixture provisioning is refused without `--confirm-local`, outside development/test, against a non-local database, or above 50 charge points. Prepare, execute and clean up with:

```powershell
$env:DATABASE_URL="postgresql://solis:***@localhost:15432/solis?schema=public"
$env:OCPP_LOAD_CHARGE_POINTS="10"
pnpm load:ocpp:prepare
pnpm load:ocpp:smoke
pnpm load:ocpp:cleanup
```

Each virtual charge point authenticates through OCPP 1.6J, then sends `BootNotification`, `Heartbeat`, `StatusNotification` and `MeterValues`. The suite records WebSocket connection and OCPP call latency, fails on `CALLERROR`, and uses a bounded 10-second protocol timeout. Existing deterministic OCPP integration/E2E tests remain authoritative for Remote Start, Remote Stop, duplicate connection, reconnect and timeout semantics; the load workload does not create charging sessions or assert a scale limit.

## Evidence policy

### Local evidence — 2026-08-07

Commit `76baace` was exercised on an Intel Core 3 100U (6 cores/8 logical processors), 16.8 GB host RAM, with Docker Desktop limited to 8 CPUs and 8.16 GB. Results:

- API smoke: 192 requests in 5.8 seconds, 0% errors, 100% checks, p95 65.97 ms and 32.85 requests/second;
- duplicate webhook smoke: concurrent top-up replay resolved to one intent; first webhook processed and duplicate acknowledged; 0% errors and p95 388.14 ms;
- OCPP smoke: 2 simultaneous identities, 8 frames sent/received, 0 protocol errors and call p95 63.04 ms;
- OCPP baseline: 10 stable identities for 60.8 seconds, 749 frames sent and 740 received, 0 protocol errors, 100% checks, call p95 80 ms and WebSocket-connect p95 668.2 ms;
- active OCPP sample: backend 31.96% CPU/121.9 MiB, PostgreSQL 10.67%/102.2 MiB, Redis 1.26%/6.44 MiB.

The baseline proves this exact local run only. It does not establish a production capacity target, distributed-node result or certified OCPP scale.

For any capacity statement record:

- commit SHA and configuration;
- machine/runner model, CPU and memory;
- suite, profile, duration and simultaneous connections/VUs;
- request or frame throughput;
- error/check rate and p50/p95/p99 latency;
- backend and database CPU/memory;
- Outbox backlog, Redis health and OCPP connection counts;
- any saturation point or recovery delay.

The repository smoke result proves only that the workload and thresholds execute on the local development stack. Baseline/load/stress/soak results are intentionally not pre-filled and no supported production scale is claimed.
