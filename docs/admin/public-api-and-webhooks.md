# Public API and external webhooks

## Authentication

Create a Service Account in **Integrations**, assign only the required scopes and
create a credential. The `client_secret` is shown once. Exchange it at
`POST /v1/m2m/token` using `client_credentials`, then call `/v1/public/*` with the
returned Bearer token. Do not send `tenantId`: tenant ownership comes from the
credential.

The versioned OpenAPI contract is in
`packages/sdk-typescript/openapi/public-api-v1.json`. The TypeScript client lives
in `packages/sdk-typescript` and documents pagination, retry and idempotency.

## Webhook verification

For every delivery Solis sends:

- `solis-webhook-id`: stable delivery identifier;
- `solis-webhook-timestamp`: Unix timestamp;
- `solis-webhook-signature`: `v1=<hex HMAC-SHA256>`.

Compute HMAC over `<timestamp>.<raw request body>` using the one-time endpoint
secret, compare signatures in constant time and reject timestamps outside the
consumer replay window. Return any 2xx response only after the event is durably
accepted. Deduplicate with `solis-webhook-id` because delivery is at-least-once.

## Delivery lifecycle

Failed or timed-out calls are retried with bounded exponential backoff. Every
attempt stores status, duration and a bounded error code, never response content.
After the configured maximum attempts the delivery moves to `DEAD_LETTER`.
Authorized operators can inspect history and request an idempotent redelivery.
Rotating a secret immediately changes the signing key for subsequent attempts.

## Security and operations

- Production/staging webhook URLs must use HTTPS.
- Credentials in URLs, fragments, localhost and private IP literals are rejected.
- DNS is validated immediately before sending; enforce outbound network policy in
  production as an additional control.
- Never put Service Account secrets or webhook secrets in tickets, source control
  or logs.
- Monitor `public_api_requests_total`, `public_api_rate_limit_hits_total`,
  `webhook_deliveries_total`, `webhook_delivery_duration_seconds` and DLQ depth.
- Use correlation/request IDs when investigating an integration failure.
