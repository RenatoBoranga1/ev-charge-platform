# Runbook: remote command failures

## Symptoms
`SolisOcppCommandFailures` fires or Remote Start/Stop remains queued/sent until timeout.

## Impact
Drivers/operators cannot remotely control a session. Retrying without idempotency can send duplicate commands.

## Checks
Inspect command status/timeout, owning instance, connection fencing token, session state, connector state and routed-command response.

## Metrics
Use `ocpp_commands_total`, `ocpp_command_failures_total`, command duration, connected points and Redis errors.

## Logs
Correlate command ID, session/charge-point ID, requester/owner instance and error code. Exclude authorization values and raw frames.

## Mitigation
Stop automatic retry when outcome is unknown. Restore ownership routing or charger connectivity, then reconcile current state.

## Recovery
Retry only with the same domain idempotency semantics or create a justified new command after proving the prior outcome.

## Validation
Confirm exactly one terminal command/audit outcome, correct session transition and no command delivered to another identity.

## Escalation
SEV-1 for wrong-charger delivery or ambiguous Stop; otherwise SEV-2 when failure rate breaches the alert.

## Post-incident
Record unique IDs, routing owner, timeout, charger response, reconciliation and corrective tests.
