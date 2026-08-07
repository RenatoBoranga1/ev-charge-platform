# Runbook: security incident

## Symptoms
Secret exposure, suspicious authentication, cross-tenant access, integrity anomaly, malware/vulnerability alert or sensitive data in logs.

## Impact
Confidentiality, integrity and availability may be affected. Preserve evidence while containing access.

## Checks
Classify affected identities/tenants/data, time window, build digest, secret versions, audit events and indicators of ongoing access.

## Metrics
Inspect auth failures/denials, HTTP errors/rate limits, admin commands, unexpected egress and service/resource anomalies.

## Logs
Preserve immutable structured logs/audit/trace metadata with restricted access. Do not paste secrets or personal payloads into collaboration tools.

## Mitigation
Contain compromised identities/instances, revoke and rotate secrets with the documented overlap rules, block indicators and preserve forensic copies.

## Recovery
Deploy a verified clean digest/configuration, reissue credentials, validate tenant boundaries and monitor for recurrence.

## Validation
Confirm revoked credentials fail, current credentials work, logs remain redacted, audit is intact and no unauthorized persistence remains.

## Escalation
Treat confirmed secret/data/cross-tenant exposure as SEV-1 and invoke legal/privacy assessment without including personal contacts in this repository.

## Post-incident
Use the blameless template, retain evidence per policy, document notification decisions and track corrective controls to closure.
