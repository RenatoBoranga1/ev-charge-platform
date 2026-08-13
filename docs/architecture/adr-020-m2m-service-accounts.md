# ADR-020: Service Accounts M2M tenant-scoped

## Status

Aceito na Fase 10, Etapa 6.

## Contexto

A futura Public API precisa autenticar sistemas sem transformar integrações em usuários humanos, sem aceitar um `tenantId` livre do consumidor e sem criar uma segunda forma de resolver tenant. Credenciais também precisam suportar rotação, coexistência controlada, expiração e revogação individual.

## Decisão

O fluxo confiável é sempre:

`clientId -> ServiceAccountCredential -> ServiceAccount -> Tenant -> Scopes -> TenantContext`

- `ServiceAccount` pertence a um único tenant e possui os estados `ACTIVE`, `DISABLED` e `REVOKED`.
- credenciais são entidades separadas, com `clientId` globalmente único, expiração, revogação e relação opcional com a credencial anterior;
- o formato é `solis_client_<base64url aleatório>` e `solis_secret_<base64url aleatório>`. O formato não codifica tenant ou metadados;
- o secret usa `randomBytes` criptograficamente seguro, é derivado com Argon2id e somente o hash é persistido;
- o valor bruto é retornado apenas pela criação/rotação e nunca por endpoints de leitura, auditoria ou logs;
- o endpoint `/v1/m2m/token` segue Client Credentials, sem introduzir um servidor OAuth genérico;
- o access token M2M dura 300 segundos por padrão e declara apenas `sub`, `credentialId`, `principalType`, `tenantId`, scopes, `iat` e `exp`;
- `USER`, `ADMIN` e `SERVICE_ACCOUNT` são principais explicitamente distintos. Guards humanos e administrativos rejeitam M2M;
- o `M2MScopeGuard` consulta a credencial e a Service Account no banco em cada chamada. Logo, revogação, desativação, expiração ou remoção de scope invalida imediatamente inclusive tokens emitidos;
- os scopes tipados iniciais cobrem somente leituras que têm uso arquitetural nesta fundação: estações, sessões, reservas e relatórios;
- um pedido de token pode estreitar scopes, nunca ampliá-los;
- o endpoint de token reutiliza o rate limiter distribuído e responde genericamente a todas as falhas de credencial.

## Administração e auditoria

Somente o contexto da sessão Admin determina o tenant dos endpoints `/v1/admin/integrations/service-accounts`. As permissões são separadas para leitura, gestão e rotação. Criação, atualização, mudança de scopes/status, rotação e revogação usam a auditoria existente; secret, hash e token são excluídos.

## Consequências

A consulta online acrescenta um acesso ao PostgreSQL por chamada M2M, escolhido em favor da revogação imediata. Cache distribuído pode ser avaliado no futuro somente se mantiver invalidação segura e fail-closed. A Public API futura deve reutilizar `M2MScopeGuard`, `RequireM2MScopes` e o mesmo `TenantContext`; API keys paralelas e tenant em body/query/header são proibidos.

Esta etapa expõe apenas endpoints de prova internos em `/v1/m2m/resources`; não constitui a Public API completa.
