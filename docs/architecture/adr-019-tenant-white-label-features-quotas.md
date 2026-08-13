# ADR 019 — Tenant white label, feature flags and quotas

- Status: accepted for Phase 10 Stage 5
- Date: 2026-08-11

## Context

After the Enterprise cross-tenant security gate, Solis needs tenant-owned branding and operational
configuration without weakening the trusted tenant context. Branding must work at runtime, feature
availability must be explicit and quotas must remain correct under concurrent requests.

## Decision

`Tenant` remains the company aggregate. Settings with an independent lifecycle are stored in
`TenantBranding`, `TenantDomain`, `TenantFeatureFlag` and `TenantQuota`; no second Organization model
is introduced. Every lookup and mutation receives the tenant from an authenticated JWT or an exact,
active hostname binding. The API never accepts `tenantId` in these configuration payloads.

The public `GET /v1/tenant-runtime` endpoint exposes only safe presentation data. It resolves the
tenant through the same hostname context used by authentication. Invalid or partial colors, assets
and texts fall back field by field to the Solis identity. Asset URLs must use HTTPS. Admin mutations
use optimistic versions and write tenant-scoped audit records.

The web portal applies the existing semantic design-token layer and overrides only brand-level
tokens. It does not generate tenant-specific stylesheets. Light, dark and system modes continue to
share the same component CSS.

Feature flags are rows keyed by `tenantId + feature`. Missing flags are disabled by default. Domain
controllers declare required features through metadata and a guard; domain code contains no
tenant-name branches.

Quotas are rows keyed by `tenantId + resource`. Creation paths acquire a PostgreSQL transaction
advisory lock derived from tenant and quota key, then recount usage before writing. This prevents
concurrent requests from crossing a configured hard limit. Static, daily and monthly periods are
supported as a foundation; this stage does not implement plans, subscriptions or SaaS billing.

Custom domains are normalized with IDNA, globally unique and accepted only in `ACTIVE` state.
Unknown public hosts fail closed. Activating a domain in the application records the administrative
state only.

## Runtime versus build-time white label

Runtime configuration can change commercial name, semantic colors, logo/symbol/favicon URLs,
default theme, login texts, locale, timezone and support contacts without rebuilding the backend or
web portal.

Native mobile identity remains build-time: Android package name, iOS bundle identifier, store
listing, signed app icons, splash assets, universal/app links and push-notification credentials
cannot be safely changed by this runtime endpoint. Separate branded native binaries require a
controlled build/signing/release pipeline. The current mobile binary may consume runtime content in
a future stage, but its package identity remains Solis.

## Consequences and infrastructure boundary

- Platform Admin and Tenant Admin remain separate principals; this stage adds only Tenant Admin
  configuration permissions.
- Public API and M2M credentials must reuse the existing trusted tenant context in later stages.
- DNS ownership validation, record provisioning, TLS certificates, reverse-proxy routing and trusted
  forwarded-host configuration remain infrastructure responsibilities.
- Shared-schema persistence remains in use; PostgreSQL RLS is not introduced.
- Quota counters based on future Public API, webhook and AI surfaces remain zero until those surfaces
  are implemented with durable usage accounting.
