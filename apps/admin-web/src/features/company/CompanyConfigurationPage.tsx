import { zodResolver } from '@hookform/resolvers/zod';
import type {
  TenantCompanyConfiguration,
  TenantDomainConfiguration,
  TenantFeatureConfiguration,
  TenantFeatureKey,
  TenantQuotaConfiguration,
} from '@solis/admin-contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useAdminSession } from '../../auth/session-store';
import { PageHeader } from '../../components/PageHeader';
import { ErrorState, LoadingState } from '../../components/States';
import { adminRequest } from '../../services/api';
import { adminCompanyKeys } from '../../services/query-keys';

const optionalUrl = z.union([z.literal(''), z.url('Informe uma URL HTTPS válida.')]).refine(
  (value) => value === '' || value.startsWith('https://'),
  'A URL deve usar HTTPS.',
);

const companySchema = z.object({
  address: z.string().trim().max(240),
  currency: z.string().trim().length(3, 'Use o código ISO de três letras.'),
  legalName: z.string().trim().max(180),
  locale: z.string().trim().min(2).max(16),
  name: z.string().trim().min(2, 'Informe o nome da empresa.').max(120),
  registrationNumber: z.string().trim().max(80),
  supportEmail: z.union([z.literal(''), z.email('Informe um e-mail válido.')]),
  supportPhone: z.string().trim().max(40),
  supportWebsiteUrl: optionalUrl,
  timezone: z.string().trim().min(2).max(64),
  websiteUrl: optionalUrl,
});
type CompanyForm = z.infer<typeof companySchema>;

const brandingSchema = z.object({
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor hexadecimal inválida.'),
  commercialName: z.string().trim().min(2).max(120),
  defaultTheme: z.enum(['DARK', 'LIGHT', 'SYSTEM']),
  faviconUrl: optionalUrl,
  loginSubtitle: z.string().trim().max(240),
  loginTitle: z.string().trim().max(120),
  logoUrl: optionalUrl,
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor hexadecimal inválida.'),
  secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor hexadecimal inválida.'),
  sustainabilityColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor hexadecimal inválida.'),
  symbolUrl: optionalUrl,
});
type BrandingForm = z.infer<typeof brandingSchema>;

const domainSchema = z.object({
  hostname: z.string().trim().min(4).max(253),
  isPrimary: z.boolean(),
});
type DomainForm = z.infer<typeof domainSchema>;

const quotaSchema = z.object({
  enforced: z.boolean(),
  limit: z.number().int().min(0).max(1_000_000_000),
  period: z.enum(['STATIC', 'DAILY', 'MONTHLY']),
  warningThresholdPercent: z.number().int().min(1).max(100),
});
type QuotaForm = z.infer<typeof quotaSchema>;

const featureLabels: Record<TenantFeatureKey, string> = {
  ASSISTANT: 'Assistente',
  INTEGRATIONS: 'Integrações',
  PUBLIC_API: 'Public API',
  RESERVATIONS: 'Reservas',
  SMART_FEATURES: 'Recursos inteligentes',
  SUPPORT: 'Suporte',
  WALLET: 'Carteira',
  WEBHOOKS: 'Webhooks',
};

const quotaLabels: Record<TenantQuotaConfiguration['key'], string> = {
  AI_REQUESTS: 'Requisições de IA',
  CHARGING_SESSIONS: 'Sessões simultâneas',
  OPERATORS: 'Operadores',
  PUBLIC_API_REQUESTS: 'Requisições Public API',
  REPORT_EXPORTS: 'Exportações',
  STATIONS: 'Estações',
  USERS: 'Usuários',
  WEBHOOK_ENDPOINTS: 'Endpoints de webhook',
};

function nullable(value: string): string | null {
  const normalized = value.trim();
  return normalized ? normalized : null;
}

interface ConfigurationSectionProps {
  canManage: boolean;
  configuration: TenantCompanyConfiguration;
  onSaved: (configuration: TenantCompanyConfiguration) => void;
}

function CompanyFormSection({ canManage, configuration, onSaved }: ConfigurationSectionProps) {
  const form = useForm<CompanyForm>({ resolver: zodResolver(companySchema) });
  useEffect(() => {
    form.reset({
      address: configuration.institutional.address ?? '',
      currency: configuration.currency,
      legalName: configuration.legalName ?? '',
      locale: configuration.locale,
      name: configuration.name,
      registrationNumber: configuration.institutional.registrationNumber ?? '',
      supportEmail: configuration.support.email ?? '',
      supportPhone: configuration.support.phone ?? '',
      supportWebsiteUrl: configuration.support.websiteUrl ?? '',
      timezone: configuration.timezone,
      websiteUrl: configuration.institutional.websiteUrl ?? '',
    });
  }, [configuration, form]);
  const update = useMutation({
    mutationFn: (values: CompanyForm) =>
      adminRequest<TenantCompanyConfiguration>('/v1/admin/company', {
        body: JSON.stringify({
          currency: values.currency.toUpperCase(),
          institutional: {
            address: nullable(values.address),
            registrationNumber: nullable(values.registrationNumber),
            websiteUrl: nullable(values.websiteUrl),
          },
          legalName: nullable(values.legalName),
          locale: values.locale,
          name: values.name,
          support: {
            email: nullable(values.supportEmail),
            phone: nullable(values.supportPhone),
            websiteUrl: nullable(values.supportWebsiteUrl),
          },
          timezone: values.timezone,
          version: configuration.version,
        }),
        method: 'PATCH',
      }),
    onSuccess: onSaved,
  });
  const errors = form.formState.errors;
  return (
    <section className="form-panel" aria-labelledby="company-data-title">
      <h2 id="company-data-title">Dados da empresa</h2>
      <form onSubmit={(event) => void form.handleSubmit((values) => update.mutateAsync(values))(event)} noValidate>
        <div className="form-grid">
          <label>Nome<input disabled={!canManage} {...form.register('name')} />{errors.name ? <span className="field-error">{errors.name.message}</span> : null}</label>
          <label>Razão social<input disabled={!canManage} {...form.register('legalName')} /></label>
          <label>Registro fiscal<input disabled={!canManage} {...form.register('registrationNumber')} /></label>
          <label>Site institucional<input disabled={!canManage} inputMode="url" {...form.register('websiteUrl')} />{errors.websiteUrl ? <span className="field-error">{errors.websiteUrl.message}</span> : null}</label>
          <label className="form-wide">Endereço<textarea disabled={!canManage} rows={2} {...form.register('address')} /></label>
          <label>Locale<input disabled={!canManage} {...form.register('locale')} /></label>
          <label>Fuso horário<input disabled={!canManage} {...form.register('timezone')} /></label>
          <label>Moeda<input disabled={!canManage} maxLength={3} {...form.register('currency')} />{errors.currency ? <span className="field-error">{errors.currency.message}</span> : null}</label>
          <label>E-mail de suporte<input disabled={!canManage} inputMode="email" {...form.register('supportEmail')} />{errors.supportEmail ? <span className="field-error">{errors.supportEmail.message}</span> : null}</label>
          <label>Telefone de suporte<input disabled={!canManage} {...form.register('supportPhone')} /></label>
          <label>Site de suporte<input disabled={!canManage} inputMode="url" {...form.register('supportWebsiteUrl')} />{errors.supportWebsiteUrl ? <span className="field-error">{errors.supportWebsiteUrl.message}</span> : null}</label>
        </div>
        {update.isError ? <div className="form-error" role="alert">{update.error.message}</div> : null}
        {canManage ? <div className="form-actions"><button className="button button-primary" disabled={update.isPending} type="submit">{update.isPending ? 'Salvando…' : 'Salvar dados'}</button></div> : null}
      </form>
    </section>
  );
}

function BrandingFormSection({ canManage, configuration, onSaved }: ConfigurationSectionProps) {
  const branding = configuration.branding;
  const form = useForm<BrandingForm>({ resolver: zodResolver(brandingSchema) });
  useEffect(() => {
    form.reset({
      accentColor: branding.accentColor,
      commercialName: branding.commercialName,
      defaultTheme: branding.defaultTheme,
      faviconUrl: branding.faviconUrl ?? '',
      loginSubtitle: branding.loginSubtitle ?? '',
      loginTitle: branding.loginTitle ?? '',
      logoUrl: branding.logoUrl ?? '',
      primaryColor: branding.primaryColor,
      secondaryColor: branding.secondaryColor,
      sustainabilityColor: branding.sustainabilityColor,
      symbolUrl: branding.symbolUrl ?? '',
    });
  }, [branding, form]);
  const update = useMutation({
    mutationFn: (values: BrandingForm) =>
      adminRequest<TenantCompanyConfiguration>('/v1/admin/company/branding', {
        body: JSON.stringify({
          ...values,
          faviconUrl: nullable(values.faviconUrl),
          loginSubtitle: nullable(values.loginSubtitle),
          loginTitle: nullable(values.loginTitle),
          logoUrl: nullable(values.logoUrl),
          symbolUrl: nullable(values.symbolUrl),
          version: branding.version,
        }),
        method: 'PATCH',
      }),
    onSuccess: onSaved,
  });
  const errors = form.formState.errors;
  return (
    <section className="form-panel" aria-labelledby="branding-title">
      <h2 id="branding-title">Identidade visual e textos</h2>
      <p className="section-help">Cores são validadas por contraste. Ativos precisam usar HTTPS; valores inválidos usam o fallback Solis.</p>
      <form onSubmit={(event) => void form.handleSubmit((values) => update.mutateAsync(values))(event)} noValidate>
        <div className="form-grid">
          <label>Nome comercial<input disabled={!canManage} {...form.register('commercialName')} /></label>
          <label>Tema padrão<select disabled={!canManage} {...form.register('defaultTheme')}><option value="SYSTEM">Sistema</option><option value="LIGHT">Claro</option><option value="DARK">Escuro</option></select></label>
          <label className="form-wide">Título de acesso<input disabled={!canManage} {...form.register('loginTitle')} /></label>
          <label className="form-wide">Texto de acesso<input disabled={!canManage} {...form.register('loginSubtitle')} /></label>
          <label>Logo HTTPS<input disabled={!canManage} inputMode="url" {...form.register('logoUrl')} />{errors.logoUrl ? <span className="field-error">{errors.logoUrl.message}</span> : null}</label>
          <label>Símbolo HTTPS<input disabled={!canManage} inputMode="url" {...form.register('symbolUrl')} />{errors.symbolUrl ? <span className="field-error">{errors.symbolUrl.message}</span> : null}</label>
          <label>Favicon HTTPS<input disabled={!canManage} inputMode="url" {...form.register('faviconUrl')} />{errors.faviconUrl ? <span className="field-error">{errors.faviconUrl.message}</span> : null}</label>
          <span aria-hidden="true" />
          {(['primaryColor', 'secondaryColor', 'accentColor', 'sustainabilityColor'] as const).map((field) => (
            <label key={field}>{({ accentColor: 'Destaque', primaryColor: 'Primária', secondaryColor: 'Secundária', sustainabilityColor: 'Sustentabilidade' })[field]}<span className="color-field"><input aria-label={`${field} seletor`} disabled={!canManage} type="color" {...form.register(field)} /><input aria-label={`${field} hexadecimal`} disabled={!canManage} {...form.register(field)} /></span>{errors[field] ? <span className="field-error">{errors[field]?.message}</span> : null}</label>
          ))}
        </div>
        {update.isError ? <div className="form-error" role="alert">{update.error.message}</div> : null}
        {canManage ? <div className="form-actions"><button className="button button-primary" disabled={update.isPending} type="submit">{update.isPending ? 'Aplicando…' : 'Aplicar identidade'}</button></div> : null}
      </form>
    </section>
  );
}

function DomainsSection({ canManage, configuration, onSaved }: ConfigurationSectionProps) {
  const form = useForm<DomainForm>({ defaultValues: { hostname: '', isPrimary: false }, resolver: zodResolver(domainSchema) });
  const create = useMutation({
    mutationFn: (values: DomainForm) => adminRequest<TenantCompanyConfiguration>('/v1/admin/company/domains', { body: JSON.stringify(values), method: 'POST' }),
    onSuccess: (data) => { form.reset(); onSaved(data); },
  });
  const update = useMutation({
    mutationFn: ({ domain, input }: { domain: TenantDomainConfiguration; input: Record<string, unknown> }) => adminRequest<TenantCompanyConfiguration>(`/v1/admin/company/domains/${domain.id}`, { body: JSON.stringify({ ...input, version: domain.version }), method: 'PATCH' }),
    onSuccess: onSaved,
  });
  return (
    <section className="form-panel" aria-labelledby="domains-title">
      <h2 id="domains-title">Domínios personalizados</h2>
      <p className="section-help">O cadastro não configura DNS ou TLS. Apenas domínios ativos e verificados pela infraestrutura resolvem o tenant.</p>
      {canManage ? <form className="inline-form" onSubmit={(event) => void form.handleSubmit((values) => create.mutateAsync(values))(event)} noValidate><label>Hostname<input placeholder="recarga.empresa.com.br" {...form.register('hostname')} /></label><label className="checkbox-field"><input type="checkbox" {...form.register('isPrimary')} /> Principal</label><button className="button button-primary" disabled={create.isPending} type="submit">Adicionar</button></form> : null}
      {create.isError ? <div className="form-error" role="alert">{create.error.message}</div> : null}
      <div className="table-scroll"><table aria-label="Domínios do tenant"><thead><tr><th>Hostname</th><th>Status</th><th>Principal</th><th>Ações</th></tr></thead><tbody>{configuration.domains.map((domain) => <tr key={domain.id}><td>{domain.hostname}</td><td>{domain.status}</td><td>{domain.isPrimary ? 'Sim' : 'Não'}</td><td className="table-actions">{canManage && domain.status !== 'ACTIVE' ? <button className="button button-small" disabled={update.isPending} onClick={() => update.mutate({ domain, input: { status: 'ACTIVE' } })} type="button">Ativar após DNS/TLS</button> : null}{canManage && !domain.isPrimary ? <button className="button button-small" disabled={update.isPending} onClick={() => update.mutate({ domain, input: { isPrimary: true } })} type="button">Tornar principal</button> : null}</td></tr>)}</tbody></table></div>
      {update.isError ? <div className="form-error" role="alert">{update.error.message}</div> : null}
    </section>
  );
}

function FeaturesSection({ canManage, configuration, onSaved }: ConfigurationSectionProps) {
  const update = useMutation({
    mutationFn: ({ enabled, feature }: { enabled: boolean; feature: TenantFeatureConfiguration }) => adminRequest<TenantCompanyConfiguration>(`/v1/admin/company/features/${feature.key}`, { body: JSON.stringify({ enabled, version: feature.version }), method: 'PATCH' }),
    onSuccess: onSaved,
  });
  return <section className="form-panel" aria-labelledby="features-title"><h2 id="features-title">Feature flags</h2><p className="section-help">A ausência de configuração mantém o recurso desabilitado. Alterações são auditadas.</p><div className="settings-list">{configuration.features.map((feature) => <div className="setting-row" key={feature.key}><span><strong>{featureLabels[feature.key]}</strong><small>{feature.key}</small></span><button aria-pressed={feature.enabled} className={feature.enabled ? 'toggle toggle-on' : 'toggle'} disabled={!canManage || update.isPending} onClick={() => update.mutate({ enabled: !feature.enabled, feature })} type="button"><span aria-hidden="true" />{feature.enabled ? 'Ativo' : 'Inativo'}</button></div>)}</div>{update.isError ? <div className="form-error" role="alert">{update.error.message}</div> : null}</section>;
}

function QuotaRow({ canManage, onSaved, quota }: { canManage: boolean; onSaved: (configuration: TenantCompanyConfiguration) => void; quota: TenantQuotaConfiguration }) {
  const form = useForm<QuotaForm>({ defaultValues: quota, resolver: zodResolver(quotaSchema) });
  useEffect(() => form.reset(quota), [form, quota]);
  const update = useMutation({
    mutationFn: (values: QuotaForm) => adminRequest<TenantCompanyConfiguration>(`/v1/admin/company/quotas/${quota.key}`, { body: JSON.stringify({ ...values, version: quota.version }), method: 'PATCH' }),
    onSuccess: onSaved,
  });
  const percentage = quota.limit === 0 ? 100 : Math.min(100, Math.round((quota.usage / quota.limit) * 100));
  return <form className="quota-row" onSubmit={(event) => void form.handleSubmit((values) => update.mutateAsync(values))(event)}><span><strong>{quotaLabels[quota.key]}</strong><small>{quota.usage} de {quota.limit} usados</small><span className="quota-meter" aria-label={`${percentage}% da quota usada`}><span style={{ width: `${percentage}%` }} /></span></span><label>Limite<input disabled={!canManage} inputMode="numeric" type="number" {...form.register('limit', { valueAsNumber: true })} /></label><label>Período<select disabled={!canManage} {...form.register('period')}><option value="STATIC">Estático</option><option value="DAILY">Diário</option><option value="MONTHLY">Mensal</option></select></label><label>Alerta %<input disabled={!canManage} type="number" {...form.register('warningThresholdPercent', { valueAsNumber: true })} /></label><label className="checkbox-field"><input disabled={!canManage} type="checkbox" {...form.register('enforced')} /> Bloqueante</label>{canManage ? <button className="button button-small" disabled={update.isPending} type="submit">Salvar</button> : null}{update.isError ? <span className="field-error" role="alert">{update.error.message}</span> : null}</form>;
}

function QuotasSection({ canManage, configuration, onSaved }: ConfigurationSectionProps) {
  return <section className="form-panel" aria-labelledby="quotas-title"><h2 id="quotas-title">Quotas operacionais</h2><p className="section-help">Fundação técnica para limites por tenant; esta etapa não implementa billing SaaS.</p><div className="quota-list">{configuration.quotas.map((quota) => <QuotaRow canManage={canManage} key={quota.key} onSaved={onSaved} quota={quota} />)}</div></section>;
}

export function CompanyConfigurationPage() {
  const [section, setSection] = useState<'branding' | 'company' | 'domains' | 'features' | 'quotas'>('company');
  const tenantId = useAdminSession((state) => state.session?.membership.tenantId ?? '');
  const hasPermission = useAdminSession((state) => state.hasPermission);
  const queryClient = useQueryClient();
  const query = useQuery({ queryFn: () => adminRequest<TenantCompanyConfiguration>('/v1/admin/company'), queryKey: adminCompanyKeys.all(tenantId) });
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  function onSaved(configuration: TenantCompanyConfiguration): void {
    queryClient.setQueryData(adminCompanyKeys.all(tenantId), configuration);
    void queryClient.invalidateQueries({ queryKey: ['tenant-runtime'] });
  }
  const sections = [
    ['company', 'Dados'],
    ['branding', 'Marca'],
    ['domains', 'Domínios'],
    ['features', 'Features'],
    ['quotas', 'Quotas'],
  ] as const;
  return (
    <div className="page page-narrow">
      <PageHeader eyebrow="Enterprise" subtitle="Configuração isolada, versionada e auditável da empresa atual." title="Empresa e marca" />
      <nav aria-label="Áreas de configuração da empresa" className="configuration-tabs">
        {sections.map(([key, label]) => (
          <button
            aria-current={section === key ? 'page' : undefined}
            className={section === key ? 'button configuration-tab-active' : 'button button-quiet'}
            key={key}
            onClick={() => setSection(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>
      {section === 'company' ? <CompanyFormSection canManage={hasPermission('tenant_configuration.manage')} configuration={query.data} onSaved={onSaved} /> : null}
      {section === 'branding' ? <BrandingFormSection canManage={hasPermission('tenant_branding.manage')} configuration={query.data} onSaved={onSaved} /> : null}
      {section === 'domains' ? <DomainsSection canManage={hasPermission('tenant_domains.manage')} configuration={query.data} onSaved={onSaved} /> : null}
      {section === 'features' ? <FeaturesSection canManage={hasPermission('tenant_features.manage')} configuration={query.data} onSaved={onSaved} /> : null}
      {section === 'quotas' ? <QuotasSection canManage={hasPermission('tenant_quotas.manage')} configuration={query.data} onSaved={onSaved} /> : null}
    </div>
  );
}
