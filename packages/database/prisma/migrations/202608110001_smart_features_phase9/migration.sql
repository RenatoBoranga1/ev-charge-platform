CREATE TABLE "smart_recommendation_events" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "vehicle_id" UUID,
  "selected_station_id" UUID,
  "ranking_version" VARCHAR(32) NOT NULL,
  "candidate_count" INTEGER NOT NULL,
  "fallback_used" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL,
  "recommendations" JSONB NOT NULL,
  "feedback_type" VARCHAR(32),
  "feedback_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "smart_recommendation_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "smart_recommendation_events_candidate_count_check" CHECK ("candidate_count" >= 0),
  CONSTRAINT "smart_recommendation_events_latency_ms_check" CHECK ("latency_ms" >= 0),
  CONSTRAINT "smart_recommendation_events_feedback_type_check" CHECK (
    "feedback_type" IS NULL OR "feedback_type" IN ('SELECTED', 'IGNORED', 'DISMISSED')
  )
);

CREATE TABLE "smart_prediction_snapshots" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "charging_session_id" UUID,
  "vehicle_id" UUID NOT NULL,
  "station_id" UUID NOT NULL,
  "connector_id" UUID NOT NULL,
  "initial_soc" INTEGER NOT NULL,
  "target_soc" INTEGER NOT NULL,
  "predicted_energy_kwh" DECIMAL(12,3) NOT NULL,
  "expected_duration_seconds" INTEGER NOT NULL,
  "minimum_duration_seconds" INTEGER NOT NULL,
  "maximum_duration_seconds" INTEGER NOT NULL,
  "expected_cost" DECIMAL(12,2) NOT NULL,
  "minimum_cost" DECIMAL(12,2) NOT NULL,
  "maximum_cost" DECIMAL(12,2) NOT NULL,
  "added_range_km" DECIMAL(10,2),
  "confidence" VARCHAR(16) NOT NULL,
  "basis" JSONB NOT NULL,
  "actual_duration_seconds" INTEGER,
  "actual_energy_kwh" DECIMAL(12,3),
  "actual_cost" DECIMAL(12,2),
  "duration_error_seconds" INTEGER,
  "cost_error" DECIMAL(12,2),
  "reconciled_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "smart_prediction_snapshots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "smart_prediction_snapshots_soc_check" CHECK (
    "initial_soc" BETWEEN 0 AND 100 AND "target_soc" BETWEEN 1 AND 100 AND "target_soc" > "initial_soc"
  ),
  CONSTRAINT "smart_prediction_snapshots_duration_check" CHECK (
    "minimum_duration_seconds" >= 0 AND "expected_duration_seconds" >= "minimum_duration_seconds"
    AND "maximum_duration_seconds" >= "expected_duration_seconds"
  ),
  CONSTRAINT "smart_prediction_snapshots_cost_check" CHECK (
    "minimum_cost" >= 0 AND "expected_cost" >= "minimum_cost" AND "maximum_cost" >= "expected_cost"
  ),
  CONSTRAINT "smart_prediction_snapshots_confidence_check" CHECK ("confidence" IN ('LOW', 'MEDIUM', 'HIGH')),
  CONSTRAINT "smart_prediction_snapshots_version_check" CHECK ("version" > 0)
);

CREATE INDEX "smart_recommendation_events_tenant_id_created_at_idx" ON "smart_recommendation_events"("tenant_id", "created_at");
CREATE INDEX "smart_recommendation_events_user_id_created_at_idx" ON "smart_recommendation_events"("user_id", "created_at");
CREATE INDEX "smart_recommendation_events_feedback_type_created_at_idx" ON "smart_recommendation_events"("feedback_type", "created_at");
CREATE UNIQUE INDEX "smart_prediction_snapshots_charging_session_id_key" ON "smart_prediction_snapshots"("charging_session_id");
CREATE INDEX "smart_prediction_snapshots_tenant_id_created_at_idx" ON "smart_prediction_snapshots"("tenant_id", "created_at");
CREATE INDEX "smart_prediction_snapshots_user_id_created_at_idx" ON "smart_prediction_snapshots"("user_id", "created_at");
CREATE INDEX "smart_prediction_snapshots_station_id_created_at_idx" ON "smart_prediction_snapshots"("station_id", "created_at");

ALTER TABLE "smart_recommendation_events" ADD CONSTRAINT "smart_recommendation_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_recommendation_events" ADD CONSTRAINT "smart_recommendation_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_recommendation_events" ADD CONSTRAINT "smart_recommendation_events_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "smart_recommendation_events" ADD CONSTRAINT "smart_recommendation_events_selected_station_id_fkey" FOREIGN KEY ("selected_station_id") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_charging_session_id_fkey" FOREIGN KEY ("charging_session_id") REFERENCES "charging_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "smart_prediction_snapshots" ADD CONSTRAINT "smart_prediction_snapshots_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "connectors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
