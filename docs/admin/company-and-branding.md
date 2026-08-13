# Empresa, marca, domínios, features e quotas

Somente operadores com permissões `tenant_*` acessam **Empresa** no portal. `TENANT_ADMIN` recebe
essas permissões; papéis operacionais não recebem acesso implícito.

## Operação segura

- Dados da empresa e suporte são versionados. Conflitos de edição retornam erro e exigem recarga.
- URLs de marca e suporte devem usar HTTPS.
- Cores são validadas por formato e contraste antes da persistência.
- Domínios devem ser informados apenas como hostname, sem protocolo, porta, caminho ou wildcard.
- Um domínio novo começa em `PENDING`. Marcar `ACTIVE` pressupõe que a equipe de infraestrutura já
  validou propriedade, DNS, TLS e roteamento do proxy.
- Flags ausentes são consideradas desabilitadas. Cada alteração gera auditoria.
- Quotas bloqueantes são verificadas novamente dentro da transação de criação.

Nenhuma tela ou endpoint desta área aceita `tenantId`. O tenant é sempre obtido da sessão
administrativa autenticada; no bootstrap visual público ele é obtido do hostname ativo.

## Quotas nesta etapa

Há limites para usuários, operadores, estações, sessões, requisições Public API, webhooks,
exportações e IA. Usuários, operadores, estações e exportações já aplicam o bloqueio concorrente.
Os demais limites tornam-se ativos junto com suas superfícies futuras. Não há cobrança, plano ou
billing SaaS associado a esses valores.

## Limite do white label nativo

Nome, cores, textos e URLs podem ser resolvidos em runtime. Package name Android, bundle identifier
iOS, ícones assinados, splash nativo, app stores, deep links e credenciais push exigem outro binário
e permanecem responsabilidade do pipeline de build/release.
