# TLS and trusted proxy operation

Solis terminates TLS at an approved reverse proxy or load balancer. The Node process does not
implement custom cryptography and should not be exposed directly to the public internet.

## Required deployed configuration

- `REQUIRE_TLS=true`
- `PUBLIC_BASE_URL=https://<canonical-api-host>`
- `TRUST_PROXY_HOPS=<exact number of controlled proxy hops>`
- `COOKIE_SECURE=true`
- explicit HTTPS `CORS_ORIGINS`

Express trusts only the configured hop count. It therefore accepts forwarded protocol and
client-address information only through that topology; never configure a blanket proxy trust.
Insecure requests are redirected with HTTP 308 to `PUBLIC_BASE_URL`, not to the untrusted
`Host` header. HSTS is emitted only in the TLS profile.

The edge must provide modern TLS, WSS support, certificate renewal, HTTP-to-HTTPS handling,
request-size limits and protection against direct backend access. Health probes inside a
trusted network may use the backend port only when the profile deliberately disables TLS.

## Local certificate profile

For device/browser homologation, use a locally trusted development CA (for example, mkcert) at
a local reverse proxy. Keep private keys outside Git and mount them through ignored local paths.
Configure the proxy as the only trusted hop and set `PUBLIC_BASE_URL` to its HTTPS address.
This simulates the transport contract but is not a production certificate service.

## Validation

1. HTTP redirects to the canonical HTTPS origin and ignores a forged Host header.
2. HTTPS requests behind the configured proxy are not redirected.
3. Secure and SameSite cookies are present.
4. HSTS is present only over the deployed TLS path.
5. WebSocket upgrades use WSS and the explicit origin allowlist.
6. A request that bypasses the trusted proxy cannot spoof the original protocol or client IP.
