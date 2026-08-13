import { randomUUID } from 'node:crypto';

import { EnvironmentSecretsProvider } from './secrets/environment-secrets.provider';
import { FileSecretsProvider } from './secrets/file-secrets.provider';
import {
  type RotatingSecret,
  type SecretName,
  type SecretsProvider,
} from './secrets/secrets-provider';

export type AppEnvironment = 'development' | 'test' | 'staging' | 'production';
type OcppAuthMode = 'basic' | 'none';
type DuplicateConnectionPolicy = 'replace' | 'reject';
export type PaymentsMode = 'disabled' | 'mock' | 'sandbox' | 'production';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type EventBusDriver = 'in-memory' | 'redis-streams';
export type AiProviderMode = 'disabled' | 'mock';

type EnvironmentSource = Readonly<Record<string, string | undefined>>;

export interface Environment {
  aiProvider: AiProviderMode;
  aiTimeoutMs: number;
  appVersion: string;
  backendInternalUrl: string;
  backupEnabled: boolean;
  buildCommit: string;
  buildTime: string;
  chargerSimulatorUrl: string;
  cookieDomain?: string;
  cookieSecure: boolean;
  corsOrigins: string[];
  csrfSecret: RotatingSecret;
  databaseUrl: string;
  defaultTenantSlug: string;
  eventBusDriver: EventBusDriver;
  gracefulShutdownTimeoutMs: number;
  healthCheckTimeoutMs: number;
  historyCursorSecret: string;
  historyCursorSecrets: RotatingSecret;
  httpPayloadLimit: string;
  httpRateLimitPerMinute: number;
  instanceId: string;
  instanceRegistryHeartbeatMs: number;
  instanceRegistryTtlMs: number;
  jwtAccessSecret: string;
  jwtAccessSecrets: RotatingSecret;
  jwtAccessTtl: string;
  logLevel: LogLevel;
  m2mAccessTtlSeconds: number;
  publicApiRateLimitPerMinute: number;
  maximumMoneyMinor: bigint;
  metricsAuthSecrets?: RotatingSecret;
  metricsEnabled: boolean;
  nodeEnv: AppEnvironment;
  ocppAuthMode: OcppAuthMode;
  ocppCommandTimeoutMs: number;
  ocppDuplicateConnectionPolicy: DuplicateConnectionPolicy;
  ocppEnabled: boolean;
  ocppHeartbeatIntervalSeconds: number;
  ocppIdleTimeoutMs: number;
  ocppMaxPayloadBytes: number;
  ocppMessageRateLimit: number;
  ocppRemoteCommandRateLimit: number;
  ocppPort: number;
  ocppOwnershipHeartbeatMs: number;
  ocppOwnershipLeaseMs: number;
  otelExporterOtlpTracesEndpoint?: string;
  otelServiceName: string;
  outboxBaseBackoffMs: number;
  outboxBatchSize: number;
  outboxLeaseMs: number;
  outboxMaxAttempts: number;
  outboxMaxBackoffMs: number;
  outboxPollIntervalMs: number;
  outboxStreamKey: string;
  outboxStreamMaxLength: number;
  outboxWorkerEnabled: boolean;
  outboxWorkerMetricsPort: number;
  outboxWorkerRequired: boolean;
  paymentReconciliationEnabled: boolean;
  paymentReconciliationIntervalMs: number;
  paymentWebhookSecret: string;
  paymentWebhookSecrets: RotatingSecret;
  paymentWebhookToleranceSeconds: number;
  paymentsMode: PaymentsMode;
  port: number;
  publicBaseUrl?: string;
  reportDirectory: string;
  reportExportBatchSize: number;
  reportExportEnabled: boolean;
  reportExportIntervalMs: number;
  reportExportMaxRows: number;
  reportExportStaleAfterMs: number;
  reportExportTtlHours: number;
  redisUrl: string;
  rateLimitEnabled: boolean;
  refreshTokenTtlDays: number;
  requireTls: boolean;
  retentionAuditLogDays: number;
  retentionBatchPauseMs: number;
  retentionBatchSize: number;
  retentionDlqDays: number;
  retentionDryRun: boolean;
  retentionEnabled: boolean;
  retentionIntervalMs: number;
  retentionInvitationDays: number;
  retentionMaxBatchesPerRun: number;
  retentionMeterValueDays: number;
  retentionOcppMessageDays: number;
  retentionOutboxPublishedDays: number;
  retentionRefreshTokenDays: number;
  retentionWebhookDays: number;
  schedulerEnabled: boolean;
  seedDemoData: boolean;
  secretsProvider: 'environment' | 'file';
  simulatorScenario: string;
  simulatorSecret: string;
  simulatorSecrets: RotatingSecret;
  swaggerEnabled: boolean;
  tracingEnabled: boolean;
  tracingSampleRatio: number;
  trustProxyHops: number;
  webhookBaseBackoffMs: number;
  webhookEncryptionSecrets: RotatingSecret;
  webhookMaxAttempts: number;
  webhookMaxBackoffMs: number;
  webhookPollIntervalMs: number;
  webhookTimeoutMs: number;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function fraction(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
    throw new Error(`${name} must be between 0 and 1.`);
  }
  return parsed;
}
function nonNegativeInteger(value: string | undefined, fallback: number, name: string): number {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer.`);
  }
  return parsed;
}

function booleanValue(value: string | undefined, fallback: boolean, name: string): boolean {
  if (value === undefined) return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`${name} must be true or false.`);
}

function oneOf<T extends string>(
  value: string | undefined,
  fallback: T,
  supported: readonly T[],
  name: string,
): T {
  const selected = (value ?? fallback) as T;
  if (!supported.includes(selected)) {
    throw new Error(`${name} has an unsupported value.`);
  }
  return selected;
}

function configuredCorsOrigins(
  value: string | undefined,
  appEnvironment: AppEnvironment,
): string[] {
  const origins = (value ?? 'http://localhost:4173,http://localhost:8081,http://localhost:19006')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length === 0 || origins.includes('*')) {
    throw new Error('CORS_ORIGINS must contain explicit origins; wildcard is forbidden.');
  }
  for (const origin of origins) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error('CORS_ORIGINS must contain valid absolute origins.');
    }
    if (parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('CORS_ORIGINS entries must not contain paths or unsupported protocols.');
    }
    if (
      !['development', 'test'].includes(appEnvironment) &&
      (parsed.protocol !== 'https:' || ['localhost', '127.0.0.1'].includes(parsed.hostname))
    ) {
      throw new Error('Staging and production CORS origins must use HTTPS and non-local hosts.');
    }
  }
  return origins;
}

function requiredUrl(
  value: string | undefined,
  fallback: string,
  name: string,
  production: boolean,
): string {
  if (production && !value) throw new Error(`${name} is required in staging and production.`);
  const selected = value ?? fallback;
  try {
    new URL(selected);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  return selected;
}

function requiredSecret(
  provider: SecretsProvider,
  name: SecretName,
  fallback: string,
  production: boolean,
): RotatingSecret {
  const configured = provider.getRotating(name);
  if (production && !configured) {
    throw new Error(`${name} is required in staging and production.`);
  }
  const selected =
    configured ?? ({ current: { keyId: 'development', value: fallback } } satisfies RotatingSecret);
  const unsafe = /change-me|replace-me|replace-with|development-|local-|demo|example|placeholder/i;
  if (production && (selected.current.value.length < 32 || unsafe.test(selected.current.value))) {
    throw new Error(`${name} must be a non-default secret with at least 32 characters.`);
  }
  if (
    selected.previous &&
    (selected.previous.value.length < 32 ||
      selected.previous.value === selected.current.value ||
      selected.previous.keyId === selected.current.keyId)
  ) {
    throw new Error(
      `${name}_PREVIOUS must use a distinct value and key ID with at least 32 characters.`,
    );
  }
  return selected;
}

function configuredCookieDomain(value: string | undefined): string | undefined {
  const selected = value?.trim();
  if (!selected) return undefined;
  if (
    selected.includes('/') ||
    selected.includes(':') ||
    !/^(?:\.?[A-Za-z0-9-]+)+(?:\.[A-Za-z0-9-]+)*$/.test(selected)
  ) {
    throw new Error('COOKIE_DOMAIN must be a hostname without scheme, port or path.');
  }
  return selected;
}

function payloadLimit(value: string | undefined): string {
  const selected = value ?? '100kb';
  if (!/^\d+(?:b|kb|mb)$/i.test(selected)) {
    throw new Error('HTTP_PAYLOAD_LIMIT must use b, kb or mb units.');
  }
  return selected;
}
function redisKey(value: string | undefined, fallback: string, name: string): string {
  const selected = value?.trim() || fallback;
  if (selected.length > 128 || !/^[A-Za-z0-9:._-]+$/.test(selected)) {
    throw new Error(`${name} must be a bounded Redis key.`);
  }
  return selected;
}

export function loadEnvironment(source: EnvironmentSource = process.env): Environment {
  const nodeEnv = oneOf<AppEnvironment>(
    source.NODE_ENV,
    'development',
    ['development', 'test', 'staging', 'production'],
    'NODE_ENV',
  );
  const production = nodeEnv === 'production';
  const deployed = nodeEnv === 'staging' || production;
  const aiProvider = oneOf<AiProviderMode>(
    source.AI_PROVIDER,
    deployed ? 'disabled' : 'mock',
    ['disabled', 'mock'],
    'AI_PROVIDER',
  );
  if (deployed && aiProvider === 'mock') {
    throw new Error('AI_PROVIDER=mock is restricted to development and test.');
  }
  const metricsEnabled = booleanValue(
    source.METRICS_ENABLED,
    nodeEnv !== 'test',
    'METRICS_ENABLED',
  );
  const secretsProvider = oneOf<'environment' | 'file'>(
    source.SECRETS_PROVIDER,
    'environment',
    ['environment', 'file'],
    'SECRETS_PROVIDER',
  );
  if (deployed && secretsProvider === 'file') {
    throw new Error('FileSecretsProvider is restricted to development and test.');
  }
  const secrets: SecretsProvider =
    secretsProvider === 'file'
      ? new FileSecretsProvider(source.SECRETS_FILE_DIRECTORY ?? '')
      : new EnvironmentSecretsProvider(source);
  const jwtAccessSecrets = requiredSecret(
    secrets,
    'JWT_ACCESS_SECRET',
    'development-jwt-secret-change-me',
    deployed,
  );
  const historyCursorSecrets = requiredSecret(
    secrets,
    'HISTORY_CURSOR_SECRET',
    'development-history-cursor-secret-change-me',
    deployed,
  );
  const paymentWebhookSecrets = requiredSecret(
    secrets,
    'PAYMENT_WEBHOOK_SECRET',
    'development-payment-webhook-secret-change-me',
    deployed,
  );
  const simulatorSecrets = requiredSecret(
    secrets,
    'SIMULATOR_SECRET',
    'development-simulator-secret-change-me',
    deployed,
  );
  const csrfSecret = requiredSecret(
    secrets,
    'CSRF_SECRET',
    'development-csrf-secret-change-me-now',
    deployed,
  );
  const webhookEncryptionSecrets = requiredSecret(
    secrets,
    'WEBHOOK_ENCRYPTION_KEY',
    'development-webhook-encryption-key-change-me',
    deployed,
  );
  const metricsAuthSecrets = metricsEnabled
    ? requiredSecret(
        secrets,
        'METRICS_AUTH_SECRET',
        'development-metrics-auth-secret-change-me',
        deployed,
      )
    : undefined;
  if (historyCursorSecrets.current.value === jwtAccessSecrets.current.value) {
    throw new Error('HISTORY_CURSOR_SECRET must differ from JWT_ACCESS_SECRET.');
  }

  const paymentsMode = oneOf<PaymentsMode>(
    source.PAYMENTS_MODE,
    'disabled',
    ['disabled', 'mock', 'sandbox', 'production'],
    'PAYMENTS_MODE',
  );
  if (paymentsMode === 'production') {
    throw new Error('PAYMENTS_MODE=production is blocked until a real provider is approved.');
  }
  if (production && paymentsMode !== 'disabled') {
    throw new Error('Production must keep payments disabled until a real provider is approved.');
  }
  if (nodeEnv === 'staging' && paymentsMode === 'mock') {
    throw new Error('Staging cannot use the mock payment provider.');
  }
  if (paymentsMode === 'sandbox' && !source.PAYMENT_WEBHOOK_SECRET) {
    throw new Error('Sandbox payments require PAYMENT_WEBHOOK_SECRET.');
  }

  const maximumMoneyMinor = BigInt(source.MAXIMUM_MONEY_MINOR ?? '100000000000');
  if (maximumMoneyMinor <= 0n) {
    throw new Error('MAXIMUM_MONEY_MINOR must be a positive integer.');
  }

  const seedDemoData = booleanValue(source.SEED_DEMO_DATA, false, 'SEED_DEMO_DATA');
  if (deployed && (seedDemoData || source.DEMO_USER_PASSWORD || source.DEMO_ADMIN_PASSWORD)) {
    throw new Error('Demo seed and demo passwords are forbidden in staging and production.');
  }
  const ocppAuthMode = oneOf<OcppAuthMode>(
    source.OCPP_AUTH_MODE,
    'basic',
    ['basic', 'none'],
    'OCPP_AUTH_MODE',
  );
  if (deployed && ocppAuthMode !== 'basic') {
    throw new Error('OCPP_AUTH_MODE=basic is required in staging and production.');
  }

  const cookieSecure = booleanValue(source.COOKIE_SECURE, deployed, 'COOKIE_SECURE');
  const requireTls = booleanValue(source.REQUIRE_TLS, deployed, 'REQUIRE_TLS');
  const publicBaseUrl = source.PUBLIC_BASE_URL
    ? requiredUrl(source.PUBLIC_BASE_URL, '', 'PUBLIC_BASE_URL', false)
    : undefined;
  if (requireTls && (!publicBaseUrl || !publicBaseUrl.startsWith('https://'))) {
    throw new Error('REQUIRE_TLS requires an HTTPS PUBLIC_BASE_URL.');
  }
  const tracingEnabled = booleanValue(source.TRACING_ENABLED, false, 'TRACING_ENABLED');
  const otelExporterOtlpTracesEndpoint = source.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
    ? requiredUrl(
        source.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
        '',
        'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
        false,
      )
    : undefined;
  if (deployed && tracingEnabled && !otelExporterOtlpTracesEndpoint) {
    throw new Error('Tracing requires OTEL_EXPORTER_OTLP_TRACES_ENDPOINT when deployed.');
  }
  if (
    deployed &&
    otelExporterOtlpTracesEndpoint &&
    !otelExporterOtlpTracesEndpoint.startsWith('https://')
  ) {
    throw new Error('Deployed OTLP trace export must use HTTPS.');
  }
  if (deployed && (!cookieSecure || !requireTls)) {
    throw new Error('Staging and production require TLS and Secure cookies.');
  }
  const rateLimitEnabled = booleanValue(source.RATE_LIMIT_ENABLED, true, 'RATE_LIMIT_ENABLED');
  if (deployed && !rateLimitEnabled) {
    throw new Error('Distributed rate limiting is required in staging and production.');
  }
  const trustProxyHops = nonNegativeInteger(source.TRUST_PROXY_HOPS, 0, 'TRUST_PROXY_HOPS');
  if (deployed && !source.TRUST_PROXY_HOPS) {
    throw new Error('TRUST_PROXY_HOPS must be explicitly configured in staging and production.');
  }

  const outboxWorkerEnabled = booleanValue(
    source.OUTBOX_WORKER_ENABLED,
    false,
    'OUTBOX_WORKER_ENABLED',
  );
  const eventBusDriver = oneOf<EventBusDriver>(
    source.EVENT_BUS_DRIVER,
    nodeEnv === 'test' ? 'in-memory' : 'redis-streams',
    ['in-memory', 'redis-streams'],
    'EVENT_BUS_DRIVER',
  );
  if (deployed && outboxWorkerEnabled && eventBusDriver !== 'redis-streams') {
    throw new Error('A deployed Outbox worker requires EVENT_BUS_DRIVER=redis-streams.');
  }
  const outboxBatchSize = positiveInteger(source.OUTBOX_BATCH_SIZE, 50, 'OUTBOX_BATCH_SIZE');
  if (outboxBatchSize > 500) throw new Error('OUTBOX_BATCH_SIZE must not exceed 500.');
  const outboxBaseBackoffMs = positiveInteger(
    source.OUTBOX_BASE_BACKOFF_MS,
    1_000,
    'OUTBOX_BASE_BACKOFF_MS',
  );
  const outboxMaxBackoffMs = positiveInteger(
    source.OUTBOX_MAX_BACKOFF_MS,
    5 * 60_000,
    'OUTBOX_MAX_BACKOFF_MS',
  );
  if (outboxBaseBackoffMs > outboxMaxBackoffMs) {
    throw new Error('OUTBOX_BASE_BACKOFF_MS must not exceed OUTBOX_MAX_BACKOFF_MS.');
  }
  const reportExportBatchSize = positiveInteger(
    source.REPORT_EXPORT_BATCH_SIZE,
    500,
    'REPORT_EXPORT_BATCH_SIZE',
  );
  if (reportExportBatchSize > 5_000) {
    throw new Error('REPORT_EXPORT_BATCH_SIZE must not exceed 5000.');
  }
  const reportExportMaxRows = positiveInteger(
    source.REPORT_EXPORT_MAX_ROWS,
    100_000,
    'REPORT_EXPORT_MAX_ROWS',
  );
  if (reportExportMaxRows > 1_000_000) {
    throw new Error('REPORT_EXPORT_MAX_ROWS must not exceed 1000000.');
  }
  const instanceRegistryHeartbeatMs = positiveInteger(
    source.INSTANCE_REGISTRY_HEARTBEAT_MS,
    10_000,
    'INSTANCE_REGISTRY_HEARTBEAT_MS',
  );
  const instanceRegistryTtlMs = positiveInteger(
    source.INSTANCE_REGISTRY_TTL_MS,
    30_000,
    'INSTANCE_REGISTRY_TTL_MS',
  );
  if (instanceRegistryTtlMs < instanceRegistryHeartbeatMs * 2) {
    throw new Error(
      'INSTANCE_REGISTRY_TTL_MS must be at least twice INSTANCE_REGISTRY_HEARTBEAT_MS.',
    );
  }
  const ocppOwnershipHeartbeatMs = positiveInteger(
    source.OCPP_OWNERSHIP_HEARTBEAT_MS,
    10_000,
    'OCPP_OWNERSHIP_HEARTBEAT_MS',
  );
  const ocppOwnershipLeaseMs = positiveInteger(
    source.OCPP_OWNERSHIP_LEASE_MS,
    30_000,
    'OCPP_OWNERSHIP_LEASE_MS',
  );
  if (ocppOwnershipLeaseMs < ocppOwnershipHeartbeatMs * 2) {
    throw new Error('OCPP_OWNERSHIP_LEASE_MS must be at least twice OCPP_OWNERSHIP_HEARTBEAT_MS.');
  }
  return {
    aiProvider,
    aiTimeoutMs: positiveInteger(source.AI_TIMEOUT_MS, 3_000, 'AI_TIMEOUT_MS'),
    appVersion: source.APP_VERSION ?? '0.1.0-dev',
    backendInternalUrl: requiredUrl(
      source.BACKEND_INTERNAL_URL,
      'http://localhost:8000',
      'BACKEND_INTERNAL_URL',
      false,
    ),
    backupEnabled: booleanValue(source.BACKUP_ENABLED, false, 'BACKUP_ENABLED'),
    buildCommit: source.BUILD_COMMIT ?? 'local',
    buildTime: source.BUILD_TIME ?? 'local',
    chargerSimulatorUrl: requiredUrl(
      source.CHARGER_SIMULATOR_URL,
      'http://localhost:8100',
      'CHARGER_SIMULATOR_URL',
      false,
    ),
    cookieDomain: configuredCookieDomain(source.COOKIE_DOMAIN),
    cookieSecure,
    corsOrigins: configuredCorsOrigins(source.CORS_ORIGINS, nodeEnv),
    csrfSecret,
    databaseUrl: requiredUrl(
      source.DATABASE_URL,
      'postgresql://solis:solis@localhost:5432/solis?schema=public',
      'DATABASE_URL',
      deployed,
    ),
    defaultTenantSlug: source.DEFAULT_TENANT_SLUG ?? 'solis',
    eventBusDriver,
    gracefulShutdownTimeoutMs: positiveInteger(
      source.GRACEFUL_SHUTDOWN_TIMEOUT_MS,
      30_000,
      'GRACEFUL_SHUTDOWN_TIMEOUT_MS',
    ),
    healthCheckTimeoutMs: positiveInteger(
      source.HEALTH_CHECK_TIMEOUT_MS,
      2_000,
      'HEALTH_CHECK_TIMEOUT_MS',
    ),
    historyCursorSecret: historyCursorSecrets.current.value,
    historyCursorSecrets,
    httpPayloadLimit: payloadLimit(source.HTTP_PAYLOAD_LIMIT),
    httpRateLimitPerMinute: positiveInteger(
      source.HTTP_RATE_LIMIT_PER_MINUTE,
      120,
      'HTTP_RATE_LIMIT_PER_MINUTE',
    ),
    instanceId: source.INSTANCE_ID?.trim() || randomUUID(),
    instanceRegistryHeartbeatMs,
    instanceRegistryTtlMs,
    jwtAccessSecret: jwtAccessSecrets.current.value,
    jwtAccessSecrets,
    jwtAccessTtl: source.JWT_ACCESS_TTL ?? '15m',
    logLevel: oneOf<LogLevel>(
      source.LOG_LEVEL,
      nodeEnv === 'test' ? 'error' : 'info',
      ['debug', 'info', 'warn', 'error'],
      'LOG_LEVEL',
    ),
    m2mAccessTtlSeconds: positiveInteger(
      source.M2M_ACCESS_TTL_SECONDS,
      300,
      'M2M_ACCESS_TTL_SECONDS',
    ),
    publicApiRateLimitPerMinute: positiveInteger(
      source.PUBLIC_API_RATE_LIMIT_PER_MINUTE,
      120,
      'PUBLIC_API_RATE_LIMIT_PER_MINUTE',
    ),
    maximumMoneyMinor,
    metricsAuthSecrets,
    metricsEnabled,
    nodeEnv,
    ocppAuthMode,
    ocppCommandTimeoutMs: positiveInteger(
      source.OCPP_COMMAND_TIMEOUT_MS,
      15_000,
      'OCPP_COMMAND_TIMEOUT_MS',
    ),
    ocppDuplicateConnectionPolicy: oneOf<DuplicateConnectionPolicy>(
      source.OCPP_DUPLICATE_CONNECTION_POLICY,
      'replace',
      ['replace', 'reject'],
      'OCPP_DUPLICATE_CONNECTION_POLICY',
    ),
    ocppEnabled: booleanValue(source.OCPP_ENABLED, true, 'OCPP_ENABLED'),
    ocppHeartbeatIntervalSeconds: positiveInteger(
      source.OCPP_HEARTBEAT_INTERVAL_SECONDS,
      60,
      'OCPP_HEARTBEAT_INTERVAL_SECONDS',
    ),
    ocppIdleTimeoutMs: positiveInteger(
      source.OCPP_IDLE_TIMEOUT_MS,
      120_000,
      'OCPP_IDLE_TIMEOUT_MS',
    ),
    ocppMaxPayloadBytes: positiveInteger(
      source.OCPP_MAX_PAYLOAD_BYTES,
      64 * 1024,
      'OCPP_MAX_PAYLOAD_BYTES',
    ),
    ocppMessageRateLimit: positiveInteger(
      source.OCPP_MESSAGE_RATE_LIMIT,
      120,
      'OCPP_MESSAGE_RATE_LIMIT',
    ),
    ocppRemoteCommandRateLimit: positiveInteger(
      source.OCPP_REMOTE_COMMAND_RATE_LIMIT,
      60,
      'OCPP_REMOTE_COMMAND_RATE_LIMIT',
    ),
    ocppPort: positiveInteger(source.OCPP_PORT, 9000, 'OCPP_PORT'),
    ocppOwnershipHeartbeatMs,
    ocppOwnershipLeaseMs,
    otelExporterOtlpTracesEndpoint,
    otelServiceName: source.OTEL_SERVICE_NAME?.trim() || 'solis-backend',
    outboxBaseBackoffMs,
    outboxBatchSize,
    outboxLeaseMs: positiveInteger(source.OUTBOX_LEASE_MS, 30_000, 'OUTBOX_LEASE_MS'),
    outboxMaxAttempts: positiveInteger(source.OUTBOX_MAX_ATTEMPTS, 8, 'OUTBOX_MAX_ATTEMPTS'),
    outboxMaxBackoffMs,
    outboxPollIntervalMs: positiveInteger(
      source.OUTBOX_POLL_INTERVAL_MS,
      1_000,
      'OUTBOX_POLL_INTERVAL_MS',
    ),
    outboxStreamKey: redisKey(source.OUTBOX_STREAM_KEY, 'solis:outbox:v1', 'OUTBOX_STREAM_KEY'),
    outboxStreamMaxLength: positiveInteger(
      source.OUTBOX_STREAM_MAX_LENGTH,
      100_000,
      'OUTBOX_STREAM_MAX_LENGTH',
    ),
    outboxWorkerEnabled,
    outboxWorkerMetricsPort: positiveInteger(
      source.OUTBOX_WORKER_METRICS_PORT,
      9_100,
      'OUTBOX_WORKER_METRICS_PORT',
    ),
    outboxWorkerRequired: booleanValue(
      source.OUTBOX_WORKER_REQUIRED,
      deployed,
      'OUTBOX_WORKER_REQUIRED',
    ),
    paymentReconciliationEnabled: booleanValue(
      source.PAYMENT_RECONCILIATION_ENABLED,
      false,
      'PAYMENT_RECONCILIATION_ENABLED',
    ),
    paymentReconciliationIntervalMs: positiveInteger(
      source.PAYMENT_RECONCILIATION_INTERVAL_MS,
      15 * 60_000,
      'PAYMENT_RECONCILIATION_INTERVAL_MS',
    ),
    paymentWebhookSecret: paymentWebhookSecrets.current.value,
    paymentWebhookSecrets,
    paymentWebhookToleranceSeconds: positiveInteger(
      source.PAYMENT_WEBHOOK_TOLERANCE_SECONDS,
      300,
      'PAYMENT_WEBHOOK_TOLERANCE_SECONDS',
    ),
    paymentsMode,
    port: positiveInteger(source.PORT, 8000, 'PORT'),
    publicBaseUrl,
    redisUrl: requiredUrl(source.REDIS_URL, 'redis://localhost:6379', 'REDIS_URL', deployed),
    rateLimitEnabled,
    reportDirectory: source.REPORT_DIRECTORY?.trim() || '.local/reports',
    reportExportBatchSize,
    reportExportEnabled: booleanValue(source.REPORT_EXPORT_ENABLED, true, 'REPORT_EXPORT_ENABLED'),
    reportExportIntervalMs: positiveInteger(
      source.REPORT_EXPORT_INTERVAL_MS,
      2_000,
      'REPORT_EXPORT_INTERVAL_MS',
    ),
    reportExportMaxRows,
    reportExportStaleAfterMs: positiveInteger(
      source.REPORT_EXPORT_STALE_AFTER_MS,
      15 * 60_000,
      'REPORT_EXPORT_STALE_AFTER_MS',
    ),
    reportExportTtlHours: positiveInteger(
      source.REPORT_EXPORT_TTL_HOURS,
      24,
      'REPORT_EXPORT_TTL_HOURS',
    ),
    refreshTokenTtlDays: positiveInteger(
      source.REFRESH_TOKEN_TTL_DAYS,
      30,
      'REFRESH_TOKEN_TTL_DAYS',
    ),
    requireTls,
    retentionAuditLogDays: nonNegativeInteger(
      source.RETENTION_AUDIT_LOG_DAYS,
      0,
      'RETENTION_AUDIT_LOG_DAYS',
    ),
    retentionBatchPauseMs: nonNegativeInteger(
      source.RETENTION_BATCH_PAUSE_MS,
      50,
      'RETENTION_BATCH_PAUSE_MS',
    ),
    retentionBatchSize: positiveInteger(source.RETENTION_BATCH_SIZE, 500, 'RETENTION_BATCH_SIZE'),
    retentionDlqDays: nonNegativeInteger(source.RETENTION_DLQ_DAYS, 0, 'RETENTION_DLQ_DAYS'),
    retentionDryRun: booleanValue(source.RETENTION_DRY_RUN, true, 'RETENTION_DRY_RUN'),
    retentionEnabled: booleanValue(source.RETENTION_ENABLED, false, 'RETENTION_ENABLED'),
    retentionIntervalMs: positiveInteger(
      source.RETENTION_INTERVAL_MS,
      86_400_000,
      'RETENTION_INTERVAL_MS',
    ),
    retentionInvitationDays: positiveInteger(
      source.RETENTION_INVITATION_DAYS,
      30,
      'RETENTION_INVITATION_DAYS',
    ),
    retentionMaxBatchesPerRun: positiveInteger(
      source.RETENTION_MAX_BATCHES_PER_RUN,
      20,
      'RETENTION_MAX_BATCHES_PER_RUN',
    ),
    retentionMeterValueDays: positiveInteger(
      source.RETENTION_METER_VALUE_DAYS,
      365,
      'RETENTION_METER_VALUE_DAYS',
    ),
    retentionOcppMessageDays: positiveInteger(
      source.RETENTION_OCPP_MESSAGE_DAYS,
      90,
      'RETENTION_OCPP_MESSAGE_DAYS',
    ),
    retentionOutboxPublishedDays: positiveInteger(
      source.RETENTION_OUTBOX_PUBLISHED_DAYS,
      30,
      'RETENTION_OUTBOX_PUBLISHED_DAYS',
    ),
    retentionRefreshTokenDays: positiveInteger(
      source.RETENTION_REFRESH_TOKEN_DAYS,
      30,
      'RETENTION_REFRESH_TOKEN_DAYS',
    ),
    retentionWebhookDays: positiveInteger(
      source.RETENTION_WEBHOOK_DAYS,
      180,
      'RETENTION_WEBHOOK_DAYS',
    ),
    schedulerEnabled: booleanValue(source.SCHEDULER_ENABLED, true, 'SCHEDULER_ENABLED'),
    seedDemoData,
    secretsProvider,
    simulatorScenario: source.SIMULATOR_SCENARIO ?? 'normal',
    simulatorSecret: simulatorSecrets.current.value,
    simulatorSecrets,
    swaggerEnabled: booleanValue(source.SWAGGER_ENABLED, !deployed, 'SWAGGER_ENABLED'),
    tracingEnabled,
    tracingSampleRatio: fraction(source.TRACING_SAMPLE_RATIO, 0.1, 'TRACING_SAMPLE_RATIO'),
    trustProxyHops,
    webhookBaseBackoffMs: positiveInteger(
      source.WEBHOOK_BASE_BACKOFF_MS,
      1_000,
      'WEBHOOK_BASE_BACKOFF_MS',
    ),
    webhookEncryptionSecrets,
    webhookMaxAttempts: positiveInteger(
      source.WEBHOOK_MAX_ATTEMPTS,
      8,
      'WEBHOOK_MAX_ATTEMPTS',
    ),
    webhookMaxBackoffMs: positiveInteger(
      source.WEBHOOK_MAX_BACKOFF_MS,
      5 * 60_000,
      'WEBHOOK_MAX_BACKOFF_MS',
    ),
    webhookPollIntervalMs: positiveInteger(
      source.WEBHOOK_POLL_INTERVAL_MS,
      1_000,
      'WEBHOOK_POLL_INTERVAL_MS',
    ),
    webhookTimeoutMs: positiveInteger(
      source.WEBHOOK_TIMEOUT_MS,
      5_000,
      'WEBHOOK_TIMEOUT_MS',
    ),
  };
}

export const environment: Environment = loadEnvironment();
