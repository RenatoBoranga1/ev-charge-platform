import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { DataTable, type DataColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { formatDateTime } from '../../utils/format';

interface DeliveryRow {
  attempts: number;
  channel: string;
  createdAt: string;
  id: string;
  lastError: string | null;
  notification: { eventType: string; title: string; user: { email: string; name: string } };
  status: string;
}

export function NotificationDeliveriesPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? 'unknown');
  const client = useQueryClient();
  const query = useQuery({ queryFn: () => adminRequest<DeliveryRow[]>('/v1/admin/notifications/deliveries'), queryKey: ['admin', tenantId, 'notification-deliveries'] });
  const retry = useMutation({
    mutationFn: (deliveryId: string) => adminRequest(`/v1/admin/notifications/deliveries/${deliveryId}/retry`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin', tenantId, 'notification-deliveries'] }),
  });
  const columns: DataColumn<DeliveryRow>[] = [
    { cell: (row) => <><strong>{row.notification.title}</strong><small className="cell-subtitle">{row.notification.eventType}</small></>, header: 'Evento', key: 'event' },
    { cell: (row) => <><strong>{row.notification.user.name}</strong><small className="cell-subtitle">{row.notification.user.email}</small></>, header: 'Destinatario', key: 'user' },
    { cell: (row) => row.channel, header: 'Canal', key: 'channel' },
    { cell: (row) => <><StatusBadge status={row.status} /><small className="cell-subtitle">{row.attempts} tentativa(s){row.lastError ? ` - ${row.lastError}` : ''}</small></>, header: 'Entrega', key: 'status' },
    { cell: (row) => formatDateTime(row.createdAt), header: 'Criada em', key: 'date' },
    { cell: (row) => row.status === 'FAILED' ? <button className="button button-secondary" disabled={retry.isPending} onClick={() => retry.mutate(row.id)} type="button">Reenviar</button> : null, header: 'Acoes', key: 'actions' },
  ];
  return (
    <div className="page">
      <PageHeader subtitle="Historico, tentativas e reprocessamento seguro por canal." title="Notificacoes" />
      {query.isPending ? <LoadingState /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.data?.length === 0 ? <EmptyState message="Nenhuma entrega encontrada." /> : null}
      {query.data?.length ? <DataTable caption="Entregas de notificacao" columns={columns} rows={query.data} /> : null}
    </div>
  );
}
