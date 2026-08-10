# Relatórios administrativos

O fluxo principal exporta sessões de recarga por jobs assíncronos em CSV UTF-8. A criação exige `reports.export`; listagem e download exigem `reports.read`. Todas as operações são filtradas pelo tenant do operador.

Endpoints:

- `POST /v1/admin/operations/report-jobs` cria o job e registra filtros;
- `GET /v1/admin/operations/report-jobs` lista jobs do tenant;
- `GET /v1/admin/operations/report-jobs/:id` recupera progresso e estado;
- `POST /v1/admin/operations/report-jobs/:id/cancel` cancela trabalho pendente;
- `GET /v1/admin/operations/report-jobs/:id/download` revalida autorização e entrega o arquivo concluído.

O backend consulta e grava em lotes configuráveis, sem montar todo o dataset na memória. Metadados ficam no PostgreSQL; o arquivo local fica fora do bundle e do Git, expira automaticamente e nunca tem sua referência interna exposta pela API. Criação, cancelamento e download entram na auditoria com correlation ID.

O endpoint síncrono `/v1/admin/reports/charging-sessions.csv` permanece apenas para compatibilidade temporária com clientes da Fase 6 e mantém o limite de 10.000 linhas. Novos clientes devem usar jobs. A remoção do legado exige uma mudança de contrato anunciada.

Detalhes de recuperação, storage e limites estão em `docs/operations/asynchronous-reports.md` e ADR-013.
