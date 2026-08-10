-- The enum additions from the expand migration are now committed and safe to consume.
ALTER TABLE "reservations" ALTER COLUMN "status" SET DEFAULT 'PENDING';

CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_connector_schedule_excl"
  EXCLUDE USING gist (
    "connector_id" WITH =,
    tsrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("deleted_at" IS NULL AND "status" IN ('PENDING'::"ReservationStatus", 'CONFIRMED'::"ReservationStatus", 'ACTIVE'::"ReservationStatus"));
ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_user_schedule_excl"
  EXCLUDE USING gist (
    "user_id" WITH =,
    tsrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("deleted_at" IS NULL AND "status" IN ('PENDING'::"ReservationStatus", 'CONFIRMED'::"ReservationStatus", 'ACTIVE'::"ReservationStatus"));
