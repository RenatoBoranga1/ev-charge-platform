# ADR-017 — Recursos inteligentes determinísticos e assistente restrito

## Status

Aceito em 2026-08-11.

## Contexto

A Fase 9 precisa recomendar estações e prever recargas sem prometer uma precisão que os dados atuais não sustentam. Também precisa preparar um assistente interno sem permitir acesso livre ao banco, pagamentos, OCPP ou segredos, e sem tornar um provedor externo obrigatório para desenvolvimento e testes.

## Decisão

- O módulo `smart-features` permanece dentro do monólito modular NestJS.
- O ranking aplica primeiro filtros de tenant, estação, conector e compatibilidade. Depois normaliza distância, disponibilidade, preço, potência efetiva, fila e preferência, com pesos versionados em `rules-v1`.
- Cada resultado contém pontuação, componentes e explicações factuais. Empates são resolvidos por distância e ID para garantir determinismo.
- A previsão respeita os limites físicos do veículo e conector, aplica eficiência/taper documentados e sempre devolve intervalo e nível de confiança. Telemetria tem precedência sobre histórico; a ausência de ambos amplia o intervalo.
- Preferências explícitas permanecem separadas das inferências de histórico. O motorista pode desativar a personalização; neste caso, o histórico não participa do ranking.
- O assistente usa somente uma lista fixa de ferramentas de domínio. Ele não recebe SQL, não acessa Prisma diretamente e não executa pagamentos ou comandos de carregador.
- `AiProvider` é uma porta. Esta fase entrega apenas `mock` local/teste e `disabled`; `mock` é rejeitado em staging/produção.
- Logs e métricas não contêm prompts, coordenadas, IDs de usuário ou segredos. Métricas usam dimensões limitadas.
- Eventos de recomendação e snapshots de previsão persistem somente o necessário para avaliação e reconciliação.

## Pesos de `rules-v1`

| Sinal | Peso |
| --- | ---: |
| Distância | 25% |
| Disponibilidade | 25% |
| Preço | 20% |
| Potência efetiva | 15% |
| Fila | 10% |
| Preferência | 5% |

## Consequências

- O comportamento é reproduzível, explicável e testável sem rede externa.
- Alterações de pesos exigem nova versão, comparação contra dados históricos e documentação.
- Os resultados são auxílio à decisão, não garantia de disponibilidade, duração ou custo.
- Um futuro adaptador externo deve implementar timeout, orçamento, redaction, avaliação, rate limit e aprovação de segurança antes de ser habilitado.

## Privacidade e retenção

- Recomendações persistem IDs técnicos, scores e feedback, nunca o texto do assistente ou localização consultada.
- Inferências são recalculadas a partir de sessões do próprio usuário e tenant.
- Exclusão/anonimização deve incluir as duas tabelas da Fase 9 na política de retenção antes do uso em produção.
