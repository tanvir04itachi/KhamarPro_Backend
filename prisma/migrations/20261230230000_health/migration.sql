-- B23: schedule of a batch and what was given to it (DatabaseSchema §10; FR-HLT-02, -04, -05).
-- CreateEnum
CREATE TYPE "schedule_item_type" AS ENUM ('VACCINATION', 'TREATMENT', 'SAMPLING', 'CHECK');

-- CreateEnum
CREATE TYPE "task_status" AS ENUM ('PENDING', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "health_event_type" AS ENUM ('VACCINATION', 'TREATMENT', 'DISEASE', 'POST_MORTEM', 'LAB', 'PREVENTIVE');

-- CreateEnum
CREATE TYPE "health_route" AS ENUM ('DRINKING_WATER', 'FEED', 'EYE_DROP', 'NOSE_DROP', 'SPRAY', 'INJECTION', 'WING_WEB', 'POND_WATER', 'OTHER');

-- CreateTable
CREATE TABLE "schedule_task" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "item_key" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "kind" "schedule_item_type" NOT NULL,
    "name_bn" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "note" TEXT,
    "planned_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "due_until" DATE,
    "status" "task_status" NOT NULL DEFAULT 'PENDING',
    "done_at" TIMESTAMPTZ,
    "done_by" UUID,
    "health_event_id" UUID,
    "skip_reason" TEXT,
    "reschedule_reason" TEXT,
    "rescheduled_at" TIMESTAMPTZ,
    "rescheduled_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedule_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_event" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "type" "health_event_type" NOT NULL,
    "event_date" DATE NOT NULL,
    "product_id" UUID,
    "item_id" UUID,
    "lot_id" UUID,
    "product_name" TEXT NOT NULL,
    "batch_no" TEXT,
    "expiry_date" DATE,
    "dose" DECIMAL(12,3),
    "dose_unit" TEXT,
    "route" "health_route",
    "qty" DECIMAL(14,3),
    "qty_unit" "qty_unit",
    "duration_days" INTEGER,
    "negative_stock_reason" TEXT,
    "notes" TEXT,
    "administered_by" UUID NOT NULL,
    "client_created_at" TIMESTAMPTZ,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "health_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "schedule_task_tenant_id_due_date_id_idx" ON "schedule_task"("tenant_id", "due_date", "id");

-- CreateIndex
CREATE INDEX "schedule_task_tenant_id_batch_id_due_date_idx" ON "schedule_task"("tenant_id", "batch_id", "due_date");

-- CreateIndex
CREATE INDEX "schedule_task_tenant_id_sync_seq_idx" ON "schedule_task"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_task_batch_id_item_key_day_key" ON "schedule_task"("batch_id", "item_key", "day");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_task_tenant_id_health_event_id_key" ON "schedule_task"("tenant_id", "health_event_id");

-- CreateIndex
CREATE INDEX "health_event_tenant_id_batch_id_event_date_id_idx" ON "health_event"("tenant_id", "batch_id", "event_date", "id");

-- CreateIndex
CREATE INDEX "health_event_tenant_id_sync_seq_idx" ON "health_event"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "health_event_tenant_id_id_key" ON "health_event"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_done_by_fkey" FOREIGN KEY ("done_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_rescheduled_by_fkey" FOREIGN KEY ("rescheduled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_tenant_id_health_event_id_fkey" FOREIGN KEY ("tenant_id", "health_event_id") REFERENCES "health_event"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_tenant_id_item_id_fkey" FOREIGN KEY ("tenant_id", "item_id") REFERENCES "inventory_item"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_tenant_id_lot_id_fkey" FOREIGN KEY ("tenant_id", "lot_id") REFERENCES "stock_lot"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_administered_by_fkey" FOREIGN KEY ("administered_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_cancelled_by_fkey" FOREIGN KEY ("cancelled_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_dates_check"
  CHECK (day >= 0 AND (due_until IS NULL OR due_until >= due_date));
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_status_check" CHECK (
  (status = 'PENDING') = (done_at IS NULL)
  AND (done_at IS NULL) = (done_by IS NULL)
  AND (status = 'SKIPPED') = (skip_reason IS NOT NULL)
  AND (health_event_id IS NULL OR status = 'DONE'));
-- Who gives a vaccine or a medicine writes down what it was (FR-HLT-04).
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_event_check" CHECK (
  (kind IN ('VACCINATION', 'TREATMENT') AND status = 'DONE') = (health_event_id IS NOT NULL));
ALTER TABLE "schedule_task" ADD CONSTRAINT "schedule_task_reschedule_check" CHECK (
  (reschedule_reason IS NULL) = (rescheduled_at IS NULL)
  AND (rescheduled_at IS NULL) = (rescheduled_by IS NULL));
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_amounts_check" CHECK (
  dose > 0 AND qty > 0 AND duration_days >= 0
  AND (dose IS NULL) = (dose_unit IS NULL)
  AND (qty IS NULL) = (qty_unit IS NULL));
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_stock_check" CHECK (
  (item_id IS NULL OR qty IS NOT NULL)
  AND (item_id IS NOT NULL OR (lot_id IS NULL AND negative_stock_reason IS NULL)));
ALTER TABLE "health_event" ADD CONSTRAINT "health_event_cancel_check" CHECK (
  (cancelled_at IS NULL) = (cancelled_by IS NULL) AND (cancelled_at IS NULL) = (cancel_reason IS NULL));

-- Change feed (§1.3).
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "schedule_task"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "health_event"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

-- What was given is only added. A wrong record is cancelled, once, and written again.
CREATE FUNCTION trg_health_event_cancel_only() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := ARRAY['cancelled_at', 'cancelled_by', 'cancel_reason', 'version', 'sync_seq', 'updated_at'];
BEGIN
  IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL
     OR to_jsonb(NEW) - free <> to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'APPEND_ONLY: health_event can only be cancelled' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cancel_only BEFORE UPDATE ON "health_event"
  FOR EACH ROW EXECUTE FUNCTION trg_health_event_cancel_only();
CREATE TRIGGER deny_delete BEFORE DELETE ON "health_event"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security: tenant-isolated; no DELETE policy.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['schedule_task', 'health_event'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                      USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
