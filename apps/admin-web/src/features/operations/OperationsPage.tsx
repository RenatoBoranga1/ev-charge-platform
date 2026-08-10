import { useQuery } from '@tanstack/react-query';

import { useAdminSession } from '../../auth/session-store';
import { DataTable, type DataColumn } from '../../components/DataTable';
import { MetricCard } from '../../components/MetricCard';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { ErrorState, LoadingState } from '../../components/States';
import { adminRequest } from '../../services/api';
import { adminOperationsKeys } from '../../services/query-keys';
import { formatDateTime, truncateId } from '../../utils/format';

interface RuntimeInstance {
  draining: boolean;
  id: string;
  instanceId: string;
  lastHeartbeatAt: string;
  service: string;
  startedAt: string;
  status: string;
  version: string;
}

interface HealthStatus {
  status: string;
}

interface OperationsData {
  backup: { available: boolean; data: unknown[]; message: string };
  health: HealthStatus;
  instances: { data: Omit<RuntimeInstance, 'id'>[]; generatedAt: string };
  overview: {
    generatedAt: string;
    runtime: { inFlight: number; phase: string };
    summary: {
      outboxDlq: number;
      outboxPending: number;
      reportFailed: number;
      reportQueued: number;
    };
    version: { application: string; buildCommit: string; buildTime: string };
  };
  readiness: HealthStatus;
  restore: { available: boolean; data: unknown[]; message: string };
  workers: {
    data: Omit<RuntimeInstance, 'id'>[];
    queues: { outboxPending: number; reportProcessing: number };
  };
}

const instanceColumns: DataColumn<RuntimeInstance>[] = [
  {
    cell: (row) => (
      <>
        <strong>{row.service}</strong>
        <small className="cell-subtitle">{truncateId(row.instanceId)}</small>
      </>
    ),
    header: 'Serviço',
    key: 'service',
  },
  { cell: (row) => <StatusBadge status={row.status} />, header: 'Estado', key: 'status' },
  { cell: (row) => row.version, header: 'Versão', key: 'version' },
  {
    cell: (row) => formatDateTime(row.lastHeartbeatAt),
    header: 'Último heartbeat',
    key: 'heartbeat',
  },
  { cell: (row) => (row.draining ? 'Sim' : 'Não'), header: 'Drenando', key: 'draining' },
];

async function loadOperations(): Promise<OperationsData> {
  const [overview, instances, workers, backup, restore, health, readiness] = await Promise.all([
    adminRequest<OperationsData['overview']>('/v1/admin/operations'),
    adminRequest<OperationsData['instances']>('/v1/admin/operations/instances'),
    adminRequest<OperationsData['workers']>('/v1/admin/operations/workers'),
    adminRequest<OperationsData['backup']>('/v1/admin/operations/backups'),
    adminRequest<OperationsData['restore']>('/v1/admin/operations/restore-tests'),
    adminRequest<OperationsData['health']>('/health/live'),
    adminRequest<OperationsData['readiness']>('/health/ready'),
  ]);
  return { backup, health, instances, overview, readiness, restore, workers };
}

export function OperationsPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const query = useQuery({
    queryFn: loadOperations,
    queryKey: adminOperationsKeys.all(tenantId),
    refetchInterval: 15_000,
  });

  if (query.isPending) return <LoadingState label="Carregando operação" />;
  if (query.isError)
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;

  const { backup, health, instances, overview, readiness, restore, workers } = query.data;
  const rows = instances.data.map((instance) => ({ ...instance, id: instance.instanceId }));
  return (
    <div className="page">
      <PageHeader
        eyebrow="Produção"
        subtitle={`Atualizado em ${formatDateTime(overview.generatedAt)}. Identificadores técnicos são abreviados e nenhum segredo é exposto.`}
        title="Operações da plataforma"
      />
      <section aria-label="Resumo das filas" className="metric-grid">
        <MetricCard icon="↗" label="Outbox pendente" value={overview.summary.outboxPending} />
        <MetricCard icon="!" label="Dead letter" value={overview.summary.outboxDlq} />
        <MetricCard
          icon="CSV"
          label="Relatórios na fila"
          value={overview.summary.reportQueued}
          hint={`${workers.queues.reportProcessing} em processamento`}
        />
        <MetricCard icon="×" label="Relatórios com falha" value={overview.summary.reportFailed} />
        <MetricCard icon="♥" label="Health" value={health.status} />
        <MetricCard icon="✓" label="Readiness" value={readiness.status} />
        <MetricCard
          icon="◎"
          label="Requisições em voo"
          value={overview.runtime.inFlight}
          hint={overview.runtime.phase}
        />
        <MetricCard
          icon="#"
          label="Versão"
          value={overview.version.application}
          hint={truncateId(overview.version.buildCommit)}
        />
      </section>
      <section className="dashboard-grid" aria-label="Continuidade operacional">
        <article className="panel">
          <h2>Backups</h2>
          <StatusBadge status={backup.available ? 'AVAILABLE' : 'NOT_CONFIGURED'} />
          <p>{backup.message}</p>
        </article>
        <article className="panel">
          <h2>Teste de restauração</h2>
          <StatusBadge status={restore.available ? 'AVAILABLE' : 'NOT_CONFIGURED'} />
          <p>{restore.message}</p>
        </article>
      </section>
      <section aria-labelledby="runtime-instances" style={{ marginTop: '1rem' }}>
        <h2 id="runtime-instances">Instâncias registradas</h2>
        {rows.length > 0 ? (
          <DataTable
            caption="Instâncias ativas da plataforma"
            columns={instanceColumns}
            rows={rows}
          />
        ) : (
          <p className="panel">Nenhuma instância ativa foi registrada.</p>
        )}
      </section>
    </div>
  );
}
