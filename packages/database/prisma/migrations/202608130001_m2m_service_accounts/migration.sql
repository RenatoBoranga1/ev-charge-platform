-- Phase 10 / Stage 6: tenant-scoped M2M service accounts and rotatable credentials.

CREATE TYPE "ServiceAccountStatus" AS ENUM ('ACTIVE', 'DISABLED', 'REVOKED');
CREATE TYPE "ServiceAccountCredentialStatus" AS ENUM ('ACTIVE', 'REVOKED');
CREATE TYPE "M2MScope" AS ENUM (
  'STATIONS_READ',
  'SESSIONS_READ',
  'RESERVATIONS_READ',
  'REPORTS_READ'
);

CREATE TABLE "service_accounts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(500),
  "status" "ServiceAccountStatus" NOT NULL DEFAULT 'ACTIVE',
  "scopes" "M2MScope"[] NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "disabled_at" TIMESTAMP(3),
  "disabled_by_user_id" UUID,
  "revoked_at" TIMESTAMP(3),
  "revoked_by_user_id" UUID,
  "revocation_reason" VARCHAR(500),
  "last_used_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "service_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "service_accounts_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "service_accounts_disabled_by_user_id_fkey" FOREIGN KEY ("disabled_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_accounts_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_accounts_version_check" CHECK ("version" > 0),
  CONSTRAINT "service_accounts_revocation_check" CHECK (
    ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL) OR
    ("status" <> 'REVOKED' AND "revoked_at" IS NULL)
  )
);

CREATE UNIQUE INDEX "service_accounts_tenant_id_name_key" ON "service_accounts"("tenant_id", "name");
CREATE INDEX "service_accounts_tenant_id_status_idx" ON "service_accounts"("tenant_id", "status");
CREATE INDEX "service_accounts_created_by_user_id_idx" ON "service_accounts"("created_by_user_id");

CREATE TABLE "service_account_credentials" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "service_account_id" UUID NOT NULL,
  "client_id" VARCHAR(96) NOT NULL,
  "secret_hash" TEXT NOT NULL,
  "status" "ServiceAccountCredentialStatus" NOT NULL DEFAULT 'ACTIVE',
  "expires_at" TIMESTAMP(3),
  "last_used_at" TIMESTAMP(3),
  "revoked_at" TIMESTAMP(3),
  "revoked_by_user_id" UUID,
  "rotation_parent_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_account_credentials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_account_credentials_service_account_id_fkey" FOREIGN KEY ("service_account_id") REFERENCES "service_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "service_account_credentials_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_account_credentials_rotation_parent_id_fkey" FOREIGN KEY ("rotation_parent_id") REFERENCES "service_account_credentials"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "service_account_credentials_client_id_format_check" CHECK ("client_id" ~ '^solis_client_[A-Za-z0-9_-]{32,}$'),
  CONSTRAINT "service_account_credentials_revocation_check" CHECK (
    ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL) OR
    ("status" = 'ACTIVE' AND "revoked_at" IS NULL)
  )
);

CREATE UNIQUE INDEX "service_account_credentials_client_id_key" ON "service_account_credentials"("client_id");
CREATE INDEX "service_account_credentials_service_account_id_status_expires_at_idx" ON "service_account_credentials"("service_account_id", "status", "expires_at");
CREATE INDEX "service_account_credentials_revoked_by_user_id_idx" ON "service_account_credentials"("revoked_by_user_id");
CREATE INDEX "service_account_credentials_rotation_parent_id_idx" ON "service_account_credentials"("rotation_parent_id");
