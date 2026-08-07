CREATE TYPE "RetentionRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

CREATE TABLE "retention_runs" (
    "id" UUID NOT NULL,
    "status" "RetentionRunStatus" NOT NULL DEFAULT 'RUNNING',
    "dry_run" BOOLEAN NOT NULL,
    "instance_id" VARCHAR(128) NOT NULL,
    "fencing_token" BIGINT NOT NULL,
    "cutoffs" JSONB NOT NULL,
    "matched" JSONB NOT NULL,
    "deleted" JSONB NOT NULL,
    "failure_reason" VARCHAR(128),
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "retention_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "retention_runs_status_started_at_idx"
    ON "retention_runs"("status", "started_at");

CREATE INDEX "retention_runs_completed_at_idx"
    ON "retention_runs"("completed_at");
