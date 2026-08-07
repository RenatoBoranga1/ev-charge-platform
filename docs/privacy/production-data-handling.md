# Production data handling

Solis applies data minimization to operational telemetry and background processing. This
document describes technical controls; it is not a declaration of complete LGPD compliance.

## Collection and use

- APIs collect account, vehicle, charging and payment data needed for their explicit product
  purpose and tenant-scoped authorization.
- Logs use structured allowlisted context and `SensitiveDataRedactor`; credentials, tokens,
  cookies, payment secrets, raw Pix payloads and OCPP authorization values are prohibited.
- Metrics use bounded operational labels and never user, session or correlation identifiers.
- Trace attributes describe operations and outcomes, not request bodies or personal data.
- Redis is coordination infrastructure, never the authoritative system of record.

## Access and lifecycle

Production access follows least privilege, tenant isolation and audited administrative roles.
Backups must be encrypted and access-controlled by the selected storage provider. Local dumps
are ignored by Git and are not an acceptable production store.

Database deletion follows `data-retention.md`. Financial ledger and legally relevant records
are excluded from automated cleanup. Account deletion remains a request workflow; it must not
cascade into financial or audit evidence without an approved anonymization/legal process.

## Data-subject and incident readiness

Export, correction and deletion requests require identity verification, tenant scoping and an
audit trail. The current product has account-deletion request state but does not yet automate a
complete legal response workflow. Security incidents must preserve evidence, revoke exposed
secrets, assess affected data and follow the incident runbook without copying sensitive payloads
into tickets or chat.
