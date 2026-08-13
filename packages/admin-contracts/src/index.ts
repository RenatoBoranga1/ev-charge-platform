export const adminRoles = [
  'TENANT_ADMIN',
  'OPERATIONS_MANAGER',
  'STATION_OPERATOR',
  'FINANCE_ANALYST',
  'SUPPORT_AGENT',
  'VIEWER',
] as const;

export type AdminRole = (typeof adminRoles)[number];

export const adminPermissions = [
  'stations.read',
  'stations.create',
  'stations.update',
  'stations.archive',
  'charge_points.read',
  'charge_points.manage',
  'evses.read',
  'evses.manage',
  'connectors.read',
  'connectors.manage',
  'tariffs.read',
  'tariffs.create',
  'tariffs.publish',
  'tariffs.archive',
  'sessions.read',
  'sessions.remote_start',
  'sessions.remote_stop',
  'reservations.read',
  'reservations.manage',
  'notifications.read',
  'notifications.retry',
  'support.read',
  'support.manage',
  'support.internal_notes',
  'ocpp.reset',
  'ocpp.unlock_connector',
  'ocpp.change_availability',
  'ocpp.read_configuration',
  'drivers.read',
  'drivers.block',
  'drivers.unblock',
  'payments.read',
  'payments.refund',
  'payments.reconcile',
  'reports.read',
  'reports.export',
  'users.read',
  'users.invite',
  'users.assign_roles',
  'users.disable',
  'audit.read',
  'operations.read',
  'operations.retry',
  'operations.backup.read',
  'operations.outbox.read',
  'operations.outbox.retry',
  'operations.outbox.discard',
  'smart_features.read',
  'tenant_configuration.read',
  'tenant_configuration.manage',
  'tenant_branding.read',
  'tenant_branding.manage',
  'tenant_domains.read',
  'tenant_domains.manage',
  'tenant_features.read',
  'tenant_features.manage',
  'tenant_quotas.read',
  'tenant_quotas.manage',
  'service_accounts.read',
  'service_accounts.manage',
  'service_accounts.credentials.rotate',
  'webhooks.read',
  'webhooks.manage',
  'webhooks.redeliver',
] as const;

export type AdminPermission = (typeof adminPermissions)[number];

const readOnlyPermissions: AdminPermission[] = [
  'stations.read',
  'charge_points.read',
  'evses.read',
  'connectors.read',
  'tariffs.read',
  'sessions.read',
  'reservations.read',
  'notifications.read',
  'support.read',
  'drivers.read',
  'payments.read',
  'reports.read',
  'smart_features.read',
];

export const permissionsByRole: Record<AdminRole, readonly AdminPermission[]> = {
  TENANT_ADMIN: adminPermissions,
  OPERATIONS_MANAGER: adminPermissions.filter(
    (permission) =>
      !permission.startsWith('users.') &&
      !permission.startsWith('tenant_') &&
      !permission.startsWith('service_accounts.') &&
      !permission.startsWith('webhooks.') &&
      permission !== 'payments.refund' &&
      permission !== 'audit.read',
  ),
  STATION_OPERATOR: [
    ...readOnlyPermissions.filter((permission) => permission !== 'payments.read'),
    'stations.update',
    'charge_points.manage',
    'evses.manage',
    'connectors.manage',
    'sessions.remote_start',
    'sessions.remote_stop',
    'reservations.manage',
  ],
  FINANCE_ANALYST: [
    'payments.read',
    'payments.refund',
    'payments.reconcile',
    'reports.read',
    'reports.export',
    'sessions.read',
    'reservations.read',
    'audit.read',
  ],
  SUPPORT_AGENT: [
    'drivers.read',
    'drivers.block',
    'drivers.unblock',
    'sessions.read',
    'payments.read',
    'stations.read',
    'charge_points.read',
    'evses.read',
    'connectors.read',
    'reservations.read',
    'reservations.manage',
    'notifications.read',
    'support.read',
    'support.manage',
    'support.internal_notes',
  ],
  VIEWER: readOnlyPermissions,
};

export const remoteCommandTypes = [
  'REMOTE_START',
  'REMOTE_STOP',
  'RESET',
  'UNLOCK_CONNECTOR',
  'CHANGE_AVAILABILITY',
  'GET_CONFIGURATION',
] as const;

export type RemoteCommandType = (typeof remoteCommandTypes)[number];

export const supportedRemoteCommandTypes: readonly RemoteCommandType[] = [
  'REMOTE_START',
  'REMOTE_STOP',
];

export interface CursorPage<T> {
  data: T[];
  nextCursor: string | null;
}

export interface AdminSession {
  accessToken: string;
  expiresInSeconds: number;
  membership: {
    id: string;
    name: string;
    permissions: AdminPermission[];
    roles: AdminRole[];
    tenantId: string;
    tenantName: string;
  };
}

export interface AdminMetric {
  label: string;
  value: number | string;
  trend?: number | null;
}

export const m2mScopes = [
  'stations:read',
  'connectors:read',
  'sessions:read',
  'sessions:write',
  'reservations:read',
  'payments:read',
  'reports:read',
] as const;

export type M2MScope = (typeof m2mScopes)[number];
export type ServiceAccountStatus = 'ACTIVE' | 'DISABLED' | 'REVOKED';
export type ServiceAccountCredentialStatus = 'ACTIVE' | 'REVOKED';

export interface ServiceAccountCredentialView {
  clientId: string;
  createdAt: string;
  expiresAt: string | null;
  id: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  status: ServiceAccountCredentialStatus;
}

export interface ServiceAccountView {
  createdAt: string;
  description: string | null;
  id: string;
  lastUsedAt: string | null;
  name: string;
  revokedAt: string | null;
  scopes: M2MScope[];
  status: ServiceAccountStatus;
  updatedAt: string;
  version: number;
}

export interface ServiceAccountDetail extends ServiceAccountView {
  credentials: ServiceAccountCredentialView[];
}

export interface CreatedServiceAccountCredential {
  clientId: string;
  credentialId: string;
  expiresAt: string | null;
  clientSecret: string;
}

export interface M2MTokenRequest {
  client_id: string;
  client_secret: string;
  grant_type: 'client_credentials';
  scope?: string;
}

export interface M2MTokenResponse {
  access_token: string;
  expires_in: number;
  scope: string;
  token_type: 'Bearer';
}

export const publicWebhookEventTypes = [
  'charging.session.started',
  'charging.session.updated',
  'charging.session.completed',
  'charger.status.changed',
  'payment.completed',
  'payment.failed',
] as const;
export type PublicWebhookEventType = (typeof publicWebhookEventTypes)[number];
export type WebhookEndpointStatus = 'ACTIVE' | 'DISABLED' | 'REVOKED';
export type WebhookDeliveryStatus = 'PENDING' | 'PROCESSING' | 'DELIVERED' | 'FAILED' | 'DEAD_LETTER';

export interface WebhookEndpointView {
  createdAt: string;
  eventTypes: PublicWebhookEventType[];
  id: string;
  lastDeliveredAt: string | null;
  name: string;
  status: WebhookEndpointStatus;
  updatedAt: string;
  url: string;
  version: number;
}

export interface CreatedWebhookSecret {
  endpoint: WebhookEndpointView;
  secret: string;
}

export interface WebhookDeliveryView {
  attempts: number;
  createdAt: string;
  deliveredAt: string | null;
  endpointId: string;
  eventType: PublicWebhookEventType;
  id: string;
  lastError: string | null;
  responseStatus: number | null;
  status: WebhookDeliveryStatus;
}

export interface PublicCursorPage<T> {
  data: T[];
  meta: { hasMore: boolean; nextCursor: string | null };
}

export const tenantFeatureKeys = [
  'RESERVATIONS',
  'WALLET',
  'SMART_FEATURES',
  'ASSISTANT',
  'SUPPORT',
  'PUBLIC_API',
  'WEBHOOKS',
  'INTEGRATIONS',
] as const;

export type TenantFeatureKey = (typeof tenantFeatureKeys)[number];

export const tenantQuotaKeys = [
  'USERS',
  'OPERATORS',
  'STATIONS',
  'CHARGING_SESSIONS',
  'PUBLIC_API_REQUESTS',
  'WEBHOOK_ENDPOINTS',
  'REPORT_EXPORTS',
  'AI_REQUESTS',
] as const;

export type TenantQuotaKey = (typeof tenantQuotaKeys)[number];
export type TenantQuotaPeriod = 'STATIC' | 'DAILY' | 'MONTHLY';
export type TenantThemeMode = 'DARK' | 'LIGHT' | 'SYSTEM';

export interface TenantBrandingConfiguration {
  accentColor: string;
  commercialName: string;
  defaultTheme: TenantThemeMode;
  faviconUrl: string | null;
  loginSubtitle: string | null;
  loginTitle: string | null;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  sustainabilityColor: string;
  symbolUrl: string | null;
  version: number;
}

export interface TenantDomainConfiguration {
  hostname: string;
  id: string;
  isPrimary: boolean;
  status: 'ACTIVE' | 'DISABLED' | 'PENDING';
  verifiedAt: string | null;
  version: number;
}

export interface TenantFeatureConfiguration {
  enabled: boolean;
  key: TenantFeatureKey;
  version: number;
}

export interface TenantQuotaConfiguration {
  enforced: boolean;
  key: TenantQuotaKey;
  limit: number;
  period: TenantQuotaPeriod;
  usage: number;
  version: number;
  warningThresholdPercent: number;
}

export interface TenantCompanyConfiguration {
  branding: TenantBrandingConfiguration;
  currency: string;
  domains: TenantDomainConfiguration[];
  features: TenantFeatureConfiguration[];
  id: string;
  institutional: {
    address: string | null;
    registrationNumber: string | null;
    websiteUrl: string | null;
  };
  legalName: string | null;
  locale: string;
  name: string;
  quotas: TenantQuotaConfiguration[];
  slug: string;
  support: {
    email: string | null;
    phone: string | null;
    websiteUrl: string | null;
  };
  timezone: string;
  version: number;
}

export interface TenantRuntimeConfiguration {
  branding: Omit<TenantBrandingConfiguration, 'version'>;
  enabledFeatures: TenantFeatureKey[];
  locale: string;
  support: {
    email: string | null;
    phone: string | null;
    websiteUrl: string | null;
  };
  timezone: string;
}
