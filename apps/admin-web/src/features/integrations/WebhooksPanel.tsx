import { zodResolver } from '@hookform/resolvers/zod';
import {
  publicWebhookEventTypes,
  type CreatedWebhookSecret,
  type PublicWebhookEventType,
  type WebhookDeliveryView,
  type WebhookEndpointView,
} from '@solis/admin-contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useAdminSession } from '../../auth/session-store';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { adminRequest } from '../../services/api';
import { adminWebhookKeys } from '../../services/query-keys';
import { WebhookSecretDialog } from './WebhookSecretDialog';

const eventLabels: Record<PublicWebhookEventType, string> = {
  'charger.status.changed': 'Status do carregador',
  'charging.session.completed': 'Sessao concluida',
  'charging.session.started': 'Sessao iniciada',
  'charging.session.updated': 'Sessao atualizada',
  'payment.completed': 'Pagamento concluido',
  'payment.failed': 'Pagamento falhou',
};

const webhookSchema = z.object({
  eventTypes: z.array(z.enum(publicWebhookEventTypes)).min(1, 'Selecione ao menos um evento.'),
  name: z.string().trim().min(2, 'Informe um nome.').max(120),
  url: z.url('Informe uma URL HTTP ou HTTPS valida.').max(2048),
});
type WebhookForm = z.infer<typeof webhookSchema>;

function EventFields({ register }: {
  register: ReturnType<typeof useForm<WebhookForm>>['register'];
}) {
  return (
    <fieldset>
      <legend>Eventos assinados</legend>
      <div className="scope-grid">
        {publicWebhookEventTypes.map((event) => (
          <label className="scope-option" key={event}>
            <input type="checkbox" value={event} {...register('eventTypes')} />
            <span><strong>{eventLabels[event]}</strong><small>{event}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DeliveryList({ canRedeliver, endpointId, tenantId }: {
  canRedeliver: boolean;
  endpointId: string;
  tenantId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = adminWebhookKeys.deliveries(tenantId, endpointId);
  const query = useQuery({
    queryFn: () => adminRequest<WebhookDeliveryView[]>(
      `/v1/admin/integrations/webhooks/${endpointId}/deliveries`,
    ),
    queryKey,
  });
  const redeliver = useMutation({
    mutationFn: (deliveryId: string) => adminRequest<WebhookDeliveryView>(
      `/v1/admin/integrations/webhooks/deliveries/${deliveryId}/redeliver`,
      {
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        method: 'POST',
      },
    ),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey }),
  });
  if (query.isPending) return <LoadingState label="Carregando entregas" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  if (!query.data.length) return <EmptyState message="Nenhum evento foi entregue a este endpoint." />;
  return (
    <div className="credential-list" aria-label="Historico de entregas">
      {query.data.map((delivery) => (
        <div className="credential-row" key={delivery.id}>
          <span>
            <strong>{delivery.eventType}</strong>
            <small>{new Date(delivery.createdAt).toLocaleString('pt-BR')} · {delivery.attempts} tentativa(s)</small>
          </span>
          <StatusBadge status={delivery.status} />
          {canRedeliver && ['FAILED', 'DEAD_LETTER'].includes(delivery.status) ? (
            <button
              className="button button-small"
              disabled={redeliver.isPending}
              onClick={() => redeliver.mutate(delivery.id)}
              type="button"
            >
              Reentregar
            </button>
          ) : null}
        </div>
      ))}
      {redeliver.isError ? <div className="form-error" role="alert">{redeliver.error.message}</div> : null}
    </div>
  );
}

export function WebhooksPanel() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const hasPermission = useAdminSession((state) => state.hasPermission);
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<WebhookEndpointView | null>(null);
  const [secret, setSecret] = useState<CreatedWebhookSecret | null>(null);
  const queryKey = adminWebhookKeys.all(tenantId);
  const query = useQuery({
    queryFn: () => adminRequest<WebhookEndpointView[]>('/v1/admin/integrations/webhooks'),
    queryKey,
  });
  const form = useForm<WebhookForm>({
    defaultValues: {
      eventTypes: ['charging.session.completed'],
      name: '',
      url: '',
    },
    resolver: zodResolver(webhookSchema),
  });
  const create = useMutation({
    mutationFn: (values: WebhookForm) => adminRequest<CreatedWebhookSecret>(
      '/v1/admin/integrations/webhooks',
      { body: JSON.stringify(values), method: 'POST' },
    ),
    onSuccess: (created) => {
      setSecret(created);
      setSelected(created.endpoint);
      form.reset({ eventTypes: ['charging.session.completed'], name: '', url: '' });
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const toggle = useMutation({
    mutationFn: (endpoint: WebhookEndpointView) => adminRequest<WebhookEndpointView>(
      `/v1/admin/integrations/webhooks/${endpoint.id}/status`,
      {
        body: JSON.stringify({ enabled: endpoint.status !== 'ACTIVE', version: endpoint.version }),
        method: 'PATCH',
      },
    ),
    onSuccess: (updated) => {
      setSelected(updated);
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const rotate = useMutation({
    mutationFn: (endpoint: WebhookEndpointView) => adminRequest<CreatedWebhookSecret>(
      `/v1/admin/integrations/webhooks/${endpoint.id}/rotate-secret`,
      { body: JSON.stringify({ version: endpoint.version }), method: 'POST' },
    ),
    onSuccess: (created) => {
      setSecret(created);
      setSelected(created.endpoint);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  if (query.isPending) return <LoadingState label="Carregando webhooks" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const canManage = hasPermission('webhooks.manage');
  return (
    <div className="integration-section">
      {canManage ? (
        <section className="form-panel" aria-labelledby="new-webhook-title">
          <h2 id="new-webhook-title">Novo webhook</h2>
          <p className="section-help">O tenant vem da sua sessao. O signing secret e exibido uma unica vez.</p>
          <form onSubmit={(event) => void form.handleSubmit((values) => create.mutateAsync(values))(event)} noValidate>
            <div className="form-grid">
              <label>Nome<input autoComplete="off" {...form.register('name')} />{form.formState.errors.name ? <span className="field-error">{form.formState.errors.name.message}</span> : null}</label>
              <label>URL HTTPS<input inputMode="url" placeholder="https://integracao.exemplo/webhooks/solis" {...form.register('url')} />{form.formState.errors.url ? <span className="field-error">{form.formState.errors.url.message}</span> : null}</label>
            </div>
            <EventFields register={form.register} />
            {form.formState.errors.eventTypes ? <span className="field-error">{form.formState.errors.eventTypes.message}</span> : null}
            {create.isError ? <div className="form-error" role="alert">{create.error.message}</div> : null}
            <div className="form-actions"><button className="button button-primary" disabled={create.isPending} type="submit">{create.isPending ? 'Criando...' : 'Criar webhook'}</button></div>
          </form>
        </section>
      ) : null}
      <div className="integration-layout">
        <section className="panel" aria-labelledby="webhooks-title">
          <h2 id="webhooks-title">Endpoints</h2>
          {!query.data.length ? <EmptyState message="Nenhum webhook foi configurado." /> : (
            <div className="integration-list">
              {query.data.map((endpoint) => (
                <button
                  aria-pressed={selected?.id === endpoint.id}
                  className={selected?.id === endpoint.id ? 'integration-list-button integration-list-button-active' : 'integration-list-button'}
                  key={endpoint.id}
                  onClick={() => setSelected(endpoint)}
                  type="button"
                >
                  <span><strong>{endpoint.name}</strong><small>{endpoint.url}</small></span>
                  <StatusBadge status={endpoint.status} />
                </button>
              ))}
            </div>
          )}
        </section>
        {selected ? (
          <section className="form-panel" aria-labelledby="webhook-detail-title">
            <header><span><h2 id="webhook-detail-title">{selected.name}</h2><p className="section-help">{selected.eventTypes.join(', ')}</p></span><StatusBadge status={selected.status} /></header>
            <code className="secret-value">{selected.url}</code>
            {canManage && selected.status !== 'REVOKED' ? (
              <div className="section-actions">
                <button className="button" disabled={toggle.isPending} onClick={() => toggle.mutate(selected)} type="button">{selected.status === 'ACTIVE' ? 'Desativar' : 'Ativar'}</button>
                <button className="button button-primary" disabled={rotate.isPending} onClick={() => rotate.mutate(selected)} type="button">Regenerar secret</button>
              </div>
            ) : null}
            <h3>Entregas</h3>
            <DeliveryList canRedeliver={hasPermission('webhooks.redeliver')} endpointId={selected.id} tenantId={tenantId} />
          </section>
        ) : <EmptyState message="Selecione um endpoint para consultar entregas." title="Detalhes do webhook" />}
      </div>
      {secret ? <WebhookSecretDialog created={secret} onClose={() => setSecret(null)} /> : null}
    </div>
  );
}
