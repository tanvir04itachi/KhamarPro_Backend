-- B19: weight samples of a batch (DatabaseSchema §8; FR-SMP-01, -02, -05).
-- AlterTable
ALTER TABLE "batch_kpi" ADD COLUMN     "daily_gain_g" DECIMAL(14,3),
ADD COLUMN     "latest_sample_date" DATE;

-- CreateTable
CREATE TABLE "sample" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "sample_date" DATE NOT NULL,
    "sample_count" INTEGER NOT NULL,
    "total_weight_kg" DECIMAL(12,3) NOT NULL,
    "individual_weights_kg" DECIMAL(12,3)[],
    "avg_weight_kg" DECIMAL(12,6) NOT NULL,
    "cv_pct" DECIMAL(9,3),
    "notes" TEXT,
    "client_created_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sample_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sample_tenant_id_batch_id_sample_date_sync_seq_idx" ON "sample"("tenant_id", "batch_id", "sample_date", "sync_seq");

-- CreateIndex
CREATE INDEX "sample_tenant_id_sync_seq_idx" ON "sample"("tenant_id", "sync_seq");

-- AddForeignKey
ALTER TABLE "sample" ADD CONSTRAINT "sample_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample" ADD CONSTRAINT "sample_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample" ADD CONSTRAINT "sample_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks. Without individual weights the list is empty.
ALTER TABLE "sample" ADD CONSTRAINT "sample_weights_check"
  CHECK (sample_count > 0 AND total_weight_kg > 0 AND avg_weight_kg > 0 AND cv_pct >= 0);
ALTER TABLE "sample" ADD CONSTRAINT "sample_individual_check"
  CHECK (individual_weights_kg IS NOT NULL
     AND cardinality(individual_weights_kg) IN (0, sample_count)
     AND 0 < ALL (individual_weights_kg));

-- Change feed (§1.3).
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "sample"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

-- A weighing is only added (SyncProtocol §3, APPEND); a wrong one is weighed again.
CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON "sample"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security: tenant-isolated, select and insert only.
ALTER TABLE "sample" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sample" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "sample" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "sample" FOR INSERT WITH CHECK (tenant_id = app_tenant());
