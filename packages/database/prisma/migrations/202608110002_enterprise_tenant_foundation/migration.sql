CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');
CREATE TYPE "TenantDomainStatus" AS ENUM ('PENDING', 'ACTIVE', 'DISABLED');

ALTER TABLE "tenants"
  ADD COLUMN "legal_name" TEXT,
  ADD COLUMN "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "locale" VARCHAR(16) NOT NULL DEFAULT 'pt-BR',
  ADD COLUMN "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo',
  ADD COLUMN "currency" CHAR(3) NOT NULL DEFAULT 'BRL',
  ADD COLUMN "institutional_settings" JSONB,
  ADD COLUMN "feature_configuration" JSONB,
  ADD COLUMN "quota_configuration" JSONB,
  ADD COLUMN "support_configuration" JSONB,
  ADD COLUMN "metadata" JSONB;

ALTER TABLE "tenants"
  ADD CONSTRAINT "tenants_slug_format_check" CHECK ("slug" ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$') NOT VALID,
  ADD CONSTRAINT "tenants_locale_format_check" CHECK ("locale" ~ '^[a-z]{2}(?:-[A-Z]{2})?$') NOT VALID,
  ADD CONSTRAINT "tenants_currency_format_check" CHECK ("currency" ~ '^[A-Z]{3}$') NOT VALID;
ALTER TABLE "tenants" VALIDATE CONSTRAINT "tenants_slug_format_check";
ALTER TABLE "tenants" VALIDATE CONSTRAINT "tenants_locale_format_check";
ALTER TABLE "tenants" VALIDATE CONSTRAINT "tenants_currency_format_check";

CREATE TABLE "tenant_domains" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "hostname" VARCHAR(253) NOT NULL,
  "status" "TenantDomainStatus" NOT NULL DEFAULT 'PENDING',
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "verified_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "tenant_domains_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tenant_domains_hostname_format_check" CHECK (
    "hostname" = lower("hostname")
    AND "hostname" !~ '[:/]'
    AND "hostname" ~ '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'
  ),
  CONSTRAINT "tenant_domains_version_check" CHECK ("version" > 0)
);
CREATE UNIQUE INDEX "tenant_domains_hostname_key" ON "tenant_domains"("hostname");
CREATE UNIQUE INDEX "tenant_domains_one_primary_per_tenant"
  ON "tenant_domains"("tenant_id") WHERE "is_primary" = true AND "deleted_at" IS NULL;
CREATE INDEX "tenant_domains_tenant_id_status_deleted_at_idx"
  ON "tenant_domains"("tenant_id", "status", "deleted_at");
ALTER TABLE "tenant_domains"
  ADD CONSTRAINT "tenant_domains_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "charging_sessions" ADD COLUMN "tenant_id" UUID;
ALTER TABLE "ocpp_transactions" ADD COLUMN "tenant_id" UUID;
ALTER TABLE "ocpp_messages" ADD COLUMN "tenant_id" UUID;
ALTER TABLE "payment_webhook_events"
  ADD COLUMN "tenant_id" UUID,
  ADD COLUMN "correlated_at" TIMESTAMP(3);

UPDATE "charging_sessions" session
SET "tenant_id" = station."tenant_id"
FROM "stations" station
WHERE station."id" = session."station_id" AND session."tenant_id" IS NULL;

UPDATE "ocpp_transactions" transaction
SET "tenant_id" = station."tenant_id"
FROM "charge_points" charge_point
JOIN "stations" station ON station."id" = charge_point."station_id"
WHERE charge_point."id" = transaction."charge_point_id" AND transaction."tenant_id" IS NULL;

UPDATE "ocpp_messages" message
SET "tenant_id" = station."tenant_id"
FROM "charge_points" charge_point
JOIN "stations" station ON station."id" = charge_point."station_id"
WHERE charge_point."id" = message."charge_point_id" AND message."tenant_id" IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "charging_sessions" session
    JOIN "users" driver ON driver."id" = session."user_id"
    JOIN "vehicles" vehicle ON vehicle."id" = session."vehicle_id"
    JOIN "stations" station ON station."id" = session."station_id"
    JOIN "charge_points" charge_point ON charge_point."id" = session."charge_point_id"
    JOIN "evses" evse ON evse."id" = session."evse_id"
    JOIN "connectors" connector ON connector."id" = session."connector_id"
    JOIN "tariffs" tariff ON tariff."id" = session."tariff_id"
    WHERE session."tenant_id" IS NULL
       OR driver."tenant_id" <> session."tenant_id"
       OR vehicle."user_id" <> session."user_id"
       OR station."tenant_id" <> session."tenant_id"
       OR charge_point."station_id" <> session."station_id"
       OR evse."charge_point_id" <> session."charge_point_id"
       OR connector."evse_id" <> session."evse_id"
       OR tariff."station_id" <> session."station_id"
  ) THEN
    RAISE EXCEPTION 'Existing charging session violates enterprise tenant invariants';
  END IF;
END $$;

ALTER TABLE "charging_sessions"
  ADD CONSTRAINT "charging_sessions_tenant_required_check" CHECK ("tenant_id" IS NOT NULL) NOT VALID;
ALTER TABLE "ocpp_transactions"
  ADD CONSTRAINT "ocpp_transactions_tenant_required_check" CHECK ("tenant_id" IS NOT NULL) NOT VALID;
ALTER TABLE "ocpp_messages"
  ADD CONSTRAINT "ocpp_messages_tenant_required_check" CHECK ("tenant_id" IS NOT NULL) NOT VALID;
ALTER TABLE "charging_sessions" VALIDATE CONSTRAINT "charging_sessions_tenant_required_check";
ALTER TABLE "ocpp_transactions" VALIDATE CONSTRAINT "ocpp_transactions_tenant_required_check";
ALTER TABLE "ocpp_messages" VALIDATE CONSTRAINT "ocpp_messages_tenant_required_check";

CREATE UNIQUE INDEX "users_tenant_id_id_key" ON "users"("tenant_id", "id");
CREATE UNIQUE INDEX "vehicles_user_id_id_key" ON "vehicles"("user_id", "id");
CREATE UNIQUE INDEX "stations_tenant_id_id_key" ON "stations"("tenant_id", "id");
CREATE UNIQUE INDEX "charge_points_station_id_id_key" ON "charge_points"("station_id", "id");
CREATE UNIQUE INDEX "evses_charge_point_id_id_key" ON "evses"("charge_point_id", "id");
CREATE UNIQUE INDEX "connectors_evse_id_id_key" ON "connectors"("evse_id", "id");
CREATE UNIQUE INDEX "tariffs_station_id_id_key" ON "tariffs"("station_id", "id");
CREATE UNIQUE INDEX "charging_sessions_tenant_id_id_key" ON "charging_sessions"("tenant_id", "id");
CREATE UNIQUE INDEX "charging_sessions_id_charge_point_id_key" ON "charging_sessions"("id", "charge_point_id");

ALTER TABLE "charging_sessions"
  ADD CONSTRAINT "charging_sessions_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_tenant_user_fkey"
    FOREIGN KEY ("tenant_id", "user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_user_vehicle_fkey"
    FOREIGN KEY ("user_id", "vehicle_id") REFERENCES "vehicles"("user_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_tenant_station_fkey"
    FOREIGN KEY ("tenant_id", "station_id") REFERENCES "stations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_station_charge_point_fkey"
    FOREIGN KEY ("station_id", "charge_point_id") REFERENCES "charge_points"("station_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_charge_point_evse_fkey"
    FOREIGN KEY ("charge_point_id", "evse_id") REFERENCES "evses"("charge_point_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_evse_connector_fkey"
    FOREIGN KEY ("evse_id", "connector_id") REFERENCES "connectors"("evse_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "charging_sessions_station_tariff_fkey"
    FOREIGN KEY ("station_id", "tariff_id") REFERENCES "tariffs"("station_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ocpp_transactions"
  ADD CONSTRAINT "ocpp_transactions_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ocpp_transactions_tenant_session_fkey"
    FOREIGN KEY ("tenant_id", "charging_session_id") REFERENCES "charging_sessions"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ocpp_transactions_session_charge_point_fkey"
    FOREIGN KEY ("charging_session_id", "charge_point_id") REFERENCES "charging_sessions"("id", "charge_point_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION validate_ocpp_message_tenant() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "charge_points" charge_point
    JOIN "stations" station ON station."id" = charge_point."station_id"
    WHERE charge_point."id" = NEW."charge_point_id" AND station."tenant_id" = NEW."tenant_id"
  ) THEN
    RAISE EXCEPTION 'OCPP message tenant does not own charge point' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "ocpp_messages_tenant_guard"
  AFTER INSERT OR UPDATE OF "tenant_id", "charge_point_id" ON "ocpp_messages"
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION validate_ocpp_message_tenant();

ALTER TABLE "ocpp_messages"
  ADD CONSTRAINT "ocpp_messages_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_webhook_events"
  ADD CONSTRAINT "payment_webhook_events_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "charging_sessions_tenant_id_user_id_idempotency_key_key"
  ON "charging_sessions"("tenant_id", "user_id", "idempotency_key");
CREATE UNIQUE INDEX "ocpp_messages_tenant_id_charge_point_id_direction_unique_id_key"
  ON "ocpp_messages"("tenant_id", "charge_point_id", "direction", "unique_id");
CREATE INDEX "charging_sessions_tenant_id_status_created_at_idx"
  ON "charging_sessions"("tenant_id", "status", "created_at");
CREATE INDEX "ocpp_transactions_tenant_id_status_created_at_idx"
  ON "ocpp_transactions"("tenant_id", "status", "created_at");
CREATE INDEX "ocpp_messages_tenant_id_created_at_idx"
  ON "ocpp_messages"("tenant_id", "created_at");
CREATE INDEX "payment_webhook_events_tenant_id_received_at_idx"
  ON "payment_webhook_events"("tenant_id", "received_at");
