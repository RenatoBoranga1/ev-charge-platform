# Solis environment profiles

Backend configuration is centralized in `apps/backend/src/config/environment.ts`.
Validation is synchronous and fail-closed, before NestJS opens a port.

| Profile       | Use                        | Security behavior                                                   |
| ------------- | -------------------------- | ------------------------------------------------------------------- |
| `development` | Local work                 | Explicit localhost defaults, Swagger on, TLS optional               |
| `test`        | Automated tests            | Isolated dependencies, deterministic behavior, quiet logs           |
| `staging`     | Production-like validation | Explicit infrastructure/secrets, HTTPS CORS, TLS and Secure cookies |
| `production`  | Customer workloads         | Deployed controls plus demo/mock restrictions and Swagger off       |

Staging and production require explicit database, Redis and application secrets;
`TRUST_PROXY_HOPS`; HTTPS-only CORS; TLS at the edge; Secure cookies; authenticated OCPP;
and no demo seed. Production payments remain disabled until a real provider is approved.
There is no API-to-mock fallback.

## Configuration catalog

- Identity: `APP_VERSION`, `BUILD_COMMIT`, `BUILD_TIME`, `INSTANCE_ID`.
- Infrastructure: database, Redis, backend and simulator URLs.
- HTTP security: CORS, cookie domain, Secure cookies, TLS, proxy hops, payload limits,
  `RATE_LIMIT_ENABLED` and `HTTP_RATE_LIMIT_PER_MINUTE`.
- Protocols: OCPP authentication, timeouts, duplicate-connection policy,
  `OCPP_MESSAGE_RATE_LIMIT` and `OCPP_REMOTE_COMMAND_RATE_LIMIT`.
- Operations: logging, metrics, tracing, Swagger and graceful shutdown.
- Workers: `OUTBOX_WORKER_ENABLED` starts the worker in the current process, while
  `OUTBOX_WORKER_REQUIRED` makes API readiness require a routable external worker.
  Scheduler, reconciliation, retention and backup have independent flags. Retention has
  per-category periods, dry-run, batch, pause and maximum-batch controls.
- Secrets: provider, current key ID and optional time-bounded previous version.

The checked-in environment examples contain names and local placeholders only. Never copy
them unchanged into a deployed environment.

## Secret sources

`SECRETS_PROVIDER=environment` is the supported deployed source. A managed secret store can
later implement `SecretsProvider` without changing domain consumers.
`SECRETS_PROVIDER=file` is development/test only and requires
`SECRETS_FILE_DIRECTORY`; it is intended for local mounts and tests.

## Deployment checklist

1. Inject environment-specific values; never bake secrets into images.
2. Use distinct staging and production credentials.
3. Set immutable build identity from CI.
4. Start a disposable instance to validate configuration before routing traffic.
5. Verify readiness, version metadata, metrics and log redaction.
6. Enable workers only after dependencies and ownership are ready.
7. Audit configuration changes without recording secret values.

Invalid values, missing deployed secrets, wildcard/local deployed origins, insecure deployed
cookies, demo credentials, file secrets in deployed profiles and unsupported payment modes
are startup errors.

HTTP and OCPP limits are enforced atomically in Redis and include tenant/user or charge-point
identity in their opaque keys. Deployed profiles require rate limiting to stay enabled. If
Redis is unavailable, protected traffic fails closed instead of reverting to a process-local
budget.
