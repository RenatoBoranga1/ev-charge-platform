ALTER TABLE "reservations"
  ADD COLUMN "reminder_sent_at" TIMESTAMP(3);

CREATE INDEX "reservations_status_reminder_sent_at_starts_at_idx"
  ON "reservations"("status", "reminder_sent_at", "starts_at");
