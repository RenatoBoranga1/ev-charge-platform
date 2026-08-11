-- Expand the existing enum without replacing the type used by older application versions.
-- The new values are consumed only by a later migration, after this migration commits.
ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'ACTIVE';
ALTER TYPE "ReservationStatus" ADD VALUE IF NOT EXISTS 'NO_SHOW';

CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL', 'PUSH');
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED', 'CANCELLED');
CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED');
CREATE TYPE "SupportTicketPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "SupportTicketCategory" AS ENUM ('CHARGING', 'PAYMENT', 'RESERVATION', 'STATION', 'ACCOUNT', 'OTHER');
CREATE TYPE "SupportMessageAuthorType" AS ENUM ('DRIVER', 'OPERATOR', 'SYSTEM');
CREATE TYPE "SupportMessageVisibility" AS ENUM ('PUBLIC', 'INTERNAL');

ALTER TABLE "reservations"
  ADD COLUMN "tenant_id" UUID,
  ADD COLUMN "vehicle_id" UUID,
  ADD COLUMN "ends_at" TIMESTAMP(3),
  ADD COLUMN "arrival_deadline_at" TIMESTAMP(3),
  ADD COLUMN "idempotency_key" VARCHAR(160),
  ADD COLUMN "cancellation_reason" VARCHAR(500),
  ADD COLUMN "confirmed_at" TIMESTAMP(3),
  ADD COLUMN "activated_at" TIMESTAMP(3),
  ADD COLUMN "completed_at" TIMESTAMP(3),
  ADD COLUMN "cancelled_at" TIMESTAMP(3),
  ADD COLUMN "expired_at" TIMESTAMP(3),
  ADD COLUMN "no_show_at" TIMESTAMP(3);

UPDATE "reservations" AS reservation
SET
  "tenant_id" = station."tenant_id",
  "ends_at" = reservation."expires_at",
  "arrival_deadline_at" = LEAST(reservation."expires_at", reservation."starts_at" + INTERVAL '15 minutes'),
  "idempotency_key" = 'legacy:' || reservation."id",
  "confirmed_at" = reservation."created_at"
FROM "stations" AS station
WHERE station."id" = reservation."station_id";

ALTER TABLE "reservations"
  ALTER COLUMN "expires_at" DROP NOT NULL;

ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_phase8_required_check"
    CHECK (
      "tenant_id" IS NOT NULL AND
      "ends_at" IS NOT NULL AND
      "arrival_deadline_at" IS NOT NULL AND
      "idempotency_key" IS NOT NULL
    ) NOT VALID,
  ADD CONSTRAINT "reservations_schedule_check"
    CHECK ("ends_at" > "starts_at" AND "arrival_deadline_at" >= "starts_at" AND "arrival_deadline_at" <= "ends_at"),
  ADD CONSTRAINT "reservations_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "reservations_vehicle_id_fkey"
    FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservations" VALIDATE CONSTRAINT "reservations_phase8_required_check";

CREATE UNIQUE INDEX "reservations_tenant_id_user_id_idempotency_key_key"
  ON "reservations"("tenant_id", "user_id", "idempotency_key");
CREATE INDEX "reservations_tenant_id_status_starts_at_idx"
  ON "reservations"("tenant_id", "status", "starts_at");
CREATE INDEX "reservations_connector_id_status_starts_at_ends_at_idx"
  ON "reservations"("connector_id", "status", "starts_at", "ends_at");
CREATE INDEX "reservations_arrival_deadline_at_status_idx"
  ON "reservations"("arrival_deadline_at", "status");

ALTER TABLE "charging_sessions" ADD COLUMN "reservation_id" UUID;
CREATE UNIQUE INDEX "charging_sessions_reservation_id_key" ON "charging_sessions"("reservation_id");
ALTER TABLE "charging_sessions"
  ADD CONSTRAINT "charging_sessions_reservation_id_fkey"
  FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "notifications" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "event_type" VARCHAR(120) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "data" JSONB,
  "deduplication_key" VARCHAR(200) NOT NULL,
  "read_at" TIMESTAMP(3),
  "archived_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_preferences" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "event_type" VARCHAR(120) NOT NULL,
  "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
  "email_enabled" BOOLEAN NOT NULL DEFAULT true,
  "push_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_templates" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "key" VARCHAR(120) NOT NULL,
  "event_type" VARCHAR(120) NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "locale" VARCHAR(16) NOT NULL DEFAULT 'pt-BR',
  "subject" VARCHAR(200),
  "body" VARCHAR(4000) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_deliveries" (
  "id" UUID NOT NULL,
  "notification_id" UUID NOT NULL,
  "channel" "NotificationChannel" NOT NULL,
  "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "available_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivered_at" TIMESTAMP(3),
  "last_error" VARCHAR(128),
  "provider_message_id" VARCHAR(200),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "support_tickets" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "requester_id" UUID NOT NULL,
  "assigned_to_user_id" UUID,
  "station_id" UUID,
  "charging_session_id" UUID,
  "reference_code" VARCHAR(32) NOT NULL,
  "category" "SupportTicketCategory" NOT NULL,
  "subject" VARCHAR(160) NOT NULL,
  "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
  "priority" "SupportTicketPriority" NOT NULL DEFAULT 'NORMAL',
  "sla_first_response_at" TIMESTAMP(3) NOT NULL,
  "sla_resolution_at" TIMESTAMP(3) NOT NULL,
  "first_responded_at" TIMESTAMP(3),
  "resolved_at" TIMESTAMP(3),
  "closed_at" TIMESTAMP(3),
  "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "support_messages" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "author_user_id" UUID,
  "author_type" "SupportMessageAuthorType" NOT NULL,
  "visibility" "SupportMessageVisibility" NOT NULL DEFAULT 'PUBLIC',
  "body" VARCHAR(4000) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notifications_tenant_id_user_id_deduplication_key_key" ON "notifications"("tenant_id", "user_id", "deduplication_key");
CREATE INDEX "notifications_user_id_read_at_created_at_idx" ON "notifications"("user_id", "read_at", "created_at");
CREATE INDEX "notifications_tenant_id_event_type_created_at_idx" ON "notifications"("tenant_id", "event_type", "created_at");
CREATE UNIQUE INDEX "notification_preferences_user_id_event_type_key" ON "notification_preferences"("user_id", "event_type");
CREATE INDEX "notification_preferences_tenant_id_event_type_idx" ON "notification_preferences"("tenant_id", "event_type");
CREATE UNIQUE INDEX "notification_templates_tenant_id_key_channel_locale_version_key" ON "notification_templates"("tenant_id", "key", "channel", "locale", "version");
CREATE INDEX "notification_templates_tenant_id_event_type_channel_enabled_idx" ON "notification_templates"("tenant_id", "event_type", "channel", "enabled");
CREATE UNIQUE INDEX "notification_deliveries_notification_id_channel_key" ON "notification_deliveries"("notification_id", "channel");
CREATE INDEX "notification_deliveries_status_available_at_idx" ON "notification_deliveries"("status", "available_at");
CREATE UNIQUE INDEX "support_tickets_reference_code_key" ON "support_tickets"("reference_code");
CREATE INDEX "support_tickets_tenant_id_status_priority_created_at_idx" ON "support_tickets"("tenant_id", "status", "priority", "created_at");
CREATE INDEX "support_tickets_requester_id_status_updated_at_idx" ON "support_tickets"("requester_id", "status", "updated_at");
CREATE INDEX "support_tickets_assigned_to_user_id_status_sla_first_response_at_idx" ON "support_tickets"("assigned_to_user_id", "status", "sla_first_response_at");
CREATE INDEX "support_tickets_station_id_created_at_idx" ON "support_tickets"("station_id", "created_at");
CREATE INDEX "support_tickets_charging_session_id_created_at_idx" ON "support_tickets"("charging_session_id", "created_at");
CREATE INDEX "support_messages_ticket_id_visibility_created_at_idx" ON "support_messages"("ticket_id", "visibility", "created_at");
CREATE INDEX "support_messages_tenant_id_created_at_idx" ON "support_messages"("tenant_id", "created_at");

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_charging_session_id_fkey" FOREIGN KEY ("charging_session_id") REFERENCES "charging_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
