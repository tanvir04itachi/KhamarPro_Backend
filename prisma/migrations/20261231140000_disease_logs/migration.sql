-- B25 diseases and symptoms (FR-HLT-09, FR-HLT-17; DatabaseSchema §10).
-- CreateEnum
CREATE TYPE "symptom_severity" AS ENUM ('MILD', 'MODERATE', 'SEVERE');

-- CreateEnum
CREATE TYPE "office_kind" AS ENUM ('LIVESTOCK', 'FISHERIES');

-- AlterTable
ALTER TABLE "health_event" ADD COLUMN     "symptom_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "severity" "symptom_severity",
ADD COLUMN     "media_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "notifiable_suspected" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "product_name" DROP NOT NULL;

-- CreateTable
CREATE TABLE "government_office" (
    "id" UUID NOT NULL,
    "kind" "office_kind" NOT NULL,
    "district" TEXT NOT NULL,
    "upazila" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "government_office_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "government_office_kind_district_upazila_key" ON "government_office"("kind", "district", "upazila");

-- CreateIndex
CREATE INDEX "health_event_media_ids_idx" ON "health_event" USING GIN ("media_ids");

-- What was given has a name; what was seen has at least one symptom, a photo or a note.
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_disease_check" CHECK (
  symptom_ids IS NOT NULL AND media_ids IS NOT NULL AND CASE WHEN type = 'DISEASE'
  THEN num_nonnulls(product_id, item_id, product_name, batch_no, expiry_date, dose, route, qty, duration_days,
                    withdrawal_verified) = 0
       AND (cardinality(symptom_ids) > 0 OR cardinality(media_ids) > 0 OR notes IS NOT NULL)
  ELSE product_name IS NOT NULL AND severity IS NULL AND NOT notifiable_suspected
       AND cardinality(symptom_ids) = 0 AND cardinality(media_ids) = 0
  END);

-- Platform table: everyone reads, the platform's catalog roles write (as in the catalog migration).
ALTER TABLE "government_office" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "government_office" FORCE ROW LEVEL SECURITY;
CREATE POLICY catalog_read ON "government_office" FOR SELECT USING (true);
CREATE POLICY catalog_write ON "government_office" FOR ALL
  USING (app_role() IN ('SUPER_ADMIN', 'EXPERT_REVIEWER'))
  WITH CHECK (app_role() IN ('SUPER_ADMIN', 'EXPERT_REVIEWER'));
