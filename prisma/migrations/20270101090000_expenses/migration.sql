-- B29: expenses and how they are shared, payments to suppliers, cancelling a purchase (DatabaseSchema §9, §11, §12;
-- FR-FIN-01, -02, -04, -08).
-- CreateEnum
CREATE TYPE "expense_category" AS ENUM ('DOC', 'FINGERLING', 'FEED', 'MEDICINE', 'VACCINE', 'LABOUR', 'ELECTRICITY', 'FUEL', 'WATER', 'LIME_FERTILIZER', 'LITTER', 'LEASE', 'REPAIR', 'TRANSPORT', 'INSURANCE', 'INTEREST', 'OTHER');

-- CreateEnum
CREATE TYPE "allocation_rule_kind" AS ENUM ('DIRECT', 'DAYS', 'AREA', 'POP_DAYS');

-- AlterTable
ALTER TABLE "purchase" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ,
ADD COLUMN     "cancelled_by" UUID;

-- AlterTable
ALTER TABLE "payment" ADD COLUMN     "purchase_id" UUID,
ADD COLUMN     "supplier_id" UUID;

-- AlterTable
ALTER TABLE "payment_allocation" ADD COLUMN     "purchase_id" UUID;

-- CreateTable
CREATE TABLE "expense" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "batch_id" UUID,
    "unit_id" UUID,
    "category" "expense_category" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "expense_date" DATE NOT NULL,
    "allocation_rule" "allocation_rule_kind" NOT NULL,
    "period_from" DATE,
    "period_to" DATE,
    "payment_method" "payment_method" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_allocation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "expense_id" UUID,
    "power_outage_id" UUID,
    "batch_id" UUID NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "weight" DECIMAL(20,3) NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_rule" (
    "tenant_id" UUID NOT NULL,
    "category" "expense_category" NOT NULL,
    "rule" "allocation_rule_kind" NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_rule_pkey" PRIMARY KEY ("tenant_id","category")
);

-- CreateIndex
CREATE INDEX "expense_tenant_id_sync_seq_idx" ON "expense"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "expense_tenant_id_expense_date_id_idx" ON "expense"("tenant_id", "expense_date", "id");

-- CreateIndex
CREATE INDEX "expense_tenant_id_farm_id_period_to_idx" ON "expense"("tenant_id", "farm_id", "period_to");

-- CreateIndex
CREATE INDEX "expense_tenant_id_batch_id_idx" ON "expense"("tenant_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_tenant_id_id_key" ON "expense"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "expense_allocation_tenant_id_batch_id_idx" ON "expense_allocation"("tenant_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_allocation_tenant_id_expense_id_batch_id_key" ON "expense_allocation"("tenant_id", "expense_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_allocation_tenant_id_power_outage_id_batch_id_key" ON "expense_allocation"("tenant_id", "power_outage_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "power_outage_tenant_id_id_key" ON "power_outage"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "payment_tenant_id_supplier_id_paid_on_idx" ON "payment"("tenant_id", "supplier_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "payment_tenant_id_purchase_id_key" ON "payment"("tenant_id", "purchase_id");

-- CreateIndex
CREATE INDEX "payment_allocation_tenant_id_purchase_id_idx" ON "payment_allocation"("tenant_id", "purchase_id");

-- AddForeignKey
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "supplier"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_tenant_id_purchase_id_fkey" FOREIGN KEY ("tenant_id", "purchase_id") REFERENCES "purchase"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_tenant_id_purchase_id_fkey" FOREIGN KEY ("tenant_id", "purchase_id") REFERENCES "purchase"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_tenant_id_farm_id_unit_id_fkey" FOREIGN KEY ("tenant_id", "farm_id", "unit_id") REFERENCES "unit"("tenant_id", "farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense" ADD CONSTRAINT "expense_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocation" ADD CONSTRAINT "expense_allocation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocation" ADD CONSTRAINT "expense_allocation_tenant_id_expense_id_fkey" FOREIGN KEY ("tenant_id", "expense_id") REFERENCES "expense"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocation" ADD CONSTRAINT "expense_allocation_tenant_id_power_outage_id_fkey" FOREIGN KEY ("tenant_id", "power_outage_id") REFERENCES "power_outage"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocation" ADD CONSTRAINT "expense_allocation_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "expense" ADD CONSTRAINT "expense_amount_check" CHECK (amount > 0);
-- A direct cost belongs to one batch; a shared one is for some days of the farm or of one unit.
ALTER TABLE "expense" ADD CONSTRAINT "expense_target_check" CHECK (
  CASE WHEN allocation_rule = 'DIRECT'
       THEN batch_id IS NOT NULL AND unit_id IS NULL AND period_from IS NULL AND period_to IS NULL
       ELSE batch_id IS NULL AND period_from IS NOT NULL AND period_to IS NOT NULL AND period_to >= period_from END);
ALTER TABLE "expense" ADD CONSTRAINT "expense_cancel_check" CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));
ALTER TABLE "expense_allocation" ADD CONSTRAINT "expense_allocation_source_check" CHECK (
  (expense_id IS NULL) <> (power_outage_id IS NULL) AND amount >= 0 AND weight > 0);
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_shared_check" CHECK (rule <> 'DIRECT');

-- What is paid of a purchase follows its payments, and a wrong one can be cancelled.
ALTER TABLE "purchase" DROP CONSTRAINT "purchase_amounts_check";
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_amounts_check" CHECK (
  discount >= 0 AND transport_cost >= 0 AND paid >= 0 AND due >= 0
  AND CASE WHEN cancelled_at IS NULL THEN total = paid + due ELSE paid = 0 AND due = 0 END);
ALTER TABLE "purchase" DROP CONSTRAINT "purchase_payment_check";
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_payment_check" CHECK (
  (cancelled_at IS NOT NULL OR CASE payment_status WHEN 'PAID' THEN due = 0 WHEN 'CREDIT' THEN paid = 0 AND due > 0
                                                   ELSE paid > 0 AND due > 0 END)
  AND (due_date IS NULL OR due_date >= purchase_date));
ALTER TABLE "purchase" ADD CONSTRAINT "purchase_cancel_check" CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));
ALTER TABLE "payment" DROP CONSTRAINT "payment_party_check";
ALTER TABLE "payment" ADD CONSTRAINT "payment_party_check" CHECK (
  (party_type = 'BUYER') = (buyer_id IS NOT NULL) AND (party_type = 'SUPPLIER') = (supplier_id IS NOT NULL)
  AND (sale_id IS NULL OR buyer_id IS NOT NULL) AND (purchase_id IS NULL OR supplier_id IS NOT NULL));
ALTER TABLE "payment_allocation" DROP CONSTRAINT "payment_allocation_target_check";
ALTER TABLE "payment_allocation" ADD CONSTRAINT "payment_allocation_target_check" CHECK (
  amount <> 0 AND (target_type = 'SALE') = (sale_id IS NOT NULL)
  AND (target_type = 'PURCHASE') = (purchase_id IS NOT NULL));

-- The money paid with the purchases so far becomes payments, as it does from now on. Row-level security
-- would hide the rows from the owner of the tables; nobody else can use them before this commits.
ALTER TABLE "purchase" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocation" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "payment" (id, tenant_id, farm_id, party_type, supplier_id, purchase_id, direction, amount, unallocated,
                       method, paid_on, created_by, created_at, updated_at)
SELECT gen_random_uuid(), tenant_id, farm_id, 'SUPPLIER', supplier_id, id, 'OUT', paid, 0,
       payment_method, purchase_date, created_by, created_at, created_at
  FROM "purchase" WHERE paid > 0;
INSERT INTO "payment_allocation" (id, tenant_id, payment_id, target_type, purchase_id, amount, created_at)
SELECT gen_random_uuid(), tenant_id, id, 'PURCHASE', purchase_id, amount, created_at
  FROM "payment" WHERE purchase_id IS NOT NULL;
ALTER TABLE "purchase" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment" FORCE ROW LEVEL SECURITY;
ALTER TABLE "payment_allocation" FORCE ROW LEVEL SECURITY;

-- What is still owed, and advances that can settle the next purchase.
CREATE INDEX "purchase_due_idx" ON "purchase"("tenant_id", "supplier_id", "purchase_date") WHERE due > 0;
CREATE INDEX "payment_supplier_advance_idx" ON "payment"("tenant_id", "supplier_id", "paid_on")
  WHERE unallocated > 0 AND supplier_id IS NOT NULL;

-- A purchase and an expense stay as they were written, as sales and payments do.
DROP TRIGGER deny_update ON "purchase";
CREATE TRIGGER keep_as_written BEFORE UPDATE ON "purchase"
  FOR EACH ROW EXECUTE FUNCTION trg_keep_as_written('paid', 'due', 'payment_status');
CREATE TRIGGER deny_delete BEFORE DELETE ON "purchase" FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();
CREATE POLICY tenant_isolation_update ON "purchase" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "expense" FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER keep_as_written BEFORE UPDATE ON "expense" FOR EACH ROW EXECUTE FUNCTION trg_keep_as_written();
CREATE TRIGGER deny_delete BEFORE DELETE ON "expense" FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security per command. Only the shares and the chosen rules can be deleted: the shares are
-- worked out again, and without a rule the default counts.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expense', 'expense_allocation', 'allocation_rule'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['expense_allocation', 'allocation_rule'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation_delete ON %I FOR DELETE USING (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
