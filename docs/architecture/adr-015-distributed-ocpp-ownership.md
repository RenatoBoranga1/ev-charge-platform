# ADR-015: distributed OCPP ownership and command routing

- Status: accepted
- Date: 2026-08-07

## Context

An OCPP WebSocket belongs to one process. In a replicated backend, an HTTP command can reach a
different process, a dead owner can leave stale state, and two live sockets for one charge-point
identity can create split brain.

## Decision

Every accepted OCPP connection acquires a Redis lease tied to charge-point identity and backend
instance. Acquisition increments a fencing token that is persisted with connection state. The
owner renews its lease and releases it with compare-and-delete semantics. Duplicate connections
follow the configured `replace` or `reject` policy.

Remote commands are persisted before dispatch. The caller resolves the current owner and publishes
a bounded command envelope to an owner-specific Redis Stream. The receiving instance revalidates
the lease, fencing token, local socket and command deadline before sending OCPP. A correlated result
with bounded TTL carries acceptance or failure back to the caller. Publication alone never means
the charger accepted the command.

PostgreSQL remains authoritative for charging sessions and command history. A disconnect marks
connectivity loss but never falsely completes an active session. Recovery reconciles charger
transactions through OCPP messages and idempotent persistence.

## Consequences

- A stale owner cannot issue a valid command after losing its fencing token.
- Redis unavailability blocks new ownership and distributed commands instead of guessing.
- Instance registry records expose only bounded operational identity and health state.
- Network partitions beyond Redis lease semantics, Redis failover and production load-balancer
  affinity still require staging validation.
- This decision specializes the broader coordination rules in ADR-012.

## Evidence

Tests cover acquisition, renewal, owner death, reconnect, duplicates, fencing, wrong-instance
routing, timeout, redelivery and two backend instances. Local OCPP load evidence records hardware,
duration, frames, errors, latency and resource usage without claiming certified scale.
