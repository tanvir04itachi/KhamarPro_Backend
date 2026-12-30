-- B24 withdrawal periods (FR-HLT-07, FR-HLT-18; DatabaseSchema §10).

-- What was known on the day of the record. withdrawal_verified: true = days approved by an expert,
-- false = from the label, or not known at all when the days are NULL; NULL = no withdrawal applies.
ALTER TABLE "health_event" ADD COLUMN "withdrawal_days" INTEGER,
ADD COLUMN "withdrawal_until" DATE,
ADD COLUMN "withdrawal_verified" BOOLEAN DEFAULT false;
-- Records from before this step count as "not known", never as "none".
ALTER TABLE "health_event" ALTER COLUMN "withdrawal_verified" DROP DEFAULT;

ALTER TABLE "health_event" ADD CONSTRAINT "health_event_withdrawal_check" CHECK (
  (withdrawal_days IS NULL) = (withdrawal_until IS NULL)
  AND withdrawal_days >= 0
  AND withdrawal_until = event_date + coalesce(duration_days, 0) + withdrawal_days
  AND (withdrawal_verified IS NOT NULL OR withdrawal_days IS NULL)
  AND (withdrawal_verified IS NOT TRUE OR withdrawal_days IS NOT NULL));

-- The check before a sale.
CREATE INDEX "health_event_tenant_id_batch_id_withdrawal_until_idx" ON "health_event"("tenant_id", "batch_id", "withdrawal_until");
