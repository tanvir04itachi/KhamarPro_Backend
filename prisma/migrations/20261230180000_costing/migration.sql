-- B21: feed out of stock, costing, adjustments (DatabaseSchema §9; FR-INV-03, -06, -08; BR-03).
-- CreateEnum
CREATE TYPE "adjustment_reason" AS ENUM ('SPOILAGE', 'THEFT', 'COUNT', 'OTHER');

-- CreateEnum
CREATE TYPE "adjustment_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "daily_record_entry" ADD COLUMN     "negative_stock_reason" TEXT;

-- CreateTable
CREATE TABLE "stock_adjustment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "reason" "adjustment_reason" NOT NULL,
    "note" TEXT NOT NULL,
    "status" "adjustment_status" NOT NULL,
    "created_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_adjustment_tenant_id_status_created_at_id_idx" ON "stock_adjustment"("tenant_id", "status", "created_at", "id");

-- CreateIndex
CREATE INDEX "stock_adjustment_tenant_id_sync_seq_idx" ON "stock_adjustment"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "stock_movement_tenant_id_ref_id_idx" ON "stock_movement"("tenant_id", "ref_id");

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Value checks. Spoilage and theft only take away.
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_qty_check"
  CHECK (qty <> 0 AND (qty < 0 OR reason NOT IN ('SPOILAGE', 'THEFT')));
ALTER TABLE "stock_adjustment" ADD CONSTRAINT "stock_adjustment_decision_check"
  CHECK ((status = 'PENDING') = (decided_by IS NULL) AND (decided_by IS NULL) = (decided_at IS NULL));

-- The feed cost of a batch, and what was used without stock.
CREATE INDEX "stock_movement_batch_idx" ON "stock_movement"("tenant_id", "batch_id") WHERE batch_id IS NOT NULL;
CREATE INDEX "stock_movement_no_lot_idx" ON "stock_movement"("tenant_id", "farm_id", "item_id") WHERE lot_id IS NULL;

CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "stock_adjustment" FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

ALTER TABLE "stock_adjustment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_adjustment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "stock_adjustment" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "stock_adjustment" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "stock_adjustment" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
