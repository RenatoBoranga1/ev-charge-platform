-- Phase 10 / Stage 5: tenant-owned white-label configuration.
-- Rolling-safe expand/backfill: existing JSON columns remain available during rollout.

CREATE TYPE "TenantFeatureKey" AS ENUM (
  'RESERVATIONS',
  'WALLET',
  'SMART_FEATURES',
  'ASSISTANT',
  'SUPPORT',
  'PUBLIC_API',
  'WEBHOOKS',
  'INTEGRATIONS'
);

CREATE TYPE "TenantQuotaKey" AS ENUM (
  'USERS',
  'OPERATORS',
  'STATIONS',
  'CHARGING_SESSIONS',
  'PUBLIC_API_REQUESTS',
  'WEBHOOK_ENDPOINTS',
  'REPORT_EXPORTS',
  'AI_REQUESTS'
);

CREATE TYPE "TenantQuotaPeriod" AS ENUM ('STATIC', 'DAILY', 'MONTHLY');

CREATE TABLE "tenant_brandings" (
  "tenant_id" UUID NOT NULL,
  "commercial_name" VARCHAR(120),
  "default_theme" VARCHAR(10) NOT NULL DEFAULT 'SYSTEM',
  "login_title" VARCHAR(120),
  "login_subtitle" VARCHAR(240),
  "logo_url" VARCHAR(2048),
  "symbol_url" VARCHAR(2048),
  "favicon_url" VARCHAR(2048),
  "primary_color" CHAR(7) NOT NULL DEFAULT '#0057A8',
  "secondary_color" CHAR(7) NOT NULL DEFAULT '#071A38',
  "accent_color" CHAR(7) NOT NULL DEFAULT '#FBC756',
  "sustainability_color" CHAR(7) NOT NULL DEFAULT '#66B032',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "tenant_brandings_pkey" PRIMARY KEY ("tenant_id"),
  CONSTRAINT "tenant_brandings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "tenant_brandings_primary_color_check" CHECK ("primary_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "tenant_brandings_secondary_color_check" CHECK ("secondary_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "tenant_brandings_accent_color_check" CHECK ("accent_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "tenant_brandings_sustainability_color_check" CHECK ("sustainability_color" ~ '^#[0-9A-Fa-f]{6}$'),
  CONSTRAINT "tenant_brandings_default_theme_check" CHECK ("default_theme" IN ('SYSTEM', 'LIGHT', 'DARK')),
  CONSTRAINT "tenant_brandings_version_check" CHECK ("version" > 0)
);

CREATE TABLE "tenant_feature_flags" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "key" "TenantFeatureKey" NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "configuration" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "tenant_feature_flags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_feature_flags_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "tenant_feature_flags_version_check" CHECK ("version" > 0)
);

CREATE UNIQUE INDEX "tenant_feature_flags_tenant_id_key_key" ON "tenant_feature_flags"("tenant_id", "key");
CREATE INDEX "tenant_feature_flags_tenant_id_enabled_idx" ON "tenant_feature_flags"("tenant_id", "enabled");

CREATE TABLE "tenant_quotas" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "key" "TenantQuotaKey" NOT NULL,
  "limit" INTEGER NOT NULL,
  "period" "TenantQuotaPeriod" NOT NULL DEFAULT 'STATIC',
  "warning_threshold_percent" INTEGER NOT NULL DEFAULT 80,
  "enforced" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "tenant_quotas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_quotas_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "tenant_quotas_limit_check" CHECK ("limit" >= 0),
  CONSTRAINT "tenant_quotas_warning_threshold_check" CHECK ("warning_threshold_percent" BETWEEN 1 AND 100),
  CONSTRAINT "tenant_quotas_version_check" CHECK ("version" > 0)
);

CREATE UNIQUE INDEX "tenant_quotas_tenant_id_key_key" ON "tenant_quotas"("tenant_id", "key");
CREATE INDEX "tenant_quotas_tenant_id_enforced_idx" ON "tenant_quotas"("tenant_id", "enforced");

INSERT INTO "tenant_brandings" ("tenant_id", "commercial_name")
SELECT "id", "name" FROM "tenants"
ON CONFLICT ("tenant_id") DO NOTHING;

INSERT INTO "tenant_feature_flags" ("tenant_id", "key", "enabled")
SELECT tenant."id", feature."key"::"TenantFeatureKey",
  CASE feature."key"
    WHEN 'RESERVATIONS' THEN CASE
      WHEN lower(tenant."feature_configuration" ->> 'reservations') IN ('true', 'false')
        THEN (tenant."feature_configuration" ->> 'reservations')::boolean
      ELSE true
    END
    WHEN 'SMART_FEATURES' THEN CASE
      WHEN lower(tenant."feature_configuration" ->> 'smartFeatures') IN ('true', 'false')
        THEN (tenant."feature_configuration" ->> 'smartFeatures')::boolean
      ELSE true
    END
    WHEN 'WALLET' THEN true
    WHEN 'SUPPORT' THEN true
    ELSE false
  END
FROM "tenants" tenant
CROSS JOIN (VALUES
  ('RESERVATIONS'), ('WALLET'), ('SMART_FEATURES'), ('ASSISTANT'),
  ('SUPPORT'), ('PUBLIC_API'), ('WEBHOOKS'), ('INTEGRATIONS')
) AS feature("key")
ON CONFLICT ("tenant_id", "key") DO NOTHING;

INSERT INTO "tenant_quotas" ("tenant_id", "key", "limit", "period")
SELECT tenant."id", quota."key"::"TenantQuotaKey", quota."limit", quota."period"::"TenantQuotaPeriod"
FROM "tenants" tenant
CROSS JOIN (VALUES
  ('USERS', 1000, 'STATIC'),
  ('OPERATORS', 100, 'STATIC'),
  ('STATIONS', 500, 'STATIC'),
  ('CHARGING_SESSIONS', 100, 'STATIC'),
  ('PUBLIC_API_REQUESTS', 10000, 'DAILY'),
  ('WEBHOOK_ENDPOINTS', 20, 'STATIC'),
  ('REPORT_EXPORTS', 1000, 'MONTHLY'),
  ('AI_REQUESTS', 5000, 'MONTHLY')
) AS quota("key", "limit", "period")
ON CONFLICT ("tenant_id", "key") DO NOTHING;
