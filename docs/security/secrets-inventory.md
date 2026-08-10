# Secrets inventory

This inventory records logical secrets only. Values and usable examples must never be
committed, logged, returned by endpoints or bundled into frontends.

| Logical secret           | Purpose / consumer                                  | Owner               | Rotation and compromise response                                                                   |
| ------------------------ | --------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`      | Backend/admin access JWTs                           | Identity            | Current + previous key ID/expiry; promote new key, revoke refresh families, investigate audit logs |
| `HISTORY_CURSOR_SECRET`  | Charging-history cursor HMAC                        | Backend             | Short overlap; rotate and let old cursors expire                                                   |
| `PAYMENT_WEBHOOK_SECRET` | Provider webhook HMAC                               | Payments            | Provider-coordinated overlap; disable ingress and reconcile affected transactions                  |
| `SIMULATOR_SECRET`       | Simulator callback authentication                   | Charging            | Short overlap; disable simulator ingress and review synthetic events                               |
| OCPP device credential   | Per-charge-point authentication; Argon2 hash stored | Charging operations | Disable/disconnect identity, replace credential, inspect OCPP/session events                       |
| `CSRF_SECRET`            | Admin double-submit token HMAC                      | Identity            | Key ID + previous expiry; rotate and invalidate affected browser sessions                          |
| `METRICS_AUTH_SECRET`    | Prometheus scrape endpoint bearer credential         | Platform            | Current + previous key ID/expiry; rotate scraper config and revoke the prior value                  |
| Refresh token            | Opaque session credential; Argon2 hash stored       | Identity            | Rotate on refresh; revoke family on reuse/compromise                                               |
| Database credential      | PostgreSQL application/migration access             | Platform            | Revoke role, replace grants, rotate and review data/backup access                                  |
| Redis credential/TLS     | Cache and distributed coordination                  | Platform            | Isolate, rotate and rebuild ephemeral state                                                        |

## Handling rules

- Staging and production accept no default application secret.
- File secrets are development/test only.
- Use at least 32 random bytes for HMAC/JWT keys and never reuse across purposes.
- Previous values require explicit expiry and are rejected at the exact expiry instant.
- Raw shared-secret checks use constant-time comparison.
- Logs may contain a logical name or key ID, never a value.
- Tickets, screenshots, CI artifacts, traces, labels and Outbox payloads are not secret stores.

Deployed secret access must be least-privilege, auditable and separated by environment. The
provider contract is a future managed-secret-store seam, not a claim that environment
injection itself is a managed service.
