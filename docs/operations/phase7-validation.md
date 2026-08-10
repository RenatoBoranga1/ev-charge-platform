# Phase 7 production-readiness validation

Validation date: 2026-08-10  
Branch: `codex/production-readiness-phase7`  
Validated commit: `a96d84f8ac0b76333d64cbfb44f3ec188a5bb6d5`

This report records local evidence for the exact commit and artifact set above. It is not a production capacity certification or a deployment approval.

## Quality gates

| Gate | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Passed across 8 workspace projects; lockfile unchanged |
| `pnpm lint` | 7/7 packages passed |
| `pnpm typecheck` | 7/7 packages passed |
| `RUN_DB_TESTS=true pnpm test -- --coverage` | 126 suites/files, 598 tests, 0 failed, 0 skipped |
| `pnpm build` | 7/7 packages passed, including the Android Expo export |
| `pnpm test:operations` | 39/39 passed |
| `pnpm migration:check` | 6 changed migrations inspected, 0 destructive operations |
| `pnpm security:licenses` | 950 production package entries, 0 blocked expressions |
| `pnpm security:audit` | 0 blocked findings; 2 path-scoped temporary exceptions; 1 moderate advisory reported |

The currently working coverage invocation is `pnpm test -- --coverage`. Passing an additional separator (`pnpm test -- -- --coverage`) reached Jest as a literal test pattern in this pnpm/Turbo combination and correctly failed with `No tests found`; scripts were not changed to hide that behavior.

### Test and coverage detail

| Package | Suites/files | Tests | Statements | Branches | Functions | Lines | Duration |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Backend | 72 | 401 | 91.55% | 81.93% | 94.02% | 92.90% | 111.363 s |
| Mobile driver | 41 | 157 | 98.04% | 92.06% | 98.31% | 99.17% | 179.789 s |
| Admin web | 8 | 23 | 90.10% | 74.61% | 92.85% | 92.81% | 64.58 s |
| Charger simulator | 1 | 5 | 92.30% | 78.04% | 100% | 98.76% | 9.197 s |
| Admin contracts | 2 | 6 | 100% | 100% | 100% | 100% | 2.56 s |
| Design tokens | 2 | 6 | 100% | 100% | 100% | 100% | 2.53 s |

No test was marked skipped or ignored. Turbo replayed local results for unchanged packages during the successful final command; those same package tests had executed successfully immediately beforehand. The backend database suite executed fresh after the report-expiry fixture was made deterministic.

## Functional and failure evidence

| Flow | Result |
| --- | --- |
| `pnpm e2e:charging` | Completed; concurrent session blocked; 0.042 kWh |
| `pnpm e2e:ocpp` | OCPP 1.6 accepted; heartbeat observed; session completed; 0.5 kWh |
| `pnpm e2e:payments` | One wallet credit; duplicate webhook ignored; ledger entry present; conflicting replay rejected |
| `pnpm e2e:admin` | 18 checks passed |
| `pnpm e2e:operations` | 16 checks passed; asynchronous CSV completed and downloaded with 19 rows in the post-restart run |
| `ALLOW_LOCAL_CHAOS=true pnpm e2e:resilience` | Redis, PostgreSQL, worker and OCPP-owner interruptions all recovered to readiness 200 |
| Admin Playwright | 3/3 passed: authentication/logout, RBAC/direct-route denial, production operations view |
| `pnpm load:smoke` | API: 172 requests, 0% failures, 100% checks, p95 140.61 ms; webhook replay: 0% failures, 100% checks, p95 430.87 ms |
| `pnpm load:ocpp:smoke` | 2 identities, 8 frames sent/received, 0 protocol errors, 100% checks, OCPP-call p95 94.3 ms |

The first final Playwright run had one host-level Chromium `newPage` timeout before the application hook ran. The affected scenario then passed in isolation, and the complete suite passed 3/3 without changing timeouts.

The test suite exposed a fixed-date report fixture that had become expired on 2026-08-10. The production expiration rule was preserved; the test now fixes and restores its own clock, and the complete backend matrix passed 401/401 afterward.

## Database recovery and lifecycle

- PostgreSQL/PostGIS is healthy and available locally on `localhost:15432`; Redis is healthy on `localhost:16379`.
- Prisma found 14 migrations and reported the `public` schema up to date.
- The demonstration seed completed repeatedly without error.
- Backup `solis-20260810111714.dump` was created and verified with SHA-256 `a3609ff03e288315e6b2edc9836941a0760c849df70ccd529e54a3b1070726eb`.
- The backup restored into isolated database `solis_restore_20260810111720_31dec9` in 25,713 ms.
- Critical table counts matched, schema version was `202608070002_report_export_jobs`, and ledger imbalance count was zero.
- Retention database tests passed 2 suites and 6 tests, including dry-run behavior and protected records.

## Runtime, observability and supply chain

- Backend readiness reported database, migrations, jobs, OCPP, outbox, worker, Redis and report storage as `up`; outbox pending and failed counts were zero.
- Backend, admin, simulator, worker, PostgreSQL, Redis, Mailpit, Prometheus, Grafana and OpenTelemetry Collector were healthy; database init exited successfully with code zero.
- Prometheus targets `solis-backend`, `solis-outbox-worker`, `otel-collector` and `prometheus` were all `up`.
- Grafana 13.1.0 reported database status `ok`; four provisioned Solis dashboards and eight alert rules were validated.
- Runtime containers use pinned images, non-root users, read-only filesystems, dropped capabilities and `no-new-privileges` where applicable.
- Docker Scout found 0 critical and 0 high fixed vulnerabilities in backend, admin web, charger simulator and outbox worker images.
- SPDX SBOMs were generated locally for backend (1,512,575 bytes), admin web (1,148,429 bytes) and charger simulator (649,000 bytes).
- Candidate manifest `.local/release/solis-candidate-a96d84f8ac0b.json` records the full commit and immutable local image IDs; it does not deploy or promote anything.

The dependency audit temporarily accepts only `image-size` advisories `GHSA-w3rx-r6r6-pgpr` and `GHSA-5p2g-fcmc-qvqq` on the exact Expo/Metro path until 2026-09-07 because no fixed upstream release exists. A moderate `uuid` advisory remains visible in build tooling. The policy still blocks unexcepted critical/high findings and expired or broadened exceptions.

Docker Scout returned success for every image. On one Windows scan it could not remove its own temporary archive because of an OS file lock; the image index and vulnerability result were completed before that cleanup warning.

## Local port note

Another user-owned project, `solar-solis-chatbot`, was already publishing host port 8000 during the final cold restart. It was not stopped or modified. A non-versioned Compose override therefore exposed this Solis backend at `http://localhost:18000` and OCPP at `ws://localhost:19000`; internal container ports and versioned production configuration remain 8000/9000. The admin portal remains at `http://localhost:4173`.

## Known limitations

- Filesystem report storage is suitable for local and single-node validation only. Multi-replica production needs object storage with retention and encryption controls.
- The operations portal polls operational data; it does not yet consume a dedicated administrative realtime channel.
- The backup endpoint exposes safe status/configuration only; arbitrary backup execution from the browser is intentionally unavailable.
- Payments remain mock/sandbox only. A real payment provider and Pix production certification are outside this phase.
- Local smoke results validate workloads and thresholds on this host only; they do not establish production capacity or multi-region behavior.
- The two `image-size` exceptions must be removed or renewed through review before 2026-09-07.
- Secret values, production credentials, cloud deployment and traffic promotion were deliberately not performed.
