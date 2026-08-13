# ADR-021: Public API, external webhooks and TypeScript SDK

Status: accepted — 2026-08-13

## Context

Stage 6 established tenant-scoped Service Accounts, OAuth2 Client Credentials,
short-lived M2M tokens and explicit scopes. External integrations now need a
stable API and event delivery without creating a second identity or tenant
resolution mechanism.

## Decision

- Public endpoints live under `/v1/public` and accept only Stage 6 M2M tokens.
- `TenantContext` is derived from the active Service Account credential. Client
  headers, query parameters and bodies never select a tenant.
- Every resource is selected with `tenantId` and the minimum explicit field set.
- Each operation declares a resource scope; remote commands additionally require
  `Idempotency-Key`, an audit record and a transactional Outbox event.
- Redis implements a distributed fail-closed rate limit keyed by tenant and
  Service Account. The principal identifier is also attached to structured
  observability context without becoming a high-cardinality metric label.
- External webhooks consume the existing Redis Streams publication produced by
  the transactional Outbox. No parallel event bus is introduced.
- Endpoint secrets are generated once, stored with AES-256-GCM envelope fields
  and returned only on creation or rotation. Delivery signatures use
  `HMAC-SHA256(timestamp + "." + rawBody)`.
- Deliveries are persistent jobs with leases, timeout, exponential backoff,
  attempt history, dead-letter state and idempotent manual redelivery.
- Destination validation rejects unsafe schemes and local/private literal hosts;
  DNS is checked immediately before delivery to reduce SSRF/rebinding risk.
- `@solis/sdk` is generated from the versioned OpenAPI contract and handles token
  reuse, safe retry rules, pagination and idempotency keys.

## Invariants

1. A client-supplied `tenantId` never authorizes access.
2. Platform Admin and Tenant Admin remain separate from M2M principals.
3. A revoked credential invalidates already-issued tokens on the next request.
4. Financial and charging commands resolve tenant ownership before mutation.
5. Webhook payloads originate from committed Outbox records.
6. Raw credentials, encryption material and webhook response bodies are never
   recorded in application logs or read APIs.

## Operational controls

The deployed environment must supply `WEBHOOK_ENCRYPTION_KEY`, Redis and the
normal Outbox worker. `WEBHOOK_ENCRYPTION_KEY_ID` supports controlled rotation;
the previous key may remain available only for the documented rotation window.
Public API and Webhooks remain disabled per tenant until their feature flags are
enabled. See `docs/admin/public-api-and-webhooks.md` for integration details.

## Consequences and limitations

- The initial contract intentionally exposes a constrained resource subset.
- Webhook delivery is at-least-once; consumers must deduplicate by
  `solis-webhook-id`.
- DNS is revalidated before each attempt, but production deployments should also
  apply egress network policy because application-level DNS validation cannot
  eliminate every resolver-to-connect TOCTOU condition.
- The first SDK is TypeScript/JavaScript. Additional languages wait until the v1
  contract has production usage evidence.
