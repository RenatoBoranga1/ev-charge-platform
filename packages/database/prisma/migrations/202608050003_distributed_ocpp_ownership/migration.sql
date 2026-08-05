ALTER TABLE "charge_points"
  ADD COLUMN "connection_owner_id" VARCHAR(128),
  ADD COLUMN "connection_instance_id" VARCHAR(128),
  ADD COLUMN "connection_lease_expires_at" TIMESTAMP(3);

CREATE INDEX "charge_points_connection_instance_id_connection_status_idx"
  ON "charge_points"("connection_instance_id", "connection_status");