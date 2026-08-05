CREATE TYPE "OutboxAdminAction" AS ENUM ('RETRY', 'DISCARD');

ALTER TABLE "outbox_events"
  ADD COLUMN "discarded_at" TIMESTAMP(3),
  ADD COLUMN "discarded_by" UUID,
  ADD COLUMN "discard_reason" TEXT;

ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_discard_reason_length"
  CHECK ("discard_reason" IS NULL OR char_length("discard_reason") BETWEEN 10 AND 500);

CREATE INDEX "outbox_events_tenant_id_status_discarded_at_occurred_at_idx"
  ON "outbox_events"("tenant_id", "status", "discarded_at", "occurred_at");

CREATE TABLE "outbox_admin_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "outbox_event_id" UUID NOT NULL,
  "actor_id" UUID NOT NULL,
  "action" "OutboxAdminAction" NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "result" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "outbox_admin_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "outbox_admin_requests_idempotency_key_length"
    CHECK (char_length("idempotency_key") BETWEEN 1 AND 160),
  CONSTRAINT "outbox_admin_requests_request_hash_format"
    CHECK ("request_hash" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "outbox_admin_requests_tenant_id_idempotency_key_key"
  ON "outbox_admin_requests"("tenant_id", "idempotency_key");

CREATE INDEX "outbox_admin_requests_outbox_event_id_action_created_at_idx"
  ON "outbox_admin_requests"("outbox_event_id", "action", "created_at");

ALTER TABLE "outbox_admin_requests"
  ADD CONSTRAINT "outbox_admin_requests_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "outbox_admin_requests"
  ADD CONSTRAINT "outbox_admin_requests_outbox_event_id_fkey"
  FOREIGN KEY ("outbox_event_id") REFERENCES "outbox_events"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
