# Solis Premium Mobile Experience (Etapa 8)

## Objetivo

A Etapa 8 evolui a experiência do motorista sem substituir Expo Router, React Query,
Zustand, o contrato `api`, o tema multi-brand ou os fluxos entregues nas fases anteriores.
A referência visual orienta hierarquia, contraste e linguagem de energia; dados ausentes no
backend continuam ausentes na interface.

## Design System 2

- `@solis/design-tokens` centraliza cores semânticas de energia, motion, tipografia,
  espaçamento, raios e estados light/dark.
- `EnergyPulse` apresenta progresso energético com alternativa estática quando o sistema
  solicita redução de movimento.
- `MetricTile`, `SectionHeader` e `SolisIdCard` evitam novas implementações locais de cards,
  métricas, cabeçalhos e identidade.
- superfícies azul-marinho são reservadas a energia, veículo principal e identidade; verde
  comunica disponibilidade/impacto positivo e laranja comunica energia solar ou atenção.
- haptics são usados apenas em leitura válida de QR Code e confirmação de encerramento.

## Fluxos preservados

- Home: período, métricas reais, veículo principal, última sessão, estação frequente e ações.
- Estações: busca, filtros, recomendações inteligentes, mapa/lista, clusters, localização,
  rotas, reservas e fallbacks continuam usando as APIs existentes.
- Recarga: validação de QR, código manual, recuperação de sessão, realtime, reconexão,
  previsão, métricas, encerramento e resumo permanecem funcionais.
- Garagem: busca, filtros, ordenação, CRUD, veículo principal e compatibilidade permanecem.
- Perfil: edição, impacto, reservas, notificações, carteira, pagamentos, histórico,
  preferências, suporte e LGPD permanecem acessíveis.

## Mapas

As chaves Google continuam somente na configuração nativa por ambiente em `app.config.ts`.
O JavaScript recebe apenas flags de disponibilidade. Não existe chave hardcoded nem fallback
silencioso do modo `api` para `mock`. Em desenvolvimento sem chave, a interface explicita a
limitação; staging/produção bloqueiam o mapa não configurado e preservam a lista de estações.

## Acessibilidade e desempenho

- alvos interativos mantêm no mínimo 48 dp nas primitives centrais;
- ícones decorativos são removidos da árvore acessível;
- progresso, estado de conexão, métricas e ações possuem rótulos semânticos;
- animações respeitam `reduceMotion` e são encerradas no unmount;
- listas, clustering e queries existentes continuam paginados/memoizados;
- não foi adicionada dependência de UI, animação ou gráficos nesta etapa.

## Validação visual

O catálogo de desenvolvimento permanece disponível apenas em `__DEV__`. A homologação final
de câmera, haptics, mapa e contraste deve ser feita em development build Android/iOS e em
dispositivo físico, com as chaves e permissões do ambiente alvo.
