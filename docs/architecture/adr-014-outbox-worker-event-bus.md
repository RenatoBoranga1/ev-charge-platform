# ADR-014: transactional Outbox worker and event bus

- Status: accepted
- Date: 2026-08-07

## Context

Publishing an event directly after a database commit creates a loss window, while publishing
before commit can expose a state that never became durable. Multiple replicas also create duplicate
delivery, retry races and poison messages.

## Decision

Domain state and `OutboxEvent` are written in the same PostgreSQL transaction. A dedicated worker
claims bounded batches with leases, publishes versioned envelopes through the `EventBus` port and
marks events published only after acknowledgement. Development can use an in-memory adapter; the
distributed adapter uses a bounded Redis Stream.

Retries use capped exponential backoff. Exhausted events enter `DEAD_LETTER`. Administrative retry
and discard operations require tenant-scoped RBAC, justification, idempotency keys and audit logs.
Consumers record `(consumerName, eventId)` with a payload hash in the same transaction as their
projection. Replays return the stored result; a different payload for the same event fails closed.

## Consequences

- Delivery is at least once; consumer idempotency is mandatory.
- PostgreSQL remains the source of truth and Redis Stream loss cannot erase an unacknowledged
  Outbox row.
- Outbox age, pending count, failures and DLQ size become operational signals with runbooks.
- Redis is not a long-term event archive. A future broker can implement `EventBus` without changing
  domain transactions or consumers.
- Manual retries can repeat external effects only when an integration violates the idempotent
  consumer contract; therefore provider calls must retain their own idempotency keys.

## Evidence

Database-enabled tests cover atomic writes, claiming, lease expiry, crash recovery, backoff, DLQ,
duplicate delivery, payload conflict and concurrent admin retry. The resilience flow stops and
restarts the worker and validates backlog recovery.
