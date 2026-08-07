# Runbook: OCPP disconnections

## Symptoms
`SolisOcppDisconnectSpike` fires, connected-charge-point gauge falls, or stations become unavailable.

## Impact
Remote commands and telemetry are delayed. A disconnect must never complete an active charging session falsely.

## Checks
Compare charge-point `lastSeenAt`, connection owner/fencing token, Redis lease, network/TLS status and duplicate-connection logs.

## Metrics
Inspect `ocpp_connected_charge_points`, connection/disconnection totals, invalid messages, command failures and Redis latency.

## Logs
Use safe charge-point identity/ID, instance ID, fencing token and reason; never log Basic credentials or idTag.

## Mitigation
Stabilize network/TLS/Redis. Reject or replace duplicate connections only through configured policy and preserve fencing.

## Recovery
Allow secure reconnect, BootNotification and status recovery. Reconcile active sessions from protocol/database state, not assumptions.

## Validation
Verify one active owner, current fencing token, heartbeat/status, monotonic MeterValues and correct active-session state.

## Escalation
SEV-1 for widespread loss or split-brain evidence; SEV-2 for a site/operator cluster.

## Post-incident
Record affected identities, disconnect/reconnect times, ownership transitions, command ambiguity and network findings.
