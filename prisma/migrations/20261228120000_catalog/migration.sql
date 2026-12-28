-- B13: catalog (DatabaseSchema §5). Platform reference data without tenant_id: readable by every
-- signed-in user, written only as SUPER_ADMIN or EXPERT_REVIEWER (§1.4). Every change bumps
-- system_setting.catalog_version, which the API serves as ETag and mobile compares on sync.

-- CreateEnum
CREATE TYPE "species_category" AS ENUM ('BROILER', 'SONALI', 'LAYER', 'DUCK', 'QUAIL', 'FISH', 'SHRIMP');

-- CreateEnum
CREATE TYPE "species_group" AS ENUM ('POULTRY', 'FISH');

-- CreateEnum
CREATE TYPE "template_status" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "item_category" AS ENUM ('FEED', 'MEDICINE', 'VACCINE', 'DISINFECTANT', 'LIME', 'FERTILIZER', 'LITTER', 'FUEL', 'PROBIOTIC', 'MINERAL', 'OTHER');

-- CreateEnum
CREATE TYPE "alert_severity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "alert_type" AS ENUM ('MORTALITY_SPIKE', 'FEED_DEVIATION', 'FCR_DRIFT', 'WEIGHT_LAG', 'EGG_DROP', 'WATER_OUT_OF_RANGE', 'MISSING_ENTRY', 'VACCINATION_DUE', 'VACCINATION_OVERDUE', 'LOW_STOCK', 'EXPIRY', 'WITHDRAWAL_CONFLICT', 'HEAT_STRESS', 'POWER_OUTAGE', 'EXTREME_WEATHER', 'PRICE_MOVE', 'DEALER_CREDIT_DUE', 'LEASE_RENEWAL', 'REGISTRATION_RENEWAL');

-- CreateTable
CREATE TABLE "species" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "category" "species_category" NOT NULL,
    "species_group" "species_group" NOT NULL,
    "name_bn" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "species_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "breed" (
    "id" UUID NOT NULL,
    "species_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "supplier_hint" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "breed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_template" (
    "id" UUID NOT NULL,
    "species_id" UUID NOT NULL,
    "breed_id" UUID,
    "name" TEXT NOT NULL,
    "active_version" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_template_version" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "template_status" NOT NULL DEFAULT 'DRAFT',
    "effective_from" DATE,
    "source" TEXT NOT NULL,
    "curves" JSONB NOT NULL,
    "schedule" JSONB NOT NULL,
    "thresholds" JSONB NOT NULL,
    "feed_phases" JSONB NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_template_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "symptom" (
    "id" UUID NOT NULL,
    "species_group" "species_group" NOT NULL,
    "code" TEXT NOT NULL,
    "name_bn" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "image_url" TEXT,
    "severity" "alert_severity",
    "notifiable" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "symptom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mortality_cause" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_bn" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mortality_cause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product" (
    "id" UUID NOT NULL,
    "type" "item_category" NOT NULL,
    "name" TEXT NOT NULL,
    "generic" TEXT,
    "withdrawal_days" INTEGER,
    "withdrawal_verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_conversion" (
    "id" UUID NOT NULL,
    "from_unit" TEXT NOT NULL,
    "to_unit" TEXT NOT NULL,
    "factor" DECIMAL(18,8) NOT NULL,
    "region" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unit_conversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_rule_default" (
    "id" UUID NOT NULL,
    "type" "alert_type" NOT NULL,
    "species_group" "species_group",
    "params" JSONB NOT NULL,
    "severity" "alert_severity" NOT NULL,
    "dedupe_hours" INTEGER NOT NULL DEFAULT 24,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_rule_default_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_setting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "species_code_key" ON "species"("code");

-- CreateIndex
CREATE UNIQUE INDEX "breed_species_id_name_key" ON "breed"("species_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "breed_species_id_id_key" ON "breed"("species_id", "id");

-- CreateIndex
CREATE INDEX "batch_template_species_id_breed_id_idx" ON "batch_template"("species_id", "breed_id");

-- CreateIndex
CREATE UNIQUE INDEX "batch_template_id_active_version_key" ON "batch_template"("id", "active_version");

-- CreateIndex
CREATE UNIQUE INDEX "batch_template_version_template_id_version_key" ON "batch_template_version"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "symptom_species_group_code_key" ON "symptom"("species_group", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mortality_cause_code_key" ON "mortality_cause"("code");

-- CreateIndex
CREATE UNIQUE INDEX "product_type_name_key" ON "product"("type", "name");

-- AddForeignKey
ALTER TABLE "breed" ADD CONSTRAINT "breed_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_template" ADD CONSTRAINT "batch_template_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_template" ADD CONSTRAINT "batch_template_species_id_breed_id_fkey" FOREIGN KEY ("species_id", "breed_id") REFERENCES "breed"("species_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_template" ADD CONSTRAINT "batch_template_id_active_version_fkey" FOREIGN KEY ("id", "active_version") REFERENCES "batch_template_version"("template_id", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_template_version" ADD CONSTRAINT "batch_template_version_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "batch_template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_template_version" ADD CONSTRAINT "batch_template_version_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product" ADD CONSTRAINT "product_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma cannot express NULLS NOT DISTINCT: one general row and one per region / species group.
CREATE UNIQUE INDEX "unit_conversion_from_to_region_key"
  ON "unit_conversion" ("from_unit", "to_unit", "region") NULLS NOT DISTINCT;
CREATE UNIQUE INDEX "alert_rule_default_type_group_key"
  ON "alert_rule_default" ("type", "species_group") NULLS NOT DISTINCT;

-- Value checks.
ALTER TABLE "batch_template_version" ADD CONSTRAINT "batch_template_version_version_check" CHECK (version > 0);
ALTER TABLE "batch_template_version" ADD CONSTRAINT "batch_template_version_content_check" CHECK (
  jsonb_typeof(curves) = 'array' AND jsonb_typeof(schedule) = 'array'
  AND jsonb_typeof(thresholds) = 'object' AND jsonb_typeof(feed_phases) = 'array');
-- An approved version names its reviewer and its date (FR-AUD-04, BR-28).
ALTER TABLE "batch_template_version" ADD CONSTRAINT "batch_template_version_approval_check" CHECK (
  status <> 'APPROVED'
  OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND effective_from IS NOT NULL));
ALTER TABLE "product" ADD CONSTRAINT "product_withdrawal_check" CHECK (withdrawal_days >= 0);
-- Only data approved by the expert owner may block a sale (FR-HLT-18, BR-12).
ALTER TABLE "product" ADD CONSTRAINT "product_verified_check" CHECK (
  NOT withdrawal_verified
  OR (withdrawal_days IS NOT NULL AND verified_by IS NOT NULL AND verified_at IS NOT NULL));
ALTER TABLE "unit_conversion" ADD CONSTRAINT "unit_conversion_factor_check" CHECK (factor > 0);
ALTER TABLE "unit_conversion" ADD CONSTRAINT "unit_conversion_units_check" CHECK (from_unit <> to_unit);
ALTER TABLE "alert_rule_default" ADD CONSTRAINT "alert_rule_default_params_check"
  CHECK (jsonb_typeof(params) = 'object');
ALTER TABLE "alert_rule_default" ADD CONSTRAINT "alert_rule_default_dedupe_check" CHECK (dedupe_hours > 0);

-- catalog_version: '<Dhaka date>.<n>', a new value once per transaction that changes a catalog row.
-- The flag is transaction-local, and the row lock keeps concurrent changes in order until commit.
CREATE FUNCTION trg_bump_catalog() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  today text := to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD IS NOT DISTINCT FROM NEW THEN RETURN NULL; END IF;
  END IF;
  IF current_setting('app.catalog_bumped', true) = '1' THEN RETURN NULL; END IF;
  UPDATE system_setting
     SET value = to_jsonb(CASE
           WHEN split_part(value #>> '{}', '.', 1) = today
           THEN today || '.' || (split_part(value #>> '{}', '.', 2)::int + 1)
           ELSE today || '.1' END),
         updated_at = now()
   WHERE key = 'catalog_version';
  IF NOT FOUND THEN RAISE EXCEPTION 'catalog_version is missing or not writable'; END IF;
  PERFORM set_config('app.catalog_bumped', '1', true);
  RETURN NULL;
END $$;

INSERT INTO "system_setting" ("key", "value") VALUES ('catalog_version', '"2026-12-28.0"');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['species', 'breed', 'batch_template', 'batch_template_version', 'symptom',
                           'mortality_cause', 'product', 'unit_conversion', 'alert_rule_default']
  LOOP
    EXECUTE format('CREATE TRIGGER bump_catalog AFTER INSERT OR UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_bump_catalog()', t);
  END LOOP;
  -- Platform tables: everyone reads, the platform's catalog roles write.
  FOREACH t IN ARRAY ARRAY['species', 'breed', 'batch_template', 'batch_template_version', 'symptom',
                           'mortality_cause', 'product', 'unit_conversion', 'alert_rule_default',
                           'system_setting']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY catalog_read ON %I FOR SELECT USING (true)', t);
    EXECUTE format('CREATE POLICY catalog_write ON %I FOR ALL
                    USING (app_role() IN (''SUPER_ADMIN'', ''EXPERT_REVIEWER''))
                    WITH CHECK (app_role() IN (''SUPER_ADMIN'', ''EXPERT_REVIEWER''))', t);
  END LOOP;
END $$;
