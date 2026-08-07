# Runbook: payment failures

## Symptoms
Payment failures rise, webhook validation fails, intents remain pending, or wallet/settlement operations return conflicts.

## Impact
Funds may be unavailable or settlement delayed. The priority is preventing duplicate debit/credit, not forcing completion.

## Checks
Inspect intent/ledger state, idempotency key/hash, provider reference masking, webhook event ID/signature time window and gateway availability.

## Metrics
Use `payment_intents_total`, `payment_failures_total`, `payment_webhook_duplicates_total`, wallet reservation failures and reconciliation mismatches.

## Logs
Correlate payment intent and event IDs. Never log PAN/CVV, provider token, full Pix payload, signature or webhook raw body.

## Mitigation
Disable unsafe automatic retries, keep the provider circuit/degradation explicit, and preserve pending state when outcome is unknown.

## Recovery
Reconcile provider state, then apply one idempotent transition and balanced ledger transaction. Never edit balances directly.

## Validation
Verify balanced entries, one processing record per provider event, one wallet effect and safe receipt/reference exposure.

## Escalation
SEV-1 for duplicate/missing money or leaked credentials; otherwise SEV-2 for sustained inability to pay.

## Post-incident
Document affected intents, amount exposure, provider timeline, idempotency evidence and customer-remediation decision.
