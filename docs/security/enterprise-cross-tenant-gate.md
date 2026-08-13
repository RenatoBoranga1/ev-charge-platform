# Enterprise cross-tenant security gate

Phase 10 Checkpoint 1 blocks all external platform surfaces until this gate is green.

## Enforced boundaries

| Area | Trusted boundary | Regression evidence |
| --- | --- | --- |
| Authentication | exact active hostname or controlled local fallback; JWT tenant match | tenant resolver/context and JWT guard suites |
| Identity | `tenantId + normalized email` | database matrix creates the same email in Tenant A and B |
| Charging | explicit session tenant plus composite hierarchy constraints | charging invariant and enterprise matrix suites |
| OCPP | identity → charge point → station tenant; tenant on messages/transactions | OCPP integration plus cross-tenant trigger test |
| Payments | tenant-scoped wallet/ledger/intents; webhook correlation before effects | financial integration and webhook correlation tests |
| Reservations | tenant/user ownership and tenant-prefixed idempotency | reservation integration suites |
| Notifications/support/smart/reports | tenant-filtered reads and mutations | domain integration suites and matrix negative reads |
| Workers/outbox | tenant in event envelope and persistence | outbox/processed-event suites and matrix negative read |
| Redis/idempotency | explicit tenant namespace for tenant operations | tenant idempotency suite |
| Mobile cache | tenant/user/resource key plus complete session cleanup | private-query-key and AuthProvider suites |
| White label | exact hostname/JWT tenant; no client tenant selector | tenant runtime/configuration suites |
| Feature flags | authenticated tenant plus fail-closed missing flag | tenant feature guard suite |
| Quotas | tenant/key advisory lock and transactional recount | tenant quota and creation-path suites |

The expected external behavior for an object belonging to another tenant is the existing safe
policy: `404`, `403`, or a domain denial without revealing the object. Returning another tenant's
payload is never acceptable.

## Seed identities

- Tenant A: `solis`, domain `app.solis.local`, existing Solis demonstration catalog.
- Tenant B: `solis-enterprise-b`, domain `enterprise-b.solis.local`, data marked `Enterprise B` or
  `TENANT_B_ONLY` across driver, vehicle, station, charger, tariff, session, reservation, payment,
  notification, support and smart-feature records.

Both domains are local demonstration values. They do not configure public DNS or certificates.

## Operational execution

Database suites require `RUN_DB_TESTS=true` and the local PostgreSQL URL. Financial suites require
`PAYMENTS_MODE=mock`. Stop application/outbox containers while database tests run so a live worker
cannot consume test fixtures; keep PostgreSQL and Redis healthy. Restore the full Compose stack
before health and E2E validation.
