# ADR-012: distributed runtime coordination

- Status: accepted
- Date: 2026-08-07

## Context

The modular monolith must run more than one backend instance without duplicating scheduled
work, losing charging events, routing an OCPP command to the wrong process or applying
independent rate limits per replica. PostgreSQL remains the source of truth and Redis is the
coordination substrate; this phase does not introduce another deployable service or broker.

## Decision

Charging realtime events are published through Redis Pub/Sub in bounded, versioned envelopes.
Subscribers join tenant, user and session rooms. Reconnection always reads the authoritative
session snapshot from PostgreSQL, and the mobile client retains its authenticated metrics
polling fallback if the socket transport is interrupted.

OCPP connections acquire a lease with a monotonically increasing fencing token. Instance
heartbeats expose `READY`, `DRAINING` and `UNHEALTHY` states. Remote commands are sent through
an owner-specific Redis Stream, revalidated against the current lease before socket delivery,
and completed through a correlated result key with a bounded TTL.

Critical scheduled work uses `DistributedLockService`. Locks have a unique owner, TTL,
heartbeat renewal, ownership assertions and compare-and-delete release. A fencing token is
issued for each acquisition. Payment reconciliation asserts lease ownership before each item
and again immediately before persistence, so an expired worker stops instead of continuing
speculatively.

HTTP and OCPP traffic use an atomic Redis rate limiter based on Redis server time. Keys are
SHA-256 digests of normalized scope, IP, tenant, user or charge-point identity and do not
expose those values. Authentication, charging, payments, webhooks, administrative reports,
OCPP messages and OCPP remote commands have explicit central policies. Redis unavailability
fails closed for protected operations.

Metrics use bounded labels for lock acquisition, lock loss and rate-limit decisions. Logs are
structured, correlated and redacted; raw authorization tokens, secrets and rate-limit identity
material are not logged.

## Consequences

- Horizontal replicas share realtime delivery, command routing, job ownership and traffic budgets.
- Redis is an explicit runtime dependency for distributed coordination; health and readiness
  expose its availability.
- PostgreSQL remains authoritative, so reconnect and recovery do not depend on Pub/Sub history.
- The current local environment runs one Redis instance. Redis Cluster/Sentinel failover and
  network-partition drills remain production deployment validation work.
- Administrative dashboards still use bounded polling; charging realtime is distributed.
- Fencing tokens are not stored in payment reconciliation rows. Safety currently depends on
  ownership assertions around persistence plus database idempotency and transaction guards.
- A future external broker can replace Redis Streams behind the existing event and gateway ports.

## Evidence

- Unit tests cover lock acquisition, renewal, ownership loss, safe release and fail-closed behavior.
- Integration tests prove two service instances share one atomic rate-limit budget.
- OCPP tests cover cross-instance ownership, command routing, redelivery, timeout and shared limits.
- Realtime tests cover cross-instance publication, envelope validation, backpressure and recovery.
- The backend suite runs database-enabled with coverage thresholds enforced.
