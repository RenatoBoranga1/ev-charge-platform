import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { DataTable, type DataColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { adminRequest } from '../../services/api';
import { useAdminSession } from '../../auth/session-store';
import { formatDateTime } from '../../utils/format';

interface ReservationRow {
  connector: { code: string; plugType: string };
  endsAt: string;
  id: string;
  startsAt: string;
  station: { name: string };
  status: string;
  version: number;
}

export function ReservationsPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? 'unknown');
  const client = useQueryClient();
  const query = useQuery({
    queryFn: () => adminRequest<ReservationRow[]>('/v1/admin/reservations'),
    queryKey: ['admin', tenantId, 'reservations'],
  });
  const cancel = useMutation({
    mutationFn: (reservation: ReservationRow) =>
      adminRequest(`/v1/admin/reservations/${reservation.id}/cancel`, {
        body: JSON.stringify({ reason: 'Cancelada pela operacao.', version: reservation.version }),
        headers: { 'Idempotency-Key': `admin-cancel-${reservation.id}-${Date.now()}` },
        method: 'POST',
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin', tenantId, 'reservations'] }),
  });
  const columns: DataColumn<ReservationRow>[] = [
    { cell: (row) => <><strong>{row.station.name}</strong><small className="cell-subtitle">{row.connector.code} - {row.connector.plugType}</small></>, header: 'Local', key: 'station' },
    { cell: (row) => <><strong>{formatDateTime(row.startsAt)}</strong><small className="cell-subtitle">ate {formatDateTime(row.endsAt)}</small></>, header: 'Horario', key: 'schedule' },
    { cell: (row) => <StatusBadge status={row.status} />, header: 'Status', key: 'status' },
    { cell: (row) => ['PENDING', 'CONFIRMED'].includes(row.status) ? <button className="button button-danger" disabled={cancel.isPending} onClick={() => { if (window.confirm('Cancelar esta reserva e liberar o horario?')) cancel.mutate(row); }} type="button">Cancelar</button> : null, header: 'Acoes', key: 'actions' },
  ];
  return (
    <div className="page">
      <PageHeader subtitle="Agenda por conector, conflitos e ciclo de vida das reservas." title="Reservas" />
      {query.isPending ? <LoadingState /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.data?.length === 0 ? <EmptyState message="Nenhuma reserva encontrada." /> : null}
      {query.data?.length ? <DataTable caption="Reservas" columns={columns} rows={query.data} /> : null}
      {cancel.isError ? <p className="error-message" role="alert">{cancel.error.message}</p> : null}
    </div>
  );
}
