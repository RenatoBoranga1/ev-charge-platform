ALTER TYPE "M2MScope" ADD VALUE IF NOT EXISTS 'CONNECTORS_READ';
ALTER TYPE "M2MScope" ADD VALUE IF NOT EXISTS 'SESSIONS_WRITE';
ALTER TYPE "M2MScope" ADD VALUE IF NOT EXISTS 'PAYMENTS_READ';

CREATE TYPE "WebhookEndpointStatus" AS ENUM ('ACTIVE', 'DISABLED', 'REVOKED');
CREATE TYPE "WebhookEventType" AS ENUM (
  'CHARGING_SESSION_STARTED',
  'CHARGING_SESSION_UPDATED',
  'CHARGING_SESSION_COMPLETED',
  'CHARGER_STATUS_CHANGED',
  'PAYMENT_COMPLETED',
  'PAYMENT_FAILED'
);
CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED', 'DEAD_LETTER');

ALTER TABLE "remote_commands" ALTER COLUMN "created_by_user_id" DROP NOT NULL;
ALTER TABLE "remote_commands" ADD COLUMN "created_by_service_account_id" UUID;
ALTER TABLE "remote_commands" ADD CONSTRAINT "remote_commands_actor_check"
  CHECK (num_nonnulls("created_by_user_id", "created_by_service_account_id") = 1);
ALTER TABLE "remote_commands" ADD CONSTRAINT "remote_commands_created_by_service_account_id_fkey"
  FOREIGN KEY ("created_by_service_account_id") REFERENCES "service_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "remote_commands_created_by_service_account_id_created_at_idx"
  ON "remote_commands"("created_by_service_account_id", "created_at");

CREATE TABLE "webhook_endpoints" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "url" VARCHAR(2048) NOT NULL,
  "status" "WebhookEndpointStatus" NOT NULL DEFAULT 'ACTIVE',
  "event_types" "WebhookEventType"[] NOT NULL,
  "secret_ciphertext" TEXT NOT NULL,
  "secret_iv" VARCHAR(64) NOT NULL,
  "secret_tag" VARCHAR(64) NOT NULL,
  "secret_key_id" VARCHAR(64) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "disabled_at" TIMESTAMPTZ,
  "revoked_at" TIMESTAMPTZ,
  "last_delivered_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_endpoints_events_check" CHECK (cardinality("event_types") > 0),
  CONSTRAINT "webhook_endpoints_url_check" CHECK ("url" ~ '^https?://')
);
CREATE UNIQUE INDEX "webhook_endpoints_tenant_id_name_key" ON "webhook_endpoints"("tenant_id", "name");
CREATE INDEX "webhook_endpoints_tenant_id_status_idx" ON "webhook_endpoints"("tenant_id", "status");
CREATE INDEX "webhook_endpoints_created_by_user_id_idx" ON "webhook_endpoints"("created_by_user_id");
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "webhook_deliveries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "endpoint_id" UUID NOT NULL,
  "outbox_event_id" UUID NOT NULL,
  "event_type" "WebhookEventType" NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "available_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_at" TIMESTAMPTZ,
  "locked_by" VARCHAR(128),
  "lock_expires_at" TIMESTAMPTZ,
  "response_status" INTEGER,
  "last_error" VARCHAR(256),
  "delivered_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_deliveries_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "webhook_deliveries_response_status_check" CHECK ("response_status" IS NULL OR "response_status" BETWEEN 100 AND 599)
);
CREATE UNIQUE INDEX "webhook_deliveries_endpoint_id_outbox_event_id_key" ON "webhook_deliveries"("endpoint_id", "outbox_event_id");
CREATE INDEX "webhook_deliveries_status_available_at_created_at_idx" ON "webhook_deliveries"("status", "available_at", "created_at");
CREATE INDEX "webhook_deliveries_tenant_id_endpoint_id_created_at_idx" ON "webhook_deliveries"("tenant_id", "endpoint_id", "created_at");
CREATE INDEX "webhook_deliveries_locked_by_lock_expires_at_idx" ON "webhook_deliveries"("locked_by", "lock_expires_at");
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_fkey"
  FOREIGN KEY ("endpoint_id") REFERENCES "webhook_endpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_outbox_event_id_fkey"
  FOREIGN KEY ("outbox_event_id") REFERENCES "outbox_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "webhook_delivery_attempts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "delivery_id" UUID NOT NULL,
  "attempt_number" INTEGER NOT NULL,
  "response_status" INTEGER,
  "error_code" VARCHAR(128),
  "duration_ms" INTEGER NOT NULL,
  "started_at" TIMESTAMPTZ NOT NULL,
  "completed_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "webhook_delivery_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webhook_delivery_attempts_number_check" CHECK ("attempt_number" > 0),
  CONSTRAINT "webhook_delivery_attempts_duration_check" CHECK ("duration_ms" >= 0)
);
CREATE UNIQUE INDEX "webhook_delivery_attempts_delivery_id_attempt_number_key" ON "webhook_delivery_attempts"("delivery_id", "attempt_number");
CREATE INDEX "webhook_delivery_attempts_delivery_id_completed_at_idx" ON "webhook_delivery_attempts"("delivery_id", "completed_at");
ALTER TABLE "webhook_delivery_attempts" ADD CONSTRAINT "webhook_delivery_attempts_delivery_id_fkey"
  FOREIGN KEY ("delivery_id") REFERENCES "webhook_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "webhook_redelivery_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "delivery_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(160) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "result" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webhook_redelivery_requests_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "webhook_redelivery_requests_tenant_id_idempotency_key_key" ON "webhook_redelivery_requests"("tenant_id", "idempotency_key");
CREATE INDEX "webhook_redelivery_requests_delivery_id_created_at_idx" ON "webhook_redelivery_requests"("delivery_id", "created_at");
ALTER TABLE "webhook_redelivery_requests" ADD CONSTRAINT "webhook_redelivery_requests_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "webhook_redelivery_requests" ADD CONSTRAINT "webhook_redelivery_requests_delivery_id_fkey"
  FOREIGN KEY ("delivery_id") REFERENCES "webhook_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
