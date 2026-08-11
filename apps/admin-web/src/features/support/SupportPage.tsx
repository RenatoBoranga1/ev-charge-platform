import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DataTable, type DataColumn } from '../../components/DataTable';
import { PageHeader } from '../../components/PageHeader';
import { StatusBadge } from '../../components/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { useAdminSession } from '../../auth/session-store';
import { adminRequest } from '../../services/api';
import { formatDateTime } from '../../utils/format';

interface SupportRow {
  id: string;
  priority: string;
  referenceCode: string;
  requester: { email: string; name: string };
  sla: { firstResponseBreached: boolean; resolutionBreached: boolean };
  status: string;
  subject: string;
  updatedAt: string;
  version: number;
}

export function SupportPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? 'unknown');
  const client = useQueryClient();
  const [selected, setSelected] = useState<SupportRow | null>(null);
  const [note, setNote] = useState('');
  const query = useQuery({ queryFn: () => adminRequest<SupportRow[]>('/v1/admin/support/tickets'), queryKey: ['admin', tenantId, 'support'] });
  const update = useMutation({
    mutationFn: ({ row, status }: { row: SupportRow; status: string }) => adminRequest(`/v1/admin/support/tickets/${row.id}`, { body: JSON.stringify({ status, version: row.version }), method: 'PATCH' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin', tenantId, 'support'] }),
  });
  const addNote = useMutation({
    mutationFn: () => adminRequest(`/v1/admin/support/tickets/${selected!.id}/messages`, { body: JSON.stringify({ body: note, internal: true }), method: 'POST' }),
    onSuccess: async () => { setNote(''); await client.invalidateQueries({ queryKey: ['admin', tenantId, 'support'] }); },
  });
  const columns: DataColumn<SupportRow>[] = [
    { cell: (row) => <button className="link-button" onClick={() => setSelected(row)} type="button"><strong>{row.referenceCode}</strong><small className="cell-subtitle">{row.subject}</small></button>, header: 'Chamado', key: 'ticket' },
    { cell: (row) => <><strong>{row.requester.name}</strong><small className="cell-subtitle">{row.requester.email}</small></>, header: 'Motorista', key: 'driver' },
    { cell: (row) => row.priority, header: 'Prioridade', key: 'priority' },
    { cell: (row) => <><StatusBadge status={row.status} />{row.sla.firstResponseBreached || row.sla.resolutionBreached ? <small className="cell-subtitle">SLA excedido</small> : null}</>, header: 'Status', key: 'status' },
    { cell: (row) => formatDateTime(row.updatedAt), header: 'Atualizado', key: 'updated' },
    { cell: (row) => <div className="inline-actions"><button className="button button-secondary" disabled={update.isPending || row.status === 'CLOSED'} onClick={() => update.mutate({ row, status: 'IN_PROGRESS' })} type="button">Assumir</button><button className="button button-primary" disabled={update.isPending || ['RESOLVED', 'CLOSED'].includes(row.status)} onClick={() => update.mutate({ row, status: 'RESOLVED' })} type="button">Resolver</button></div>, header: 'Acoes', key: 'actions' },
  ];
  return (
    <div className="page">
      <PageHeader subtitle="Fila por prioridade, SLA, mensagens e notas internas isoladas por tenant." title="Suporte" />
      {query.isPending ? <LoadingState /> : null}
      {query.isError ? <ErrorState message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.data?.length === 0 ? <EmptyState message="Nenhum chamado encontrado." /> : null}
      {query.data?.length ? <DataTable caption="Chamados de suporte" columns={columns} rows={query.data} /> : null}
      {selected ? <section className="form-card" aria-labelledby="internal-note-title"><h2 id="internal-note-title">Nota interna - {selected.referenceCode}</h2><label>Nota<textarea onChange={(event) => setNote(event.target.value)} rows={4} value={note} /></label><div className="form-actions"><button className="button button-primary" disabled={note.trim().length === 0 || addNote.isPending} onClick={() => addNote.mutate()} type="button">Salvar nota interna</button><button className="button button-quiet" onClick={() => setSelected(null)} type="button">Fechar</button></div></section> : null}
    </div>
  );
}
