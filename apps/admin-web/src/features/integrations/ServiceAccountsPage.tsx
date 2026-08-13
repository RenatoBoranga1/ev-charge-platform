import { zodResolver } from '@hookform/resolvers/zod';
import {
  m2mScopes,
  type CreatedServiceAccountCredential,
  type M2MScope,
  type ServiceAccountDetail,
  type ServiceAccountView,
} from '@solis/admin-contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useAdminSession } from '../../auth/session-store';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { StatusBadge } from '../../components/StatusBadge';
import { adminRequest } from '../../services/api';
import { adminServiceAccountKeys } from '../../services/query-keys';
import { DeveloperDocsPanel } from './DeveloperDocsPanel';
import { WebhooksPanel } from './WebhooksPanel';

const scopeLabels: Record<M2MScope, { description: string; label: string }> = {
  'connectors:read': { description: 'Consultar conectores e disponibilidade.', label: 'Conectores: leitura' },
  'payments:read': { description: 'Consultar dados de cobranca permitidos.', label: 'Pagamentos: leitura' },
  'sessions:write': { description: 'Iniciar e parar sessoes autorizadas.', label: 'Sessoes: comandos' },
  'reports:read': { description: 'Consultar relatórios autorizados.', label: 'Relatórios: leitura' },
  'reservations:read': { description: 'Consultar reservas do tenant.', label: 'Reservas: leitura' },
  'sessions:read': { description: 'Consultar sessões de recarga.', label: 'Sessões: leitura' },
  'stations:read': { description: 'Consultar estações do tenant.', label: 'Estações: leitura' },
};

const accountSchema = z.object({
  description: z.string().trim().max(500),
  name: z.string().trim().min(2, 'Informe um nome.').max(120),
  scopes: z.array(z.enum(m2mScopes)).min(1, 'Selecione ao menos um escopo.'),
});
type AccountForm = z.infer<typeof accountSchema>;

function ScopeFields({ disabled = false, register }: {
  disabled?: boolean;
  register: ReturnType<typeof useForm<AccountForm>>['register'];
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>Escopos permitidos</legend>
      <div className="scope-grid">
        {m2mScopes.map((scope) => (
          <label className="scope-option" key={scope}>
            <input type="checkbox" value={scope} {...register('scopes')} />
            <span><strong>{scopeLabels[scope].label}</strong><small>{scopeLabels[scope].description}</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OneTimeSecretDialog({ credential, onClose }: {
  credential: CreatedServiceAccountCredential;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function copySecret(): Promise<void> {
    await navigator.clipboard.writeText(credential.clientSecret);
    setCopied(true);
  }

  return (
    <dialog className="dialog" onCancel={onClose} onClose={onClose} ref={dialog}>
      <h2>Credencial criada</h2>
      <p className="secret-warning" role="alert">
        Copie este secret agora. Ele não poderá ser exibido novamente.
      </p>
      <label>Client ID<code className="secret-value">{credential.clientId}</code></label>
      <label>Client secret<code className="secret-value">{credential.clientSecret}</code></label>
      <div className="dialog-actions">
        <button className="button button-quiet" onClick={() => void copySecret()} type="button">
          {copied ? 'Copiado' : 'Copiar secret'}
        </button>
        <button className="button button-primary" onClick={onClose} type="button">Concluir</button>
      </div>
    </dialog>
  );
}

function CreateAccountPanel({ canManage, onCreated }: {
  canManage: boolean;
  onCreated: (account: ServiceAccountDetail) => void;
}) {
  const form = useForm<AccountForm>({
    defaultValues: { description: '', name: '', scopes: ['stations:read'] },
    resolver: zodResolver(accountSchema),
  });
  const create = useMutation({
    mutationFn: (values: AccountForm) =>
      adminRequest<ServiceAccountDetail>('/v1/admin/integrations/service-accounts', {
        body: JSON.stringify({
          description: values.description.trim() || null,
          name: values.name,
          scopes: values.scopes,
        }),
        method: 'POST',
      }),
    onSuccess: (account) => {
      form.reset({ description: '', name: '', scopes: ['stations:read'] });
      onCreated(account);
    },
  });
  if (!canManage) return null;
  return (
    <section className="form-panel" aria-labelledby="new-account-title">
      <h2 id="new-account-title">Nova Service Account</h2>
      <p className="section-help">O tenant será derivado da sua sessão administrativa; não é escolhido neste formulário.</p>
      <form onSubmit={(event) => void form.handleSubmit((values) => create.mutateAsync(values))(event)} noValidate>
        <div className="form-grid">
          <label>Nome<input autoComplete="off" {...form.register('name')} />{form.formState.errors.name ? <span className="field-error">{form.formState.errors.name.message}</span> : null}</label>
          <label>Descrição<input autoComplete="off" {...form.register('description')} /></label>
        </div>
        <ScopeFields register={form.register} />
        {form.formState.errors.scopes ? <span className="field-error">{form.formState.errors.scopes.message}</span> : null}
        {create.isError ? <div className="form-error" role="alert">{create.error.message}</div> : null}
        <div className="form-actions"><button className="button button-primary" disabled={create.isPending} type="submit">{create.isPending ? 'Criando…' : 'Criar Service Account'}</button></div>
      </form>
    </section>
  );
}

function AccountDetails({ accountId, canManage, canRotate, tenantId }: {
  accountId: string;
  canManage: boolean;
  canRotate: boolean;
  tenantId: string;
}) {
  const queryClient = useQueryClient();
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState('');
  const [revokePrevious, setRevokePrevious] = useState(false);
  const [revokeReason, setRevokeReason] = useState('Integração descontinuada');
  const [secret, setSecret] = useState<CreatedServiceAccountCredential | null>(null);
  const queryKey = adminServiceAccountKeys.detail(tenantId, accountId);
  const query = useQuery({
    queryFn: () => adminRequest<ServiceAccountDetail>(`/v1/admin/integrations/service-accounts/${accountId}`),
    queryKey,
  });
  const form = useForm<AccountForm>({ resolver: zodResolver(accountSchema) });
  useEffect(() => {
    if (query.data) {
      form.reset({
        description: query.data.description ?? '',
        name: query.data.name,
        scopes: query.data.scopes,
      });
    }
  }, [form, query.data]);

  function cache(account: ServiceAccountDetail): void {
    queryClient.setQueryData(queryKey, account);
    void queryClient.invalidateQueries({ queryKey: adminServiceAccountKeys.all(tenantId) });
  }

  const update = useMutation({
    mutationFn: (values: AccountForm) => adminRequest<ServiceAccountDetail>(
      `/v1/admin/integrations/service-accounts/${accountId}`,
      {
        body: JSON.stringify({
          description: values.description.trim() || null,
          name: values.name,
          scopes: values.scopes,
          version: query.data!.version,
        }),
        method: 'PATCH',
      },
    ),
    onSuccess: cache,
  });
  const status = useMutation({
    mutationFn: (enabled: boolean) => adminRequest<ServiceAccountDetail>(
      `/v1/admin/integrations/service-accounts/${accountId}/status`,
      { body: JSON.stringify({ enabled, version: query.data!.version }), method: 'PATCH' },
    ),
    onSuccess: cache,
  });
  const revokeAccount = useMutation({
    mutationFn: () => adminRequest<ServiceAccountDetail>(
      `/v1/admin/integrations/service-accounts/${accountId}/revoke`,
      { body: JSON.stringify({ reason: revokeReason, version: query.data!.version }), method: 'POST' },
    ),
    onSuccess: cache,
  });
  const revokeCredential = useMutation({
    mutationFn: (credentialId: string) => adminRequest<ServiceAccountDetail>(
      `/v1/admin/integrations/service-accounts/${accountId}/credentials/${credentialId}/revoke`,
      { method: 'POST' },
    ),
    onSuccess: cache,
  });

  async function createCredential(rotationParentId?: string): Promise<void> {
    setCredentialBusy(true);
    setCredentialError(null);
    try {
      const created = await adminRequest<CreatedServiceAccountCredential>(
        `/v1/admin/integrations/service-accounts/${accountId}/credentials`,
        {
          body: JSON.stringify({
            expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
            revokePrevious: Boolean(rotationParentId && revokePrevious),
            rotationParentId,
          }),
          method: 'POST',
        },
      );
      setSecret(created);
      setExpiresAt('');
      void query.refetch();
      void queryClient.invalidateQueries({ queryKey: adminServiceAccountKeys.all(tenantId) });
    } catch (error) {
      setCredentialError(error instanceof Error ? error.message : 'Não foi possível criar a credencial.');
    } finally {
      setCredentialBusy(false);
    }
  }

  if (query.isPending) return <LoadingState label="Carregando integração" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const account = query.data;
  return (
    <section className="form-panel" aria-labelledby="account-detail-title">
      <header><span><h2 id="account-detail-title">{account.name}</h2><p className="section-help">Criada em {new Date(account.createdAt).toLocaleString('pt-BR')}</p></span><StatusBadge status={account.status} /></header>
      <form onSubmit={(event) => void form.handleSubmit((values) => update.mutateAsync(values))(event)} noValidate>
        <div className="form-grid">
          <label>Nome<input disabled={!canManage || account.status === 'REVOKED'} {...form.register('name')} /></label>
          <label>Descrição<input disabled={!canManage || account.status === 'REVOKED'} {...form.register('description')} /></label>
        </div>
        <ScopeFields disabled={!canManage || account.status === 'REVOKED'} register={form.register} />
        {update.isError ? <div className="form-error" role="alert">{update.error.message}</div> : null}
        {canManage && account.status !== 'REVOKED' ? (
          <div className="section-actions">
            <button className="button button-primary" disabled={update.isPending} type="submit">Salvar alterações</button>
            <button className="button" disabled={status.isPending} onClick={() => status.mutate(account.status !== 'ACTIVE')} type="button">{account.status === 'ACTIVE' ? 'Desativar' : 'Reativar'}</button>
          </div>
        ) : null}
      </form>

      <hr />
      <h3>Credenciais</h3>
      <p className="section-help">Client IDs são públicos. Secrets nunca reaparecem depois da criação.</p>
      {canRotate && account.status === 'ACTIVE' ? (
        <div className="inline-form">
          <label>Expiração opcional<input min={new Date().toISOString().slice(0, 16)} onChange={(event) => setExpiresAt(event.target.value)} type="datetime-local" value={expiresAt} /></label>
          <button className="button button-primary" disabled={credentialBusy} onClick={() => void createCredential()} type="button">Nova credencial</button>
        </div>
      ) : null}
      {credentialError ? <div className="form-error" role="alert">{credentialError}</div> : null}
      <div className="credential-list">
        {account.credentials.length === 0 ? <EmptyState message="Crie a primeira credencial para autenticar esta integração." /> : account.credentials.map((credential) => (
          <div className="credential-row" key={credential.id}>
            <span><code>{credential.clientId}</code><small> Último uso: {credential.lastUsedAt ? new Date(credential.lastUsedAt).toLocaleString('pt-BR') : 'nunca'}</small></span>
            <StatusBadge status={credential.status} />
            {canRotate && credential.status === 'ACTIVE' && account.status === 'ACTIVE' ? (
              <span className="table-actions">
                <label className="checkbox-field"><input checked={revokePrevious} onChange={(event) => setRevokePrevious(event.target.checked)} type="checkbox" /> Revogar anterior</label>
                <button className="button button-small" disabled={credentialBusy} onClick={() => void createCredential(credential.id)} type="button">Rotacionar</button>
                <button className="button button-small button-danger" disabled={revokeCredential.isPending} onClick={() => revokeCredential.mutate(credential.id)} type="button">Revogar</button>
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {canManage && account.status !== 'REVOKED' ? (
        <div className="section-actions">
          <label>Motivo para revogação<input minLength={5} onChange={(event) => setRevokeReason(event.target.value)} value={revokeReason} /></label>
          <button className="button button-danger" disabled={revokeAccount.isPending || revokeReason.trim().length < 5} onClick={() => revokeAccount.mutate()} type="button">Revogar Service Account</button>
        </div>
      ) : null}
      {revokeAccount.isError ? <div className="form-error" role="alert">{revokeAccount.error.message}</div> : null}
      {secret ? <OneTimeSecretDialog credential={secret} onClose={() => setSecret(null)} /> : null}
    </section>
  );
}

export function ServiceAccountsPage() {
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const hasPermission = useAdminSession((state) => state.hasPermission);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useQuery({
    queryFn: () => adminRequest<ServiceAccountView[]>('/v1/admin/integrations/service-accounts'),
    queryKey: adminServiceAccountKeys.all(tenantId),
  });
  if (query.isPending) return <LoadingState label="Carregando Service Accounts" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  function onCreated(account: ServiceAccountDetail): void {
    void queryClient.invalidateQueries({ queryKey: adminServiceAccountKeys.all(tenantId) });
    queryClient.setQueryData(adminServiceAccountKeys.detail(tenantId, account.id), account);
    setSelectedId(account.id);
  }
  return (
    <div className="page page-narrow">
      <PageHeader eyebrow="Enterprise" subtitle="Identidades M2M tenant-scoped, com least privilege, rotação e auditoria." title="Integrações" />
      <CreateAccountPanel canManage={hasPermission('service_accounts.manage')} onCreated={onCreated} />
      <div className="integration-layout">
        <section className="panel" aria-labelledby="accounts-title">
          <h2 id="accounts-title">Service Accounts</h2>
          {query.data.length === 0 ? <EmptyState message="Nenhuma integração M2M foi cadastrada." /> : (
            <div className="integration-list">
              {query.data.map((account) => (
                <button aria-pressed={selectedId === account.id} className={selectedId === account.id ? 'integration-list-button integration-list-button-active' : 'integration-list-button'} key={account.id} onClick={() => setSelectedId(account.id)} type="button">
                  <span><strong>{account.name}</strong><small>{account.scopes.join(', ')}</small></span><StatusBadge status={account.status} />
                </button>
              ))}
            </div>
          )}
        </section>
        {selectedId ? <AccountDetails accountId={selectedId} canManage={hasPermission('service_accounts.manage')} canRotate={hasPermission('service_accounts.credentials.rotate')} tenantId={tenantId} /> : <EmptyState message="Selecione uma Service Account para visualizar detalhes e credenciais." title="Detalhes da integração" />}
      </div>
      {hasPermission('webhooks.read') ? <WebhooksPanel /> : null}
      <DeveloperDocsPanel />
    </div>
  );
}
