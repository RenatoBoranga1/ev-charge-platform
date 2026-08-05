ALTER TYPE "OutboxStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "OutboxStatus" ADD VALUE IF NOT EXISTS 'DEAD_LETTER';

ALTER TABLE "outbox_events"
  ADD COLUMN "schema_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "correlation_id" VARCHAR(128),
  ADD COLUMN "available_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "locked_at" TIMESTAMPTZ,
  ADD COLUMN "locked_by" VARCHAR(128),
  ADD COLUMN "lock_expires_at" TIMESTAMPTZ;

DROP INDEX "outbox_events_status_occurred_at_idx";
CREATE INDEX "outbox_events_status_available_at_occurred_at_idx"
  ON "outbox_events"("status", "available_at", "occurred_at");
CREATE INDEX "outbox_events_locked_by_lock_expires_at_idx"
  ON "outbox_events"("locked_by", "lock_expires_at");

ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_schema_version_check" CHECK ("schema_version" > 0),
  ADD CONSTRAINT "outbox_events_attempts_check" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "outbox_events_correlation_id_check" CHECK (
    "correlation_id" IS NULL OR "correlation_id" ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  ),
  ADD CONSTRAINT "outbox_events_lease_check" CHECK (
    (
      "status"::text = 'PROCESSING'
      AND "locked_at" IS NOT NULL
      AND "locked_by" IS NOT NULL
      AND "lock_expires_at" IS NOT NULL
    )
    OR
    (
      "status"::text <> 'PROCESSING'
      AND "locked_at" IS NULL
      AND "locked_by" IS NULL
      AND "lock_expires_at" IS NULL
    )
  );

CREATE TABLE "processed_events" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "consumer_name" VARCHAR(128) NOT NULL,
  "event_id" UUID NOT NULL,
  "payload_hash" CHAR(64) NOT NULL,
  "result" JSONB,
  "processed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "processed_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "processed_events_consumer_name_check" CHECK (length("consumer_name") BETWEEN 1 AND 128),
  CONSTRAINT "processed_events_payload_hash_check" CHECK ("payload_hash" ~ '^[0-9a-f]{64}$')
);

CREATE UNIQUE INDEX "processed_events_consumer_name_event_id_key"
  ON "processed_events"("consumer_name", "event_id");
CREATE INDEX "processed_events_tenant_id_processed_at_idx"
  ON "processed_events"("tenant_id", "processed_at");

ALTER TABLE "processed_events"
  ADD CONSTRAINT "processed_events_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
