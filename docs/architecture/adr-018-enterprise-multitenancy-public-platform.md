# ADR 018 — Enterprise multitenancy and public-platform foundation

- Status: accepted for Phase 10 Checkpoint 1
- Date: 2026-08-11

## Context

Solis is a shared-schema modular monolith. Tenant isolation was already enforced in most
application queries, but tenant resolution for login depended on the default development tenant,
some high-risk aggregates derived tenant indirectly, payment webhooks were ingested before tenant
correlation, and private mobile caches used generic keys.

The first Phase 10 checkpoint must prove isolation before any Public API, SDK or external webhook
surface is added.

## Decision

`Tenant` remains the company aggregate. It now owns lifecycle, locale, timezone, currency and
bounded JSON configuration for institutional settings, features, quotas, support and metadata.
Custom domains have their own `TenantDomain` lifecycle because verification and activation are
independent concerns.

HTTP tenant resolution is fail-closed and based on an active exact hostname mapping. The resolved
context is trusted; a client-supplied `tenantId` is not. Localhost and container hostnames may use
the configured default tenant only in development/test, and that binding is explicitly marked as a
fallback. Auth registration, login and refresh consume this context. JWTs on strict custom domains
must match the resolved tenant, and suspended/deleted tenants cannot authenticate.

`ChargingSession`, `OcppTransaction` and `OcppMessage` now persist tenant explicitly. The migration
uses expand, backfill and validation before adding check constraints, tenant-aware indexes,
hierarchy keys and composite foreign keys. This protects the complete user/vehicle/station/charge
point/EVSE/connector/tariff graph in PostgreSQL, not only in application memory. Compatibility
indexes are retained during the rolling window.

OCPP identity remains globally unique. Connection acceptance resolves the charge point and active
tenant; every persisted message and transaction carries that tenant. Database constraints and a
trigger reject tenant labels inconsistent with charge-point ownership. Disconnection remains a
recoverable operational state and does not falsely complete a session.

Raw payment webhook ingestion remains globally idempotent by provider event ID and may initially
have no tenant. Before processing, the provider reference must correlate to exactly one internal
payment intent. The event stores the correlated tenant and timestamp. No wallet or ledger effect is
allowed until that correlation is present and revalidated; ambiguity or a changed correlation is
sent to manual review.

Redis keys are classified by ownership. Charging, reservation and registration idempotency scopes
use `tenant:{tenantId}:...`. Globally unique OCPP identities and platform-internal coordination
remain global where that is the intended invariant.

Private mobile query keys include tenant, user and resource. Logout/account switching cancels
requests, clears React Query, resets charging/preferences stores, clears persisted user settings and
then removes secure credentials.

## Consequences

- Same normalized email is supported in different tenants.
- Unknown public hostnames do not fall back to another company.
- Existing Phase 9 rows are backfilled without dropping columns, tables or legacy indexes.
- PostgreSQL RLS is deliberately not introduced in this phase. It may be evaluated later as
  defense-in-depth, but application authorization and relational constraints remain mandatory.
- Platform administration must use a distinct principal model and must never imply a blanket
  tenant-data bypass.
- White label, Public API, M2M credentials, external webhooks, SDK and integrations remain blocked
  until the Enterprise cross-tenant gate is reviewed as green.

## Infrastructure boundary and limitations

DNS ownership, TLS certificate issuance, reverse-proxy host validation and forwarded-host trust are
infrastructure responsibilities. Only trusted proxies may supply forwarded host information.
Production must not enable the development fallback. The current JSON configuration fields are a
foundation; settings with independent lifecycle or high query volume must move to dedicated models.

The shared-schema design does not provide physical tenant separation. Backups, privileged database
access, exports and incident tooling must therefore preserve tenant-aware operational controls.

