CREATE TYPE "ReportExportJobStatus" AS ENUM (
    'QUEUED',
    'PROCESSING',
    'COMPLETED',
    'FAILED',
    'EXPIRED',
    'CANCELLED'
);

CREATE TYPE "ReportExportFormat" AS ENUM ('CSV');

CREATE TYPE "ReportType" AS ENUM ('CHARGING_SESSIONS');

CREATE TABLE "report_export_jobs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requested_by_user_id" UUID NOT NULL,
    "report_type" "ReportType" NOT NULL,
    "filters" JSONB NOT NULL,
    "format" "ReportExportFormat" NOT NULL,
    "status" "ReportExportJobStatus" NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "file_reference" VARCHAR(500),
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),
    "error_code" VARCHAR(128),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "report_export_jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "report_export_jobs_progress_check" CHECK ("progress" BETWEEN 0 AND 100),
    CONSTRAINT "report_export_jobs_row_count_check" CHECK ("row_count" >= 0)
);

ALTER TABLE "report_export_jobs"
    ADD CONSTRAINT "report_export_jobs_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "report_export_jobs"
    ADD CONSTRAINT "report_export_jobs_requested_by_user_id_fkey"
    FOREIGN KEY ("requested_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "report_export_jobs_tenant_id_status_created_at_idx"
    ON "report_export_jobs"("tenant_id", "status", "created_at");

CREATE INDEX "report_export_jobs_status_created_at_idx"
    ON "report_export_jobs"("status", "created_at");

CREATE INDEX "report_export_jobs_expires_at_status_idx"
    ON "report_export_jobs"("expires_at", "status");
