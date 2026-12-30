-- B20: suppliers, items, purchases and stock (DatabaseSchema §9; FR-INV-01, -02, -04, -13; FR-BAT-01).
-- CreateEnum
CREATE TYPE "supplier_type" AS ENUM ('FEED', 'CHICK', 'FINGERLING', 'MEDICINE', 'OTHER');

-- CreateEnum
CREATE TYPE "stock_unit" AS ENUM ('KG', 'L', 'PIECE', 'DOSE');

-- CreateEnum
CREATE TYPE "qty_unit" AS ENUM ('KG', 'G', 'BAG', 'SCOOP', 'LITRE', 'ML', 'PIECE', 'DOZEN', 'HALI', 'TRAY', 'MAUND', 'SEER', 'VIAL', 'DOSE');

-- CreateEnum
CREATE TYPE "movement_type" AS ENUM ('PURCHASE', 'CONSUME', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUST', 'MIX_PRODUCE', 'MIX_CONSUME', 'OPENING');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('PAID', 'PARTIAL', 'CREDIT');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('CASH', 'BKASH', 'NAGAD', 'BANK', 'CARD', 'DEALER_OFFSET');

-- AlterTable
ALTER TABLE "batch" ADD COLUMN     "source_supplier_id" UUID;

-- CreateTable
CREATE TABLE "supplier" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type" "supplier_type" NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" VARCHAR(16),
    "address" TEXT,
    "opening_balance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "field_versions" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "item_category" NOT NULL,
    "base_unit" "stock_unit" NOT NULL,
    "pack_size_kg" DECIMAL(12,3),
    "doses_per_vial" INTEGER,
    "product_id" UUID,
    "withdrawal_days" INTEGER,
    "shelf_life_days" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "field_versions" JSONB NOT NULL DEFAULT '{}',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_date" DATE NOT NULL,
    "discount" DECIMAL(15,2) NOT NULL,
    "transport_cost" DECIMAL(15,2) NOT NULL,
    "total" DECIMAL(15,2) NOT NULL,
    "paid" DECIMAL(15,2) NOT NULL,
    "due" DECIMAL(15,2) NOT NULL,
    "due_date" DATE,
    "payment_status" "payment_status" NOT NULL,
    "payment_method" "payment_method",
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_line" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" UUID NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "qty_unit" "qty_unit" NOT NULL,
    "qty_base" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(15,2) NOT NULL,
    "cash_unit_price" DECIMAL(15,2),
    "line_total" DECIMAL(15,2) NOT NULL,
    "batch_no" TEXT,
    "expiry_date" DATE,

    CONSTRAINT "purchase_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lot" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "purchase_line_id" UUID,
    "qty_in" DECIMAL(14,3) NOT NULL,
    "qty_remaining" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(15,6) NOT NULL,
    "expiry_date" DATE,
    "received_on" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "lot_id" UUID,
    "item_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "type" "movement_type" NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(15,6) NOT NULL,
    "value" DECIMAL(15,2) NOT NULL,
    "ref_type" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    "batch_id" UUID,
    "moved_on" DATE NOT NULL,
    "reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balance" (
    "item_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "qty_on_hand" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "avg_cost" DECIMAL(15,6) NOT NULL DEFAULT 0,
    "value" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_balance_pkey" PRIMARY KEY ("item_id","farm_id")
);

-- CreateIndex
CREATE INDEX "supplier_tenant_id_sync_seq_idx" ON "supplier"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "supplier_tenant_id_created_at_id_idx" ON "supplier"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_tenant_id_id_key" ON "supplier"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "inventory_item_tenant_id_sync_seq_idx" ON "inventory_item"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "inventory_item_tenant_id_created_at_id_idx" ON "inventory_item"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_item_tenant_id_id_key" ON "inventory_item"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "purchase_tenant_id_sync_seq_idx" ON "purchase"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "purchase_tenant_id_purchase_date_id_idx" ON "purchase"("tenant_id", "purchase_date", "id");

-- CreateIndex
CREATE INDEX "purchase_tenant_id_supplier_id_purchase_date_idx" ON "purchase"("tenant_id", "supplier_id", "purchase_date");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_tenant_id_id_key" ON "purchase"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_line_tenant_id_id_key" ON "purchase_line"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_line_tenant_id_purchase_id_line_no_key" ON "purchase_line"("tenant_id", "purchase_id", "line_no");

-- CreateIndex
CREATE INDEX "stock_lot_tenant_id_sync_seq_idx" ON "stock_lot"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "stock_lot_tenant_id_id_key" ON "stock_lot"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_lot_tenant_id_purchase_line_id_key" ON "stock_lot"("tenant_id", "purchase_line_id");

-- CreateIndex
CREATE INDEX "stock_movement_tenant_id_sync_seq_idx" ON "stock_movement"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "stock_movement_tenant_id_item_id_farm_id_moved_on_id_idx" ON "stock_movement"("tenant_id", "item_id", "farm_id", "moved_on", "id");

-- CreateIndex
CREATE INDEX "stock_movement_tenant_id_farm_id_moved_on_id_idx" ON "stock_movement"("tenant_id", "farm_id", "moved_on", "id");

-- CreateIndex
CREATE INDEX "stock_balance_tenant_id_farm_id_idx" ON "stock_balance"("tenant_id", "farm_id");

-- CreateIndex
CREATE INDEX "stock_balance_tenant_id_sync_seq_idx" ON "stock_balance"("tenant_id", "sync_seq");

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_tenant_id_source_supplier_id_fkey" FOREIGN KEY ("tenant_id", "source_supplier_id") REFERENCES "supplier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "supplier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_tenant_id_purchase_id_fkey" FOREIGN KEY ("tenant_id", "purchase_id") REFERENCES "purchase"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_tenant_id_purchase_line_id_fkey" FOREIGN KEY ("tenant_id", "purchase_line_id") REFERENCES "purchase_line"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_tenant_id_lot_id_fkey" FOREIGN KEY ("tenant_id", "lot_id") REFERENCES "stock_lot"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_mobile_check" CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_opening_check" CHECK (opening_balance >= 0);
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_pack_check"
  CHECK (pack_size_kg > 0 AND doses_per_vial > 0
     AND (pack_size_kg IS NULL OR base_unit = 'KG') AND (doses_per_vial IS NULL OR base_unit = 'DOSE'));
ALTER TABLE "inventory_item" ADD CONSTRAINT "inventory_item_days_check"
  CHECK (withdrawal_days >= 0 AND shelf_life_days > 0);
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_amounts_check"
  CHECK (discount >= 0 AND transport_cost >= 0 AND paid >= 0 AND due >= 0 AND total = paid + due);
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_payment_check"
  CHECK (CASE payment_status WHEN 'PAID' THEN due = 0 WHEN 'CREDIT' THEN paid = 0 AND due > 0
              ELSE paid > 0 AND due > 0 END
     AND (payment_method IS NOT NULL) = (paid > 0)
     AND (due_date IS NULL OR (due > 0 AND due_date >= purchase_date)));
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_amounts_check"
  CHECK (line_no > 0 AND qty > 0 AND qty_base > 0 AND unit_price >= 0 AND cash_unit_price >= 0 AND line_total >= 0);
ALTER TABLE "stock_lot" ADD CONSTRAINT "stock_lot_amounts_check"
  CHECK (qty_in > 0 AND qty_remaining BETWEEN 0 AND qty_in AND unit_cost >= 0);
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_amounts_check" CHECK (qty <> 0 AND unit_cost >= 0);
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_cost_check" CHECK (avg_cost >= 0);

-- Lots that still hold something, in the order they are used up, and by expiry (DatabaseSchema §20).
CREATE INDEX "stock_lot_in_stock_idx" ON "stock_lot"("tenant_id", "farm_id", "item_id", "received_on")
  WHERE qty_remaining > 0;
CREATE INDEX "stock_lot_expiry_idx" ON "stock_lot"("tenant_id", "farm_id", "expiry_date")
  WHERE qty_remaining > 0 AND expiry_date IS NOT NULL;

-- Change feed (§1.3), merge field by field (SyncProtocol §6.1), append-only tables, row-level security
-- per command without a DELETE policy.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['supplier', 'inventory_item', 'purchase', 'stock_lot', 'stock_movement', 'stock_balance'] LOOP
    EXECUTE format('CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_sync_bump()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['supplier', 'inventory_item'] LOOP
    EXECUTE format('CREATE TRIGGER track_fields BEFORE UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_track_fields()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['purchase', 'purchase_line', 'stock_movement'] LOOP
    EXECUTE format('CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['supplier', 'inventory_item', 'purchase', 'purchase_line', 'stock_lot',
                           'stock_movement', 'stock_balance'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['supplier', 'inventory_item', 'stock_lot', 'stock_balance'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
