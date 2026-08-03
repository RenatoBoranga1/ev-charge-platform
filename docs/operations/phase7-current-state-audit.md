# Fase 7 — auditoria do estado atual

Data da auditoria: 2026-08-03  
Branch: `codex/production-readiness-phase7`  
Base: `e46a71e3ad52ba3b6275690489f154c05576bb26`  
Escopo auditado: backend NestJS, portal React/Vite, aplicativo Expo, simulador, PostgreSQL/PostGIS, Redis, OCPP, pagamentos, Docker, CI e documentação operacional.

## Objetivo e método

Este documento registra o estado anterior às mudanças de production readiness. Ele não certifica o Solis para produção. A análise combinou inspeção do código e uma baseline executável sobre volumes Docker novos.

A baseline passou com:

- instalação congelada, lint, typecheck, testes com banco e build dos sete pacotes;
- 79 suites/arquivos e 358 testes locais, sem testes ignorados;
- bundle Android do Expo e build do portal;
- seis serviços Docker saudáveis;
- oito migrations aplicadas e nenhuma migration pendente;
- seed executado com sucesso;
- Playwright com 2/2 cenários;
- E2Es de charging, OCPP, payments e admin.

A contagem local inclui duas duplicações residuais de testes compilados em diretórios `dist` ignorados. Em um checkout limpo, o equivalente é 77 suites e 352 testes. Isso não foi tratado como cobertura adicional.

## Capacidades atuais

### Plataforma e dados

- Monólito modular NestJS com módulos de autenticação, usuários, veículos, estações, charging, pagamentos, administração e health.
- Prisma com PostgreSQL/PostGIS e oito migrations versionadas.
- Soft delete e campos de versão em entidades relevantes.
- Restrição parcial de concorrência de sessão por conector no banco e controle otimista em fluxos críticos.
- Seed idempotente de demonstração condicionado por ambiente.
- Redis via `ioredis`, usado por idempotência HTTP e disponível para coordenação futura.
- Ledger de dupla entrada, intents, wallet, refunds, webhooks deduplicados e conciliação.

### Segurança já presente

- Argon2 para senhas e refresh tokens.
- Access token JWT curto e refresh token rotativo com detecção de reutilização por família.
- Refresh administrativo em cookie `HttpOnly`, CSRF double-submit e access token somente em memória no portal.
- RBAC administrativo por tenant e consultas tenant-scoped.
- Helmet, CSP no backend e headers estáticos no Nginx do portal.
- CORS HTTP configurado por lista explícita; wildcard é rejeitado nessa lista.
- Limite global de payload HTTP e limite específico de payload OCPP.
- Validação DTO, `whitelist` e `forbidNonWhitelisted` globais.
- Auditoria administrativa com redaction de campos sensíveis.
- Arquivo `.env` local ignorado pelo Git.

### Charging, OCPP e realtime

- Porta de domínio `ChargerGateway` preservada, com adaptadores Simulator e OCPP 1.6J.
- OCPP valida identidade, subprotocol, autenticação configurável, payload, frequência, duplicação, idle timeout e unique IDs.
- Persistência de mensagens e transações OCPP com restrições de unicidade.
- Desconexão durante charging produz evento recuperável, sem conclusão falsa.
- Socket.IO autenticado para métricas da sessão do motorista e recuperação inicial do estado autoritativo.
- Reconnect infinito no cliente mobile, seguido de nova assinatura da sessão.

### Operação e entrega

- Docker Compose com PostGIS, Redis, Mailpit, simulador, backend e portal.
- Healthchecks em todos os serviços do Compose.
- CI de pull request e `main` com banco e Redis reais, lint, typecheck, cobertura, build, Playwright e quatro E2Es integrados.
- Imagens base usam versões explícitas, sem a tag literal `latest` no Dockerfile ou Compose.
- Portal usa Nginx sem privilégios no runtime.

## Portas e endpoints operacionais atuais

| Componente | Porta local padrão | Observação |
| --- | ---: | --- |
| PostgreSQL/PostGIS | 5432 | Publicada no host no Compose base; a baseline local usou 15432 por override não versionado. |
| Redis | 6379 | Publicada no host no Compose base; a baseline local usou 16379. |
| Mailpit SMTP/UI | 1025/8025 | Ferramenta apenas local. |
| Backend HTTP | 8000 | Swagger em `/docs` e health em `/health`. |
| OCPP WebSocket | 9000 | Endpoint `/ocpp/:identity`, subprotocol `ocpp1.6`. |
| Simulador HTTP | 8100 | Health e API interna protegida por segredo compartilhado. |
| Admin web | 4173 | Nginx em 8080 dentro do container. |

Endpoints operacionais que ainda não existem: `/health/live`, `/health/ready`, `/version`, `/metrics` e `/v1/admin/operations/*`.

## Estado mantido em memória

| Estado | Local | Risco |
| --- | --- | --- |
| Conexões OCPP ativas | `Ocpp16CentralSystemService.connections` | Somente a instância dona conhece o socket; outra réplica não consegue rotear comandos. |
| CALLs e comandos OCPP pendentes | `pendingCommands`, `pendingStarts`, `pendingStops`, `inboundCalls` | Reinício perde waiters e correlação em memória, ainda que parte do estado esteja persistida. |
| Rooms e emissão Socket.IO | `ChargingRealtimeGateway` | Eventos não atravessam réplicas. |
| Provider de pagamento mock | `MockPaymentGateway.payments` | O estado do provider local desaparece em restart; aceitável somente em mock/teste. |
| Conectores e sessões simuladas | `ChargerSimulator` | Reinício perde simulação; aceitável para ferramenta local. |
| Access token administrativo | Zustand em memória | Escolha segura no browser, mas exige refresh após reload. |
| Timer de conciliação | `PaymentReconciliationJob` | Cada réplica executaria o mesmo job sem lock. |

## Outbox e processamento assíncrono

A Outbox atual garante criação transacional quando o `TransactionClient` é propagado, mas termina na persistência:

- estados disponíveis: `PENDING`, `PUBLISHED`, `FAILED`;
- não existe worker;
- não existe lease, `lockedBy`, `lockedAt` ou `availableAt`;
- não existe backoff, DLQ, consumer group ou recuperação de job abandonado;
- não existe registro genérico de `ProcessedEvent`;
- não há painel ou endpoint operacional;
- não há métrica de backlog ou idade do evento mais antigo.

Consequência: eventos permanecem pendentes indefinidamente e não há evidência de entrega. Esse é um P0 da fase.

## Idempotência e operações críticas

Pontos fortes:

- pagamentos, ledger, wallet, refunds, webhooks e RemoteCommand usam chaves e restrições persistentes;
- webhooks têm unicidade por provider/event ID e hash do payload;
- transições de charging e OCPP usam transações, `updateMany` condicional e versões;
- start/stop de charging e de simulador são repetíveis nos estados suportados.

Gaps:

- `IdempotencyService` genérico armazena lock e resposta apenas no Redis;
- esse serviço não compara hash do payload para todos os escopos;
- perda/eviction do Redis elimina respostas idempotentes de charging e register;
- o lock usa TTL fixo e `DEL` sem token de ownership, portanto um executor lento pode apagar um lock já readquirido;
- RemoteCommand é criado de forma persistente, mas executado síncrona e localmente pelo backend que recebeu a requisição;
- conciliação agendada não possui lock distribuído;
- não há fencing token para jobs críticos.

Não foi identificado retry automático inseguro de cobrança real, e `PAYMENTS_MODE=production` permanece deliberadamente bloqueado.

## Single points of failure

1. A instância backend que mantém cada WebSocket OCPP.
2. O registry OCPP em memória.
3. A instância Socket.IO que publicou a métrica.
4. O timer local de conciliação.
5. A ausência completa de worker da Outbox.
6. Redis único local para idempotência e futura coordenação.
7. PostgreSQL único local, sem política de backup/restore executável.
8. Migrations e seed executados no comando de startup de cada réplica backend.

## Configuração e segredos

### Capacidades

- Há parser central parcial em `apps/backend/src/config/environment.ts`.
- Inteiros, booleanos, enums, CORS e alguns segredos recebem validação.
- `.env.example` documenta a maior parte das variáveis atuais.

### Riscos

- `NODE_ENV` é string livre e não há perfil completo para test/staging/production.
- Em produção, segredos ausentes podem cair em defaults de desenvolvimento cujo comprimento satisfaz a validação.
- `SIMULATOR_SECRET` não passa pela mesma validação forte.
- `OCPP_AUTH_MODE=none`, pagamentos mock, seed demo e senhas demo não são bloqueados de forma central em produção.
- Não há `SecretsProvider`, classificação, key ID ou janela de rotação.
- Compose e CI contêm credenciais fixas explicitamente locais; elas não são segredos reais, mas não podem ser reutilizadas fora de dev/teste.
- Não há detecção de segredos no CI.
- Variáveis públicas Expo/Vite ainda não têm catálogo central compartilhado com o backend.

## Transporte, proxy e web

- O backend não configura `trust proxy`; isso evita confiança indiscriminada, porém falta uma política explícita para proxies autorizados.
- Não há perfil TLS/WSS local, redirect HTTPS ou validação de TLS obrigatório em produção.
- HSTS não está configurado explicitamente no Nginx local e depende do comportamento/default do Helmet no backend.
- O Socket.IO de charging ainda usa `origin: '*'`, diferente do CORS HTTP.
- Cookies administrativos ficam `Secure` apenas quando a string `NODE_ENV` é exatamente `production`.
- Nginx encaminha `X-Forwarded-For` e `X-Forwarded-Proto`, mas não há contrato de proxies confiáveis.
- Swagger não é condicionado por ambiente.

## Health, shutdown e recuperação

- `/health` consulta banco e Redis e retorna 503 quando uma dependência falha.
- Não há distinção entre liveness e readiness.
- Não há estado `draining`, compatibilidade de migration ou health de worker/Outbox/jobs/OCPP registry.
- Nest não chama `enableShutdownHooks()` e não possui coordenador de shutdown.
- Prisma e Redis implementam `OnModuleDestroy`; OCPP fecha sockets e rejeita comandos pendentes; simulador trata SIGINT/SIGTERM.
- Não existe timeout global de drain nem teste de shutdown durante request, Outbox, pagamento ou comando OCPP.

## Logging, correlation e observabilidade

### Capacidades

- Correlation ID é propagado em resposta HTTP e usado em erros, auditoria administrativa, RemoteCommand e OCPP persistido.
- OCPP registra alguns eventos em JSON.
- Exceções 5xx recebem log e resposta padronizada sem stack para o cliente.
- Auditoria administrativa remove campos sensíveis conhecidos.

### Gaps

- O correlation ID externo aceita qualquer caractere até 128 bytes; não há formato restrito.
- Logs Nest ainda são predominantemente texto, com escapes ANSI e campos inconsistentes.
- `ApiExceptionFilter` passa o objeto de erro ao logger padrão sem redactor central.
- Não existe `SafeLogger`/`SensitiveDataRedactor` global.
- Não existem métricas Prometheus, tracing OpenTelemetry, collector, dashboards ou alertas.
- Não existe version endpoint nem identificação de commit/build/instância.
- Não existem SLOs, error budgets ou runbooks.

## Rate limiting e abuso

- `@nestjs/throttler` aplica limite global em memória e limite específico de login administrativo.
- OCPP possui contador por conexão e janela local.
- Não há armazenamento distribuído, normalização segura de IP/proxy, limites separados completos nem métricas de bloqueio.
- Réplicas multiplicam a capacidade efetiva do limite e um restart zera os contadores.

## Banco, migrations e retenção

- As migrations são incrementais e a baseline confirmou schema atualizado em banco vazio.
- Há índices e constraints importantes para charging, pagamentos, ledger, OCPP e tenant isolation.
- Não há configuração central de pool, statement timeout, transaction timeout ou slow query logging seguro.
- O Compose inicia cada backend com `migrate:deploy && seed`; isso não é seguro para várias réplicas.
- Não há gate de upgrade de versão anterior no CI.
- Não existem scripts de backup, checksum, restore isolado ou verificação de invariantes.
- Não existem jobs/políticas de retenção para refresh tokens, MeterValues, mensagens OCPP, Outbox, webhooks, auditoria ou exports.
- Ledger e histórico financeiro não possuem job de exclusão, o que deve ser preservado.

## Containers e supply chain

- O Dockerfile raiz compila backend e simulador na mesma imagem grande e não usa multi-stage runtime.
- O runtime Node executa como root e mantém pnpm/package manager e dependências de desenvolvimento.
- Não há `read_only`, `tmpfs`, capabilities reduzidas ou `no-new-privileges` no Compose.
- O portal usa build multi-stage e Nginx unprivileged, mas a imagem não está fixada por digest.
- Imagens têm tags de versão, porém não digests imutáveis.
- Não há scan de dependência/imagem, secret scan, política de vulnerabilidade, licença, SBOM ou assinatura.
- CI usa actions por tag major, sem pin por SHA.

## Portal, relatórios e realtime administrativo

- Dashboard e mapa usam polling de 30 segundos.
- React Query continua apropriado como cache autoritativo do cliente.
- Export CSV é síncrono, construído no backend e limitado operacionalmente a 10.000 registros.
- Não existe `ReportExportJob`, storage externo/local dedicado, progresso ou expiração.
- Não existe página `/admin/operations` nem permissões `operations.*`.

## Dependências externas e modos degradados

| Dependência | Estado atual | Comportamento de falha |
| --- | --- | --- |
| PostgreSQL/PostGIS | Autoritativo | Backend deixa de ficar saudável; não há pool/circuit policy explícita. |
| Redis | Idempotência e infraestrutura auxiliar | Startup/health falham; não há modo degradado documentado. |
| Charge point OCPP | WebSocket direto | Comando falha ou expira; sessão permanece recuperável em desconexão. |
| Simulador HTTP | Somente dev/teste | Gateway retorna falha; estado é efêmero. |
| Payment gateway | Mock em memória | Produção real bloqueada; não há circuit breaker central. |
| Google Maps | Chaves no build nativo | Mobile possui estado configurável/fallback de região; disponibilidade externa não é observada. |
| Exporter de telemetria | Inexistente | Nenhum impacto atual, mas também nenhuma telemetria. |

## Gaps de recuperação

- Nenhum backup verificável ou restore automatizado.
- Nenhum RPO/RTO técnico documentado.
- Nenhum recovery automático de Outbox abandonada.
- Nenhum lease de ownership OCPP após morte de instância.
- Nenhum replay idempotente genérico para consumers.
- Nenhum fluxo operacional de DLQ.
- Nenhum lock/lease de jobs.
- Nenhum teste controlado de falha de Redis, banco, worker ou exporter.
- Nenhum runbook de rollback, indisponibilidade ou incidente.

## Priorização

### P0 — impedir perda, duplicação ou configuração insegura

1. Validar perfis e falhar fechado em produção, eliminando defaults inseguros.
2. Separar liveness/readiness e implementar draining/shutdown.
3. Criar Outbox worker com lease, retry, backoff, DLQ e processamento idempotente.
4. Criar registry de instâncias e ownership OCPP distribuído com TTL/CAS.
5. Persistir e rotear RemoteCommand à instância owner.
6. Implementar backup e provar restore em banco isolado.

### P1 — tornar falhas detectáveis e operação horizontal segura

1. Logs JSON com redaction e correlation validada.
2. Métricas e tracing sem dados sensíveis.
3. Socket.IO com Redis adapter e CORS explícito.
4. Rate limiting e locks de jobs distribuídos.
5. Version endpoint, dashboards, alertas e SLOs iniciais.
6. Migrations fora do startup de todas as réplicas.

### P2 — hardening e capacidade operacional

1. Runtime Node multi-stage, não root e mínimo.
2. Scans, SBOM, licenças e política de vulnerabilidade no CI.
3. Relatórios assíncronos e storage abstraído.
4. Retenção idempotente com dry-run.
5. Load, failure e chaos tests locais controlados.
6. Portal operacional e runbooks.

## Decisões de preservação

- PostgreSQL permanece fonte autoritativa para domínio, ledger, Outbox e comandos.
- Redis será coordenação/transporte efêmero, nunca fonte primária.
- O modular monolith e a porta `ChargerGateway` serão preservados.
- `SimulatorChargerGateway` continuará disponível para testes locais.
- Realtime não substituirá leituras autoritativas nem removerá polling até haver evidência horizontal.
- Nenhuma integração cloud, adquirente real, Kafka ou Kubernetes será introduzida sem necessidade comprovada.

## Critério para encerrar a fase

Este documento é um snapshot inicial. A Fase 7 só pode ser considerada entregue quando os P0 implementados tiverem testes de concorrência/recuperação, a regressão completa estiver verde, backup tiver restore comprovado, scans e SBOM tiverem evidência, e as limitações remanescentes estiverem explícitas no PR draft.
