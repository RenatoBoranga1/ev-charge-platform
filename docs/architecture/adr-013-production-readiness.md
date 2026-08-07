# ADR-013: production-readiness foundation

- Status: accepted
- Date: 2026-08-07

## Context

Solis already had complete local vertical slices, but production operation requires explicit
configuration, repeatable recovery, horizontal coordination and evidence. A passing feature test
alone does not prove that an instance can drain, a secret can rotate, an event can survive a crash
or a backup can be restored.

## Decision

The modular monolith remains the deployment boundary. PostgreSQL is the authoritative business
store; Redis is an ephemeral coordination substrate. Runtime profiles validate secrets, TLS,
CORS, cookies, proxy trust, schedulers and provider modes at startup. Health is split into live,
ready and detailed probes. Structured redacted logs, bounded Prometheus metrics and optional OTLP
traces use the same correlation context.

Containers run as non-root with read-only filesystems, dropped capabilities and pinned images.
Migrations are a separate one-shot operation. CI creates immutable release evidence, scans source,
dependencies, containers and secrets, and emits an SBOM. Production promotion remains manual and
provider-neutral.

Reports are durable jobs. Metadata and authorization live in PostgreSQL, a distributed lock owns
processing, and a storage port isolates the current local filesystem implementation from a future
object store. CSV rows are appended in bounded batches and files expire.

## Consequences

- Local Compose simulates operational contracts but is not a managed production platform.
- Redis loss makes protected coordination fail closed while PostgreSQL retains business truth.
- Filesystem report storage is suitable only for a single shared persistent volume; production
  multi-node deployment requires an object-store adapter before enabling exports.
- Backup metadata and restore evidence are produced by isolated pipelines and are intentionally
  not executable from the browser.
- Payment production mode remains blocked until a real provider and its controls are approved.
- A draft release may not be called production-ready while any mandatory regression or recovery
  evidence is missing.

## Evidence

Environment, health, logging, redaction, lock, Outbox, OCPP, report, retention and recovery tests
are versioned with the code. Operations, security, load and resilience workflows preserve their
artifacts. Runbooks, SLOs and deployment/rollback procedures define the human operational layer.
