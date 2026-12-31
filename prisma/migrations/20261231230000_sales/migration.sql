-- B28: buyers, sales with deductions, payments and what they settle (DatabaseSchema §11; FR-SAL-01..08, -12).
-- CreateEnum
CREATE TYPE "buyer_type" AS ENUM ('PAIKAR', 'ARATDAR', 'DEALER', 'COMPANY', 'RETAIL', 'OTHER');

-- CreateEnum
CREATE TYPE "product_type" AS ENUM ('LIVE_BIRD', 'LIVE_FISH', 'EGG', 'SPENT_HEN', 'LITTER', 'FEED_BAG', 'OTHER');

-- CreateEnum
CREATE TYPE "pricing_unit" AS ENUM ('PER_KG', 'PER_PIECE', 'PER_DOZEN', 'PER_HUNDRED', 'PER_MAUND');

-- CreateEnum
CREATE TYPE "sale_channel" AS ENUM ('DIRECT', 'DEALER_BUYBACK', 'ARATDAR', 'CONTRACT');

-- CreateEnum
CREATE TYPE "deduction_type" AS ENUM ('SHRINKAGE', 'COMMISSION', 'TOLL', 'TRANSPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "payment_party" AS ENUM ('BUYER', 'SUPPLIER', 'DEALER', 'WORKER');

-- CreateEnum
CREATE TYPE "payment_direction" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "allocation_target" AS ENUM ('OPENING', 'SALE', 'PURCHASE', 'EXPENSE', 'DEALER_ENTRY');

-- CreateTable
CREATE TABLE "buyer" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "type" "buyer_type" NOT NULL,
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

    CONSTRAINT "buyer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "sale_date" DATE NOT NULL,
    "product_type" "product_type" NOT NULL,
    "is_final" BOOLEAN NOT NULL,
    "qty_units" INTEGER,
    "farm_weight_kg" DECIMAL(12,3),
    "buyer_weight_kg" DECIMAL(12,3),
    "settlement_weight_kg" DECIMAL(12,3),
    "pricing_unit" "pricing_unit" NOT NULL,
    "unit_price" DECIMAL(15,2) NOT NULL,
    "gross_amount" DECIMAL(15,2) NOT NULL,
    "deduction_total" DECIMAL(15,2) NOT NULL,
    "net_amount" DECIMAL(15,2) NOT NULL,
    "paid" DECIMAL(15,2) NOT NULL,
    "due" DECIMAL(15,2) NOT NULL,
    "channel" "sale_channel" NOT NULL,
    "vehicle_no" TEXT,
    "withdrawal_override_reason" TEXT,
    "withdrawal_override_by" UUID,
    "withdrawal_blocked_until" DATE,
    "withdrawal_unverified_confirmed" BOOLEAN NOT NULL,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "client_created_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_deduction" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "type" "deduction_type" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "sale_deduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "party_type" "payment_party" NOT NULL,
    "buyer_id" UUID,
    "direction" "payment_direction" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "unallocated" DECIMAL(15,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "reference" TEXT,
    "paid_on" DATE NOT NULL,
    "sale_id" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "target_type" "allocation_target" NOT NULL,
    "sale_id" UUID,
    "amount" DECIMAL(15,2) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payment_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "buyer_tenant_id_sync_seq_idx" ON "buyer"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "buyer_tenant_id_created_at_id_idx" ON "buyer"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "buyer_tenant_id_id_key" ON "buyer"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "sale_tenant_id_sync_seq_idx" ON "sale"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "sale_tenant_id_sale_date_id_idx" ON "sale"("tenant_id", "sale_date", "id");

-- CreateIndex
CREATE INDEX "sale_tenant_id_batch_id_sale_date_idx" ON "sale"("tenant_id", "batch_id", "sale_date");

-- CreateIndex
CREATE INDEX "sale_tenant_id_buyer_id_sale_date_idx" ON "sale"("tenant_id", "buyer_id", "sale_date");

-- CreateIndex
CREATE UNIQUE INDEX "sale_tenant_id_id_key" ON "sale"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_deduction_tenant_id_id_key" ON "sale_deduction"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_deduction_tenant_id_sale_id_line_no_key" ON "sale_deduction"("tenant_id", "sale_id", "line_no");

-- CreateIndex
CREATE INDEX "payment_tenant_id_sync_seq_idx" ON "payment"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "payment_tenant_id_paid_on_id_idx" ON "payment"("tenant_id", "paid_on", "id");

-- CreateIndex
CREATE INDEX "payment_tenant_id_buyer_id_paid_on_idx" ON "payment"("tenant_id", "buyer_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "payment_tenant_id_id_key" ON "payment"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_tenant_id_sale_id_key" ON "payment"("tenant_id", "sale_id");

-- CreateIndex
CREATE INDEX "payment_allocation_tenant_id_payment_id_idx" ON "payment_allocation"("tenant_id", "payment_id");

-- CreateIndex
CREATE INDEX "payment_allocation_tenant_id_sale_id_idx" ON "payment_allocation"("tenant_id", "sale_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocation_tenant_id_id_key" ON "payment_allocation"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "buyer" ADD CONSTRAINT "buyer_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buyer" ADD CONSTRAINT "buyer_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_buyer_id_fkey" FOREIGN KEY ("tenant_id", "buyer_id") REFERENCES "buyer"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_withdrawal_override_by_fkey" FOREIGN KEY ("withdrawal_override_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_deduction" ADD CONSTRAINT "sale_deduction_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_deduction" ADD CONSTRAINT "sale_deduction_tenant_id_sale_id_fkey" FOREIGN KEY ("tenant_id", "sale_id") REFERENCES "sale"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_buyer_id_fkey" FOREIGN KEY ("tenant_id", "buyer_id") REFERENCES "buyer"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_sale_id_fkey" FOREIGN KEY ("tenant_id", "sale_id") REFERENCES "sale"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_tenant_id_payment_id_fkey" FOREIGN KEY ("tenant_id", "payment_id") REFERENCES "payment"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_tenant_id_sale_id_fkey" FOREIGN KEY ("tenant_id", "sale_id") REFERENCES "sale"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "buyer" ADD CONSTRAINT "buyer_mobile_check" CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "buyer" ADD CONSTRAINT "buyer_opening_check" CHECK (opening_balance >= 0);
ALTER TABLE "sale" ADD CONSTRAINT "sale_amounts_check" CHECK (
  qty_units > 0 AND farm_weight_kg > 0 AND buyer_weight_kg > 0 AND settlement_weight_kg > 0
  AND unit_price > 0 AND gross_amount >= 0 AND deduction_total BETWEEN 0 AND gross_amount
  AND net_amount = gross_amount - deduction_total);
ALTER TABLE "sale" ADD CONSTRAINT "sale_paid_check" CHECK (
  CASE WHEN cancelled_at IS NULL THEN paid >= 0 AND due >= 0 AND net_amount = paid + due
       ELSE paid = 0 AND due = 0 END);
-- Animals are always counted and weighed; anything else needs the measure of its price.
ALTER TABLE "sale" ADD CONSTRAINT "sale_measure_check" CHECK (
  (product_type NOT IN ('LIVE_BIRD', 'LIVE_FISH', 'SPENT_HEN')
     OR (qty_units IS NOT NULL AND settlement_weight_kg IS NOT NULL))
  AND CASE WHEN pricing_unit IN ('PER_KG', 'PER_MAUND') THEN settlement_weight_kg IS NOT NULL
           ELSE qty_units IS NOT NULL END);
ALTER TABLE "sale" ADD CONSTRAINT "sale_override_check" CHECK (
  (withdrawal_override_reason IS NULL) = (withdrawal_override_by IS NULL)
  AND (withdrawal_override_reason IS NULL) = (withdrawal_blocked_until IS NULL));
ALTER TABLE "sale" ADD CONSTRAINT "sale_cancel_check" CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));
ALTER TABLE "sale_deduction" ADD CONSTRAINT "sale_deduction_amount_check" CHECK (line_no > 0 AND amount > 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_amounts_check" CHECK (
  amount > 0 AND unallocated BETWEEN 0 AND amount AND (cancelled_at IS NULL OR unallocated = 0));
ALTER TABLE "payment" ADD CONSTRAINT "payment_party_check" CHECK (
  (party_type = 'BUYER') = (buyer_id IS NOT NULL) AND (sale_id IS NULL OR buyer_id IS NOT NULL));
ALTER TABLE "payment" ADD CONSTRAINT "payment_cancel_check" CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_target_check" CHECK (
  amount <> 0 AND (target_type = 'SALE') = (sale_id IS NOT NULL));

-- What is still owed, and advances that can settle the next sale.
CREATE INDEX "sale_due_idx" ON "sale"("tenant_id", "buyer_id", "sale_date") WHERE due > 0;
CREATE INDEX "payment_advance_idx" ON "payment"("tenant_id", "buyer_id", "paid_on") WHERE unallocated > 0;

-- A sale and a payment stay as they were written. Only the columns named by the trigger may change, and
-- nothing does after the cancellation.
CREATE FUNCTION trg_keep_as_written() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := TG_ARGV || ARRAY['cancelled_at', 'cancelled_by', 'cancel_reason', 'version', 'sync_seq', 'updated_at'];
BEGIN
  IF OLD.cancelled_at IS NOT NULL OR to_jsonb(NEW) - free <> to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'APPEND_ONLY: % can only be cancelled', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER keep_as_written BEFORE UPDATE ON "sale"
  FOR EACH ROW EXECUTE FUNCTION trg_keep_as_written('paid', 'due');
CREATE TRIGGER keep_as_written BEFORE UPDATE ON "payment"
  FOR EACH ROW EXECUTE FUNCTION trg_keep_as_written('unallocated');

-- Change feed (§1.3), merge field by field (SyncProtocol §6.1), append-only tables, row-level security
-- per command without a DELETE policy.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['buyer', 'sale', 'payment'] LOOP
    EXECUTE format('CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_sync_bump()', t);
  END LOOP;
  CREATE TRIGGER track_fields BEFORE UPDATE ON "buyer" FOR EACH ROW EXECUTE FUNCTION trg_track_fields();
  FOREACH t IN ARRAY ARRAY['sale', 'payment'] LOOP
    EXECUTE format('CREATE TRIGGER deny_delete BEFORE DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['sale_deduction', 'payment_allocation'] LOOP
    EXECUTE format('CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['buyer', 'sale', 'sale_deduction', 'payment', 'payment_allocation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['buyer', 'sale', 'payment'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
