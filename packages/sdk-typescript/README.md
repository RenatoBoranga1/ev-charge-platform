# Solis TypeScript SDK

Cliente tenant-safe para a Public API v1. Ele autentica via OAuth2 Client Credentials,
renova o token, pagina por cursor e só repete operações de escrita quando há
`Idempotency-Key` explícita.

```ts
import { SolisClient } from '@solis/sdk';

const solis = new SolisClient({
  baseUrl: process.env.SOLIS_API_URL!,
  clientId: process.env.SOLIS_CLIENT_ID!,
  clientSecret: process.env.SOLIS_CLIENT_SECRET!,
});

for await (const station of solis.iterateStations()) {
  console.log(station.name);
}
```

Não há parâmetro `tenantId`: o contexto é sempre derivado da Service Account.
Execute `pnpm generate` após alterar `openapi/public-api-v1.json`.
