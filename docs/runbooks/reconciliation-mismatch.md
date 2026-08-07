# Runbook: reconciliation mismatch

## Symptoms
`SolisPaymentReconciliationMismatch` fires or reconciliation records remain unresolved.

## Impact
Provider, intent, wallet or ledger state disagree. Automated correction can amplify financial error.

## Checks
Compare immutable provider reference/event IDs, payment intent transitions, ledger entries, wallet reservation and prior reconciliation runs.

## Metrics
Inspect `payment_reconciliation_mismatches`, payment failures, duplicate webhooks and reconciliation job/lock health.

## Logs
Use payment/reconciliation IDs and safe result codes; redact provider payloads and customer data.

## Mitigation
Pause automated corrective actions for the affected scope, prevent duplicate settlement/refund and preserve evidence.

## Recovery
Apply an approved, idempotent compensating transaction through domain services; never mutate posted ledger entries.

## Validation
Confirm provider/intents agree, ledger remains balanced, wallet totals reconcile and audit contains the justification.

## Escalation
Always SEV-1 when monetary totals differ; involve finance operations and the payment owner.

## Post-incident
Record amounts, affected tenants, detection gap, correction transaction IDs and preventive controls.
