# ADR-016: reservations, notifications and customer support

- Status: accepted
- Date: 2026-08-10

## Context

Phase 8 adds three workflows that share user, station and charging data but have different
consistency requirements. A reservation must never double-book a connector. Notifications must
survive process failure without being duplicated. Support must isolate tenants and hide internal
operator notes from drivers.

## Decision

Reservations remain in the modular monolith and use PostgreSQL as the scheduling authority. The
canonical states are `PENDING`, `CONFIRMED`, `ACTIVE`, `COMPLETED`, `CANCELLED`, `EXPIRED` and
`NO_SHOW`. GiST exclusion constraints reject overlapping active intervals for both connector and
driver, including concurrent transactions that passed an earlier availability read. Creation and
cancellation require an idempotency key, lifecycle updates use optimistic locking, and all state
changes write audit and Outbox records in the same transaction.

A charging session may reference one reservation. Session creation validates ownership, tenant,
connector, vehicle and arrival tolerance, then changes the reservation to `ACTIVE` in the same
serializable transaction. Completion changes it to `COMPLETED`; a failed pre-charge flow cancels
the consumed reservation explicitly. A session without a reservation cannot bypass another
driver's active schedule.

Notifications are projections of domain events rather than direct side effects in business
services. The Outbox worker publishes bounded envelopes to Redis Streams. The notification
consumer processes each event transactionally and idempotently, stores the in-app notification,
and creates one delivery record per enabled channel. In-app and local Mailpit email are available;
the `PUSH` channel and preference are persisted but no production push adapter is claimed. Email
delivery has bounded retries and an administrative retry action. Tokens and credentials never
enter notification payloads or logs.

Support tickets use `OPEN`, `IN_PROGRESS`, `WAITING_CUSTOMER`, `RESOLVED` and `CLOSED`, priorities
with explicit first-response and resolution SLA timestamps, public messages, and internal notes.
Driver queries always filter by requester and tenant and exclude internal notes. Administrative
queries require dedicated RBAC permissions and tenant membership. Every mutation is audited and
emits an Outbox event for driver notification.

## Transaction boundaries

- Reservation creation: validation, schedule insert, confirmation, audit and Outbox.
- Reservation-to-charging activation: connector claim, session insert, reservation activation,
  audit and Outbox.
- Charging completion: meter/cost finalization, connector release, reservation completion and
  user totals; financial settlement remains the existing post-transaction policy.
- Notification projection: notification, channel deliveries and processed-event receipt.
- Support mutation: ticket/message, SLA/status update, audit and Outbox.

Redis idempotency improves request replay behavior but is not the only correctness mechanism.
Unique keys, exclusion constraints, serializable transactions and optimistic versions preserve
the invariants when requests race.

## Consequences

- Availability responses are advisory; the database constraint is the final arbiter.
- Future reservations do not mark a connector globally `RESERVED`, so unrelated current usage is
  not blocked. The charging boundary checks the active time window.
- The lifecycle worker uses a distributed lock and conditional updates, allowing multiple backend
  replicas without duplicate expiry/no-show transitions.
- Mailpit proves local SMTP behavior only. Production email, push tokens, provider webhooks and
  unsubscribe compliance require dedicated adapters and operational approval.
- Advanced recurrence, waitlists, pricing penalties, attachments and omnichannel support remain
  outside this phase.

## Evidence

Unit tests cover state transitions and notification templates. PostgreSQL integration tests cover
overlapping concurrent reservations, adjacent windows, cancellation release, duplicate event
materialization, preferences, SLA creation and internal-note visibility. Mobile and admin clients
exercise the same authenticated APIs in `api` mode and retain deterministic adapters in `mock`
mode without silent fallback.
