# Observability

Solis exposes structured logs, Prometheus-compatible metrics and OpenTelemetry traces. Telemetry is operational evidence, not a source of domain truth, and exporter failure must never change a charging or payment outcome.

## Structured logs

`SafeLogger` writes one JSON object per line with build and runtime identity plus the active correlation and trace context. Request completion logs include the declared route, status, duration and result. Domain logs may add tenant, operator, charging-session, charge-point, payment-intent and command identifiers when they are needed for investigation.

`SensitiveDataRedactor` removes sensitive keys recursively and sanitizes secrets embedded in strings. Passwords, authorization headers, cookies, access or refresh tokens, payment credentials, webhook signatures, OCPP credentials, complete Pix payloads and arbitrary raw payloads must never be logged. Adding a new integration requires redaction tests before its logs are accepted.

Incoming `x-correlation-id` values are accepted only when they match the bounded public format. Missing or invalid values are replaced. The response returns the effective ID. Correlation IDs are diagnostic data and never authorize access.

## Metrics endpoint

`GET /metrics` uses Prometheus text format. It returns `404` when metrics are disabled or their credential is unavailable, and `401` unless the request carries the active bearer value from `METRICS_AUTH_SECRET`. The previous secret is accepted only during its configured rotation window.

Prometheus configuration must inject the bearer credential from an approved secret source. Do not put it in repository files, dashboard definitions, command history or screenshots. Scrape only through a private network path or authenticated proxy.

All duration and latency histograms use seconds. Event-loop delay, pending age and process uptime use seconds. Connection, session, queue and reconciliation gauges are instantaneous counts. Metrics ending in `_total` are monotonic counters.

Labels are schema-validated and bounded to 128 characters. HTTP metrics use the declared Express route, never the complete URL. OCPP actions and result dimensions use finite vocabularies. User, tenant, session, correlation, payment-intent and charge-point identifiers are forbidden as metric labels.

The registry defines the Phase 7 technical and domain catalog. A metric is operational only after its owning workflow records it and a test demonstrates the success and failure paths; mere presence in `/metrics` is not evidence that a domain signal is wired.

## Tracing

Tracing is disabled by default. Configure:

- `TRACING_ENABLED=true` to initialize the SDK;
- `TRACING_SAMPLE_RATIO` from `0` to `1` (default `0.1`);
- `OTEL_SERVICE_NAME` (default `solis-backend`);
- `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` for OTLP/HTTP export.

Staging and production require an HTTPS OTLP endpoint whenever tracing is enabled. Development may use the console exporter for local diagnostics. Tests keep tracing disabled unless a test explicitly supplies a controlled tracer.

Node auto-instrumentation provides the HTTP/NestJS and supported infrastructure spans. Explicit domain spans use `OperationTracer`, a small boundary that propagates trace and span IDs into structured logs, records status, and emits only the error type. Attributes must use bounded operational fields; payloads, credentials and personal data are prohibited.

The initial explicit span is `ocpp.command.send`. Outbox, charging, payments, reconciliation and administrative spans are added with their owning Phase 7 workflow so span lifecycle and transaction boundaries can be tested together.

SDK startup or exporter shutdown failures are isolated from domain processing. A telemetry outage may reduce visibility and should alert operators, but must not duplicate, cancel or falsely complete business operations.

## Current instrumentation

- HTTP request count, error count and duration by method, declared route and status class;
- process uptime and event-loop delay;
- Redis ping count, errors and latency;
- OCPP connections, disconnections, frames, commands, command failures and duration;
- automatic Node/NestJS instrumentation when tracing is enabled;
- explicit OCPP remote-command trace context.

Database pool/query, charging, payment, Outbox and administrative metric definitions are intentionally wired in their owning implementation blocks. Until those blocks land, dashboards must not infer zero activity from an unpopulated metric.

## Local verification

1. Start the basic stack and wait for `/health/ready`.
2. Verify an unauthenticated `/metrics` request receives `401`.
3. Scrape with the configured local bearer value and verify Prometheus text with no dynamic URL or identifier labels.
4. Generate HTTP, Redis and OCPP activity and confirm their counters increase.
5. With tracing explicitly enabled, point export at a disposable collector and correlate `traceId`, `spanId` and `correlationId` in logs.
6. Stop the collector and verify domain requests continue while the telemetry failure is observable.

Do not enable verbose telemetry or a console exporter in a deployed profile. Retention, access and export destinations must follow the production-data handling policy.

## Local observability profile

Prepare the ignored Prometheus configuration and start the optional profile:

```powershell
$env:METRICS_AUTH_SECRET="a-local-secret-with-at-least-16-characters"
pnpm observability:prepare
docker compose --profile observability up --build -d
```

The basic profile remains PostgreSQL/PostGIS, Redis, Mailpit, backend, Outbox worker, simulator and admin web. The `observability` profile adds:

- Prometheus on `http://localhost:9090` with seven-day local retention;
- Grafana on `http://localhost:3000`, authenticated with `GRAFANA_ADMIN_USER` and `GRAFANA_ADMIN_PASSWORD`;
- OpenTelemetry Collector OTLP/gRPC on `4317` and OTLP/HTTP on `4318`.

Set `TRACING_ENABLED=true` before startup to send backend and worker traces to the local collector. The collector debug exporter is for local validation only. A deployed environment must use a protected HTTPS collector endpoint and an approved storage/export destination.

Prometheus scrapes the API and the dedicated authenticated Outbox worker endpoint on the private Compose network. The scrape credential is rendered into `.local/observability/prometheus.yml`, which is ignored by Git. It never appears in the versioned template or command output.

Grafana provisions four read-only dashboards: overview, charging/OCPP, payments, and Outbox/infrastructure. Prometheus evaluates the versioned alert rules. The local profile intentionally has no Alertmanager or notification recipient; production notification routing remains environment-specific and must be verified before relying on paging.

Validate the configuration with:

```powershell
docker compose --profile observability config --quiet
docker compose --profile observability exec prometheus /bin/promtool check rules /etc/prometheus/rules/solis.yml
```

The initial SLI definitions and error-budget policy are in `docs/operations/slos.md`.
