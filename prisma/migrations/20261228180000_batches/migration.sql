-- B14: batches (DatabaseSchema §6): batch, stocking_line, batch_kpi and the append-only batch_adjustment.

-- CreateEnum
CREATE TYPE "batch_status" AS ENUM ('ACTIVE', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "culture_mode" AS ENUM ('SINGLE_CYCLE', 'ROLLING');

-- CreateEnum
CREATE TYPE "funding_type" AS ENUM ('CASH', 'DEALER_CREDIT', 'CONTRACT');

-- CreateTable
CREATE TABLE "batch" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "exclusive_unit_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "species_id" UUID NOT NULL,
    "breed_id" UUID,
    "template_version_id" UUID,
    "template_snapshot" JSONB,
    "status" "batch_status" NOT NULL DEFAULT 'ACTIVE',
    "culture_mode" "culture_mode" NOT NULL DEFAULT 'SINGLE_CYCLE',
    "funding_type" "funding_type" NOT NULL DEFAULT 'CASH',
    "start_date" DATE NOT NULL,
    "initial_qty" INTEGER NOT NULL,
    "initial_avg_weight_kg" DECIMAL(12,3),
    "unit_cost" DECIMAL(15,2) NOT NULL,
    "extra_costs" JSONB NOT NULL DEFAULT '[]',
    "supplier_batch_ref" TEXT,
    "notes" TEXT,
    "closed_at" TIMESTAMPTZ,
    "close_grace_until" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stocking_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "species_id" UUID NOT NULL,
    "count" INTEGER NOT NULL,
    "avg_weight_g" DECIMAL(10,3),
    "size_grade" TEXT,
    "unit_cost" DECIMAL(15,2),
    "stocked_on" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "stocking_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batch_kpi" (
    "batch_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "as_of" DATE NOT NULL,
    "age_days" INTEGER NOT NULL,
    "stage" TEXT,
    "population" INTEGER NOT NULL,
    "cum_mortality" INTEGER NOT NULL,
    "cum_culls" INTEGER NOT NULL,
    "lost_units" INTEGER NOT NULL,
    "sold_units" INTEGER NOT NULL,
    "mortality_pct" DECIMAL(7,3) NOT NULL,
    "livability_pct" DECIMAL(7,3) NOT NULL,
    "cum_feed_kg" DECIMAL(14,3) NOT NULL,
    "latest_avg_weight_kg" DECIMAL(12,3),
    "target_avg_weight_kg" DECIMAL(12,3),
    "fcr" DECIMAL(14,3),
    "fcr_target" DECIMAL(7,3),
    "epef" DECIMAL(14,3),
    "sgr" DECIMAL(7,3),
    "biomass_kg" DECIMAL(20,3),
    "feed_days_remaining" DECIMAL(7,1),
    "cost_to_date" DECIMAL(15,2) NOT NULL,
    "projected_profit" DECIMAL(15,2),
    "withdrawal_blocked_until" DATE,
    "last_record_date" DATE,
    "record_completeness_pct" DECIMAL(7,3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batch_kpi_pkey" PRIMARY KEY ("batch_id")
);

-- CreateTable
CREATE TABLE "batch_adjustment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "mortality" INTEGER NOT NULL DEFAULT 0,
    "culls" INTEGER NOT NULL DEFAULT 0,
    "lost" INTEGER NOT NULL DEFAULT 0,
    "feed_kg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "changes" JSONB,
    "reason" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "batch_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "batch_tenant_id_sync_seq_idx" ON "batch"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "batch_tenant_id_created_at_id_idx" ON "batch"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "batch_tenant_id_unit_id_status_idx" ON "batch"("tenant_id", "unit_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "batch_tenant_id_id_key" ON "batch"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "batch_tenant_id_code_key" ON "batch"("tenant_id", "code");

-- CreateIndex
CREATE INDEX "stocking_line_tenant_id_batch_id_idx" ON "stocking_line"("tenant_id", "batch_id");

-- CreateIndex
CREATE INDEX "stocking_line_tenant_id_sync_seq_idx" ON "stocking_line"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "batch_kpi_tenant_id_sync_seq_idx" ON "batch_kpi"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "batch_kpi_tenant_id_batch_id_key" ON "batch_kpi"("tenant_id", "batch_id");

-- CreateIndex
CREATE INDEX "batch_adjustment_tenant_id_batch_id_created_at_idx" ON "batch_adjustment"("tenant_id", "batch_id", "created_at");

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_tenant_id_farm_id_unit_id_fkey" FOREIGN KEY ("tenant_id", "farm_id", "unit_id") REFERENCES "unit"("tenant_id", "farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_species_id_breed_id_fkey" FOREIGN KEY ("species_id", "breed_id") REFERENCES "breed"("species_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "batch_template_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_species_id_fkey" FOREIGN KEY ("species_id") REFERENCES "species"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_kpi" ADD CONSTRAINT "batch_kpi_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_kpi" ADD CONSTRAINT "batch_kpi_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One active batch per exclusive unit (INV-03). The service checks first, for a clear UNIT_OCCUPIED.
CREATE UNIQUE INDEX "batch_one_active_per_exclusive_unit" ON "batch" ("exclusive_unit_id")
  WHERE status = 'ACTIVE' AND deleted_at IS NULL AND exclusive_unit_id IS NOT NULL;

-- Value checks.
ALTER TABLE "batch" ADD CONSTRAINT "batch_exclusive_unit_check" CHECK (exclusive_unit_id = unit_id);
ALTER TABLE "batch" ADD CONSTRAINT "batch_initial_qty_check" CHECK (initial_qty > 0);
ALTER TABLE "batch" ADD CONSTRAINT "batch_initial_weight_check" CHECK (initial_avg_weight_kg > 0);
ALTER TABLE "batch" ADD CONSTRAINT "batch_unit_cost_check" CHECK (unit_cost >= 0);
ALTER TABLE "batch" ADD CONSTRAINT "batch_extra_costs_check" CHECK (jsonb_typeof(extra_costs) = 'array');
ALTER TABLE "batch" ADD CONSTRAINT "batch_template_check"
  CHECK ((template_version_id IS NULL) = (template_snapshot IS NULL));
ALTER TABLE "batch" ADD CONSTRAINT "batch_closed_check" CHECK (
  (status = 'CLOSED') = (closed_at IS NOT NULL) AND (closed_at IS NULL) = (close_grace_until IS NULL)
  AND close_grace_until >= closed_at);
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_kind_check" CHECK (kind IN ('INITIAL', 'RESTOCK'));
ALTER TABLE "stocking_line" ADD CONSTRAINT "stocking_line_values_check"
  CHECK (count > 0 AND avg_weight_g > 0 AND unit_cost >= 0);
-- The population never goes below zero (INV-01, BR-01).
ALTER TABLE "batch_kpi" ADD CONSTRAINT "batch_kpi_counts_check" CHECK (
  population >= 0 AND cum_mortality >= 0 AND cum_culls >= 0 AND lost_units >= 0 AND sold_units >= 0
  AND cum_feed_kg >= 0);
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_kind_check"
  CHECK (kind IN ('CLOSE_REMAINDER', 'POST_CLOSE', 'PLACEMENT'));
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_reason_check"
  CHECK (reason ~ '\S');
ALTER TABLE "batch_adjustment" ADD CONSTRAINT "batch_adjustment_changes_check"
  CHECK ((kind = 'PLACEMENT') = (changes IS NOT NULL));

CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "batch"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "stocking_line"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "batch_kpi"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON "batch_adjustment"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security: tenant-isolated per command, no DELETE policy; adjustments are read and append only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['batch', 'stocking_line', 'batch_kpi', 'batch_adjustment'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
    IF t <> 'batch_adjustment' THEN
      EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                      USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END IF;
  END LOOP;
END $$;
