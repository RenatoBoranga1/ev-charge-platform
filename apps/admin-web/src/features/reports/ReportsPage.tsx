import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdminSession } from '../../auth/session-store';
import { DataTable, type DataColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { ErrorState, LoadingState } from '../../components/States';
import { adminRequest, downloadAdminReport } from '../../services/api';
import { adminReportKeys } from '../../services/query-keys';
import { formatDateTime, truncateId } from '../../utils/format';

interface ReportJob {
  completedAt: string | null;
  createdAt: string;
  errorCode: string | null;
  expiresAt: string;
  format: string;
  id: string;
  progress: number;
  reportType: string;
  rowCount: number;
  status: string;
}

interface ReportPage {
  data: ReportJob[];
  nextCursor: string | null;
}

const columns: DataColumn<ReportJob>[] = [
  {
    cell: (row) => (
      <>
        <strong>{truncateId(row.id)}</strong>
        <small className="cell-subtitle">{formatDateTime(row.createdAt)}</small>
      </>
    ),
    header: 'Solicitação',
    key: 'id',
  },
  { cell: (row) => row.reportType.replaceAll('_', ' '), header: 'Relatório', key: 'type' },
  { cell: (row) => <StatusBadge status={row.status} />, header: 'Estado', key: 'status' },
  { cell: (row) => `${row.progress}%`, header: 'Progresso', key: 'progress' },
  { cell: (row) => row.rowCount.toLocaleString('pt-BR'), header: 'Linhas', key: 'rows' },
  { cell: (row) => formatDateTime(row.completedAt), header: 'Conclusão', key: 'completed' },
];

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryFn: ({ signal }) =>
      adminRequest<ReportPage>('/v1/admin/operations/report-jobs', { signal }),
    queryKey: adminReportKeys.all(tenantId),
    refetchInterval: (state) =>
      state.state.data?.data.some((job) => ['QUEUED', 'PROCESSING'].includes(job.status))
        ? 2_000
        : 15_000,
  });
  const create = useMutation({
    mutationFn: () =>
      adminRequest<ReportJob>('/v1/admin/operations/report-jobs', {
        body: JSON.stringify({ filters: {}, format: 'CSV', reportType: 'CHARGING_SESSIONS' }),
        method: 'POST',
      }),
    onSuccess: async () =>
      queryClient.invalidateQueries({ queryKey: adminReportKeys.all(tenantId) }),
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      adminRequest<ReportJob>('/v1/admin/operations/report-jobs/' + id + '/cancel', {
        method: 'POST',
      }),
    onSuccess: async () =>
      queryClient.invalidateQueries({ queryKey: adminReportKeys.all(tenantId) }),
  });
  const download = useMutation({
    mutationFn: async (job: ReportJob) => ({
      blob: await downloadAdminReport('/v1/admin/operations/report-jobs/' + job.id + '/download'),
      job,
    }),
    onSuccess: ({ blob, job }) => saveBlob(blob, 'solis-charging-sessions-' + job.id + '.csv'),
  });

  if (query.isPending) return <LoadingState label="Carregando relatórios" />;
  if (query.isError)
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;

  return (
    <div className="page">
      <PageHeader
        actions={
          <button
            className="button button-primary"
            disabled={create.isPending}
            onClick={() => create.mutate()}
            type="button"
          >
            {create.isPending ? 'Enfileirando…' : 'Novo CSV'}
          </button>
        }
        subtitle="Arquivos são gerados em lotes, isolados por tenant, expiram automaticamente e nunca são montados integralmente em memória."
        title="Relatórios assíncronos"
      />
      {create.isError || cancel.isError || download.isError ? (
        <p className="form-error" role="alert">
          {create.error?.message ?? cancel.error?.message ?? download.error?.message}
        </p>
      ) : null}
      {query.data.data.length > 0 ? (
        <>
          <DataTable
            caption="Jobs de exportação"
            columns={[
              ...columns,
              {
                cell: (row) =>
                  row.status === 'COMPLETED' ? (
                    <button
                      className="button button-small"
                      disabled={download.isPending}
                      onClick={() => download.mutate(row)}
                      type="button"
                    >
                      Baixar
                    </button>
                  ) : ['QUEUED', 'PROCESSING'].includes(row.status) ? (
                    <button
                      className="button button-small button-danger-outline"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(row.id)}
                      type="button"
                    >
                      Cancelar
                    </button>
                  ) : null,
                header: 'Ações',
                key: 'actions',
              },
            ]}
            rows={query.data.data}
          />
          <p>
            <small>
              Os arquivos concluídos expiram no horário registrado; a API revalida autorização no
              download.
            </small>
          </p>
        </>
      ) : (
        <article className="panel report-card">
          <span className="report-icon" aria-hidden="true">
            CSV
          </span>
          <div>
            <h2>Nenhuma exportação solicitada</h2>
            <p>Crie o primeiro relatório de sessões de recarga.</p>
          </div>
        </article>
      )}
    </div>
  );
}
