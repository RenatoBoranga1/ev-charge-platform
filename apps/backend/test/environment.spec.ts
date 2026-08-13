import { loadEnvironment } from '../src/config/environment';

const secure = (character: string): string => character.repeat(48);

function productionEnvironment(): Record<string, string> {
  return {
    COOKIE_SECURE: 'true',
    CORS_ORIGINS: 'https://admin.solis.example,https://app.solis.example',
    CSRF_SECRET: secure('c'),
    DATABASE_URL: 'postgresql://solis:password@postgres:5432/solis?schema=public',
    HISTORY_CURSOR_SECRET: secure('h'),
    JWT_ACCESS_SECRET: secure('j'),
    METRICS_AUTH_SECRET: secure('m'),
    NODE_ENV: 'production',
    OCPP_AUTH_MODE: 'basic',
    PAYMENT_WEBHOOK_SECRET: secure('p'),
    PAYMENTS_MODE: 'disabled',
    PUBLIC_BASE_URL: 'https://api.solis.example',
    REDIS_URL: 'rediss://redis.example:6380',
    REQUIRE_TLS: 'true',
    SIMULATOR_SECRET: secure('s'),
    TRUST_PROXY_HOPS: '1',
    WEBHOOK_ENCRYPTION_KEY: secure('w'),
  };
}

describe('loadEnvironment', () => {
  it('keeps explicit local defaults in development', () => {
    const result = loadEnvironment({ NODE_ENV: 'development' });

    expect(result.nodeEnv).toBe('development');
    expect(result.cookieSecure).toBe(false);
    expect(result.requireTls).toBe(false);
    expect(result.swaggerEnabled).toBe(true);
    expect(result.databaseUrl).toContain('localhost:5432');
  });

  it('loads a complete fail-closed production profile', () => {
    const result = loadEnvironment(productionEnvironment());

    expect(result.nodeEnv).toBe('production');
    expect(result.cookieSecure).toBe(true);
    expect(result.requireTls).toBe(true);
    expect(result.swaggerEnabled).toBe(false);
    expect(result.trustProxyHops).toBe(1);
    expect(result.outboxWorkerRequired).toBe(true);
  });

  it('keeps staging production-like and rejects local-only providers', () => {
    const staging = {
      ...productionEnvironment(),
      NODE_ENV: 'staging',
      PAYMENTS_MODE: 'sandbox',
    };

    const result = loadEnvironment(staging);
    expect(result.nodeEnv).toBe('staging');
    expect(result.cookieSecure).toBe(true);
    expect(result.swaggerEnabled).toBe(false);
    expect(() => loadEnvironment({ ...staging, PAYMENTS_MODE: 'mock' })).toThrow(
      'Staging cannot use the mock payment provider.',
    );
    expect(() => loadEnvironment({ ...staging, SECRETS_PROVIDER: 'file' })).toThrow(
      'FileSecretsProvider is restricted to development and test.',
    );
  });

  it('requires protected metrics authentication in deployed environments', () => {
    const input = productionEnvironment();
    delete input.METRICS_AUTH_SECRET;
    expect(() => loadEnvironment(input)).toThrow(
      'METRICS_AUTH_SECRET is required in staging and production.',
    );
    delete input.METRICS_ENABLED;
    expect(() => loadEnvironment({ ...input, METRICS_ENABLED: 'false' })).not.toThrow();
  });
  it('rejects incomplete production infrastructure configuration', () => {
    const input = productionEnvironment();
    delete input.DATABASE_URL;
    expect(() => loadEnvironment(input)).toThrow(
      'DATABASE_URL is required in staging and production.',
    );
  });

  it('rejects missing and known-default production secrets', () => {
    const missing = productionEnvironment();
    delete missing.JWT_ACCESS_SECRET;
    expect(() => loadEnvironment(missing)).toThrow(
      'JWT_ACCESS_SECRET is required in staging and production.',
    );

    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        JWT_ACCESS_SECRET: 'local-secret-change-me-with-more-than-32-characters',
      }),
    ).toThrow('JWT_ACCESS_SECRET must be a non-default secret');
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        JWT_ACCESS_SECRET: 'replace-with-at-least-32-characters',
      }),
    ).toThrow('JWT_ACCESS_SECRET must be a non-default secret');
  });

  it('rejects reused or weak previous secrets', () => {
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        JWT_ACCESS_SECRET_PREVIOUS: secure('j'),
        JWT_ACCESS_SECRET_PREVIOUS_EXPIRES_AT: '2099-01-01T00:00:00.000Z',
      }),
    ).toThrow('JWT_ACCESS_SECRET_PREVIOUS must use a distinct value and key ID');
  });

  it('rejects a reused rotation key ID', () => {
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        JWT_ACCESS_SECRET_KEY_ID: 'same-id',
        JWT_ACCESS_SECRET_PREVIOUS: secure('o'),
        JWT_ACCESS_SECRET_PREVIOUS_EXPIRES_AT: '2099-01-01T00:00:00.000Z',
        JWT_ACCESS_SECRET_PREVIOUS_KEY_ID: 'same-id',
      }),
    ).toThrow('distinct value and key ID');
  });

  it('rejects wildcard, invalid and insecure production origins', () => {
    expect(() => loadEnvironment({ ...productionEnvironment(), CORS_ORIGINS: '*' })).toThrow(
      'wildcard is forbidden',
    );
    expect(() =>
      loadEnvironment({ ...productionEnvironment(), CORS_ORIGINS: 'not-an-origin' }),
    ).toThrow('valid absolute origins');
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        CORS_ORIGINS: 'http://localhost:4173',
      }),
    ).toThrow('Staging and production CORS origins must use HTTPS');
    expect(() =>
      loadEnvironment({
        NODE_ENV: 'development',
        CORS_ORIGINS: 'https://admin.solis.example/path',
      }),
    ).toThrow('must not contain paths');
  });

  it('requires an explicit HTTPS public URL whenever TLS enforcement is enabled', () => {
    expect(() => loadEnvironment({ REQUIRE_TLS: 'true' })).toThrow(
      'REQUIRE_TLS requires an HTTPS PUBLIC_BASE_URL.',
    );
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        PUBLIC_BASE_URL: 'http://api.solis.example',
      }),
    ).toThrow('REQUIRE_TLS requires an HTTPS PUBLIC_BASE_URL.');
  });

  it('rejects insecure production cookies or transport', () => {
    expect(() => loadEnvironment({ ...productionEnvironment(), COOKIE_SECURE: 'false' })).toThrow(
      'Staging and production require TLS and Secure cookies.',
    );
    expect(() => loadEnvironment({ ...productionEnvironment(), REQUIRE_TLS: 'false' })).toThrow(
      'Staging and production require TLS and Secure cookies.',
    );
    expect(() => loadEnvironment({ ...productionEnvironment(), TRUST_PROXY_HOPS: '' })).toThrow(
      'TRUST_PROXY_HOPS must be explicitly configured',
    );
  });

  it('rejects mock providers, demo data and anonymous OCPP in production', () => {
    expect(() => loadEnvironment({ ...productionEnvironment(), AI_PROVIDER: 'mock' })).toThrow(
      'AI_PROVIDER=mock is restricted',
    );
    expect(() => loadEnvironment({ ...productionEnvironment(), PAYMENTS_MODE: 'mock' })).toThrow(
      'Production must keep payments disabled',
    );
    expect(() => loadEnvironment({ ...productionEnvironment(), SEED_DEMO_DATA: 'true' })).toThrow(
      'Demo seed and demo passwords are forbidden',
    );
    expect(() => loadEnvironment({ ...productionEnvironment(), OCPP_AUTH_MODE: 'none' })).toThrow(
      'OCPP_AUTH_MODE=basic is required',
    );
  });

  it('keeps external AI optional and bounded', () => {
    expect(loadEnvironment({ NODE_ENV: 'test' })).toMatchObject({
      aiProvider: 'mock',
      aiTimeoutMs: 3000,
    });
    expect(loadEnvironment(productionEnvironment()).aiProvider).toBe('disabled');
    expect(() => loadEnvironment({ AI_PROVIDER: 'external' })).toThrow(
      'AI_PROVIDER has an unsupported value.',
    );
  });

  it('keeps real payment production mode blocked', () => {
    expect(() =>
      loadEnvironment({ ...productionEnvironment(), PAYMENTS_MODE: 'production' }),
    ).toThrow('PAYMENTS_MODE=production is blocked');
  });

  it('requires a webhook secret for sandbox payments', () => {
    expect(() =>
      loadEnvironment({
        NODE_ENV: 'development',
        PAYMENTS_MODE: 'sandbox',
        PAYMENT_WEBHOOK_SECRET: undefined,
      }),
    ).toThrow('Sandbox payments require PAYMENT_WEBHOOK_SECRET.');
  });

  it('requires dedicated webhook encryption material in deployed environments', () => {
    const input = productionEnvironment();
    delete input.WEBHOOK_ENCRYPTION_KEY;
    expect(() => loadEnvironment(input)).toThrow(
      'WEBHOOK_ENCRYPTION_KEY is required in staging and production.',
    );
    expect(loadEnvironment(productionEnvironment()).webhookEncryptionSecrets.current.value)
      .toBe(secure('w'));
  });

  it('validates deployed trace export and sample ratio', () => {
    expect(() => loadEnvironment({ ...productionEnvironment(), TRACING_ENABLED: 'true' })).toThrow(
      'Tracing requires OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
    );
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'http://collector:4318/v1/traces',
        TRACING_ENABLED: 'true',
      }),
    ).toThrow('Deployed OTLP trace export must use HTTPS.');
    expect(() => loadEnvironment({ TRACING_SAMPLE_RATIO: '1.1' })).toThrow(
      'TRACING_SAMPLE_RATIO must be between 0 and 1.',
    );
    expect(
      loadEnvironment({
        ...productionEnvironment(),
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'https://collector.example/v1/traces',
        TRACING_ENABLED: 'true',
        TRACING_SAMPLE_RATIO: '0.25',
      }).tracingSampleRatio,
    ).toBe(0.25);
  });
  it('validates the Outbox worker and bounded Redis event bus configuration', () => {
    expect(() =>
      loadEnvironment({
        ...productionEnvironment(),
        EVENT_BUS_DRIVER: 'in-memory',
        OUTBOX_WORKER_ENABLED: 'true',
      }),
    ).toThrow('A deployed Outbox worker requires EVENT_BUS_DRIVER=redis-streams.');
    expect(() => loadEnvironment({ OUTBOX_BATCH_SIZE: '501' })).toThrow(
      'OUTBOX_BATCH_SIZE must not exceed 500.',
    );
    expect(() =>
      loadEnvironment({ OUTBOX_BASE_BACKOFF_MS: '2000', OUTBOX_MAX_BACKOFF_MS: '1000' }),
    ).toThrow('OUTBOX_BASE_BACKOFF_MS must not exceed OUTBOX_MAX_BACKOFF_MS.');
    expect(() => loadEnvironment({ OUTBOX_STREAM_KEY: 'unsafe key' })).toThrow(
      'OUTBOX_STREAM_KEY must be a bounded Redis key.',
    );

    const configured = loadEnvironment({
      EVENT_BUS_DRIVER: 'in-memory',
      NODE_ENV: 'test',
      OUTBOX_BASE_BACKOFF_MS: '250',
      OUTBOX_BATCH_SIZE: '25',
      OUTBOX_LEASE_MS: '12000',
      OUTBOX_MAX_ATTEMPTS: '5',
      OUTBOX_MAX_BACKOFF_MS: '5000',
      OUTBOX_POLL_INTERVAL_MS: '500',
      OUTBOX_STREAM_MAX_LENGTH: '20000',
    });
    expect(configured).toMatchObject({
      eventBusDriver: 'in-memory',
      outboxBaseBackoffMs: 250,
      outboxBatchSize: 25,
      outboxLeaseMs: 12000,
      outboxMaxAttempts: 5,
      outboxMaxBackoffMs: 5000,
      outboxPollIntervalMs: 500,
      outboxStreamKey: 'solis:outbox:v1',
      outboxStreamMaxLength: 20000,
    });
  });
  it('validates distributed registry and ownership lease windows', () => {
    expect(() =>
      loadEnvironment({
        INSTANCE_REGISTRY_HEARTBEAT_MS: '1000',
        INSTANCE_REGISTRY_TTL_MS: '1999',
      }),
    ).toThrow('INSTANCE_REGISTRY_TTL_MS must be at least twice');
    expect(() =>
      loadEnvironment({
        OCPP_OWNERSHIP_HEARTBEAT_MS: '1000',
        OCPP_OWNERSHIP_LEASE_MS: '1999',
      }),
    ).toThrow('OCPP_OWNERSHIP_LEASE_MS must be at least twice');

    expect(
      loadEnvironment({
        INSTANCE_REGISTRY_HEARTBEAT_MS: '5000',
        INSTANCE_REGISTRY_TTL_MS: '15000',
        OCPP_OWNERSHIP_HEARTBEAT_MS: '4000',
        OCPP_OWNERSHIP_LEASE_MS: '12000',
      }),
    ).toMatchObject({
      instanceRegistryHeartbeatMs: 5000,
      instanceRegistryTtlMs: 15000,
      ocppOwnershipHeartbeatMs: 4000,
      ocppOwnershipLeaseMs: 12000,
    });
  });

  it('validates safe retention defaults and explicit policy overrides', () => {
    expect(() => loadEnvironment({ RETENTION_BATCH_SIZE: '0' })).toThrow(
      'RETENTION_BATCH_SIZE must be a positive integer.',
    );
    expect(() => loadEnvironment({ RETENTION_AUDIT_LOG_DAYS: '-1' })).toThrow(
      'RETENTION_AUDIT_LOG_DAYS must be a non-negative integer.',
    );
    expect(
      loadEnvironment({ RETENTION_DLQ_DAYS: '365', RETENTION_DRY_RUN: 'false' }),
    ).toMatchObject({
      retentionAuditLogDays: 0,
      retentionBatchSize: 500,
      retentionDlqDays: 365,
      retentionDryRun: false,
      retentionMaxBatchesPerRun: 20,
    });
  });
  it('validates booleans, integers, money and payload units', () => {
    expect(() => loadEnvironment({ METRICS_ENABLED: 'yes' })).toThrow(
      'METRICS_ENABLED must be true or false.',
    );
    expect(() => loadEnvironment({ PORT: '0' })).toThrow('PORT must be a positive integer.');
    expect(() => loadEnvironment({ TRUST_PROXY_HOPS: '-1' })).toThrow(
      'TRUST_PROXY_HOPS must be a non-negative integer.',
    );
    expect(() => loadEnvironment({ MAXIMUM_MONEY_MINOR: '0' })).toThrow(
      'MAXIMUM_MONEY_MINOR must be a positive integer.',
    );
    expect(() => loadEnvironment({ HTTP_PAYLOAD_LIMIT: 'large' })).toThrow(
      'HTTP_PAYLOAD_LIMIT must use b, kb or mb units.',
    );
  });

  it('validates enumerations, URLs and cookie domains without leaking values', () => {
    expect(() => loadEnvironment({ NODE_ENV: 'preview' })).toThrow(
      'NODE_ENV has an unsupported value.',
    );
    expect(() => loadEnvironment({ REDIS_URL: 'redis host' })).toThrow(
      'REDIS_URL must be a valid URL.',
    );
    expect(() => loadEnvironment({ COOKIE_DOMAIN: 'https://solis.example' })).toThrow(
      'COOKIE_DOMAIN must be a hostname',
    );
  });
});
