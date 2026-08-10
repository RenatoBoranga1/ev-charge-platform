# Secret rotation runbook

JWT, history cursor, payment webhook, simulator and CSRF secrets support a current key and
one previous key with an absolute ISO-8601 expiry.

## Standard rotation

1. Generate the new value in the approved secret system, outside shell history and tickets.
2. Move old current metadata to `<NAME>_PREVIOUS`, `<NAME>_PREVIOUS_KEY_ID` and the
   shortest safe `<NAME>_PREVIOUS_EXPIRES_AT`.
3. Install the new `<NAME>` and a new `<NAME>_KEY_ID`.
4. Roll out consumers and confirm startup, key-ID visibility and log redaction.
5. Wait only for the protocol's required overlap.
6. Remove previous metadata after expiry and roll out again.
7. Audit logical name, key IDs, times and validation result—never values.

Issuance always uses current. Validation accepts previous only before expiry. Unknown IDs
and expired versions fail closed.

## Protocol notes

- JWT overlap must not exceed access-token TTL; revoke refresh families after compromise.
- History cursors may expire quickly; clients recover by restarting pagination.
- Payment webhook rotation is provider-coordinated and followed by reconciliation.
- Simulator credentials are valid only where simulator callbacks are permitted.
- Metrics bearer rotation must update the scraper before the previous version expires; a failed
  scrape must never cause the endpoint to accept an unknown or expired credential.
- CSRF tokens expose a key ID and signature, never the secret. Refresh cookies contain opaque,
  rotating tokens; emergency response includes session revocation.
- OCPP credentials are per device and Argon2-hashed. Disable/disconnect before replacement.
  Dual-device credentials need an explicit schema/workflow and are not silently emulated.

## Emergency revocation

1. Block affected ingress or identity.
2. Promote a new current key with no previous version.
3. Revoke sessions and disconnect affected OCPP identities.
4. Roll all instances so no stale process retains old configuration.
5. Reconcile payments/sessions, inspect audit and preserve evidence.
6. Verify old, expired and unknown keys fail.

Tests cover current, valid previous, exact expiry, unknown, tampered and revoked credentials.
CI scanning and log-redaction checks are release gates; a canary secret in logs, traces or
responses is a release blocker.
