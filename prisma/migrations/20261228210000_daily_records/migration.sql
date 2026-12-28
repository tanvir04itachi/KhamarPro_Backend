-- B15: daily records (DatabaseSchema §7): entries, the merged day, deaths by cause, edits and late approvals.

-- CreateEnum
CREATE TYPE "entry_source" AS ENUM ('OWNER_APP', 'WORKER_APP', 'WEB', 'AGENT', 'DEALER', 'SMS', 'IMPORT');

-- CreateEnum
CREATE TYPE "late_approval_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "daily_record_entry" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "record_date" DATE NOT NULL,
    "mortality" INTEGER NOT NULL DEFAULT 0,
    "culls" INTEGER NOT NULL DEFAULT 0,
    "feed" JSONB NOT NULL DEFAULT '[]',
    "feed_kg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "water_l" DECIMAL(12,3),
    "temp_c" DECIMAL(5,2),
    "humidity_pct" DECIMAL(5,2),
    "tasks_done" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "source" "entry_source" NOT NULL,
    "device_id" UUID NOT NULL,
    "entered_by" UUID NOT NULL,
    "is_late" BOOLEAN NOT NULL,
    "late_reason" TEXT,
    "late_approval_status" "late_approval_status",
    "client_created_at" TIMESTAMPTZ,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_record_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_record" (
    "batch_id" UUID NOT NULL,
    "record_date" DATE NOT NULL,
    "tenant_id" UUID NOT NULL,
    "mortality" INTEGER NOT NULL,
    "culls" INTEGER NOT NULL,
    "feed_kg" DECIMAL(14,3) NOT NULL,
    "water_l" DECIMAL(12,3),
    "temp_c" DECIMAL(5,2),
    "humidity_pct" DECIMAL(5,2),
    "tasks_done" TEXT[],
    "notes" TEXT,
    "entry_count" INTEGER NOT NULL,
    "conflict_flag" BOOLEAN NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_record_pkey" PRIMARY KEY ("batch_id","record_date")
);

-- CreateTable
CREATE TABLE "mortality_detail" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "record_date" DATE NOT NULL,
    "entry_id" UUID NOT NULL,
    "cause_id" UUID NOT NULL,
    "count" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "mortality_detail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_record_revision" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "changes" JSONB NOT NULL,
    "reason" TEXT,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "daily_record_revision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "late_entry_approval" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "status" "late_approval_status" NOT NULL,
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "late_entry_approval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "daily_record_entry_tenant_id_sync_seq_idx" ON "daily_record_entry"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "daily_record_entry_tenant_id_batch_id_record_date_id_key" ON "daily_record_entry"("tenant_id", "batch_id", "record_date", "id");

-- CreateIndex
CREATE UNIQUE INDEX "daily_record_entry_tenant_id_id_key" ON "daily_record_entry"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "daily_record_tenant_id_sync_seq_idx" ON "daily_record"("tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "mortality_detail_tenant_id_batch_id_record_date_entry_id_idx" ON "mortality_detail"("tenant_id", "batch_id", "record_date", "entry_id");

-- CreateIndex
CREATE INDEX "daily_record_revision_tenant_id_entry_id_changed_at_idx" ON "daily_record_revision"("tenant_id", "entry_id", "changed_at");

-- CreateIndex
CREATE INDEX "late_entry_approval_tenant_id_status_created_at_id_idx" ON "late_entry_approval"("tenant_id", "status", "created_at", "id");

-- CreateIndex
CREATE INDEX "late_entry_approval_tenant_id_sync_seq_idx" ON "late_entry_approval"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "late_entry_approval_tenant_id_entry_id_key" ON "late_entry_approval"("tenant_id", "entry_id");

-- AddForeignKey
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_entered_by_fkey" FOREIGN KEY ("entered_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record" ADD CONSTRAINT "daily_record_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record" ADD CONSTRAINT "daily_record_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_tenant_id_batch_id_record_date_entry_id_fkey" FOREIGN KEY ("tenant_id", "batch_id", "record_date", "entry_id") REFERENCES "daily_record_entry"("tenant_id", "batch_id", "record_date", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_cause_id_fkey" FOREIGN KEY ("cause_id") REFERENCES "mortality_cause"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record_revision" ADD CONSTRAINT "daily_record_revision_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record_revision" ADD CONSTRAINT "daily_record_revision_tenant_id_entry_id_fkey" FOREIGN KEY ("tenant_id", "entry_id") REFERENCES "daily_record_entry"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_record_revision" ADD CONSTRAINT "daily_record_revision_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_tenant_id_entry_id_fkey" FOREIGN KEY ("tenant_id", "entry_id") REFERENCES "daily_record_entry"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_counts_check"
  CHECK (mortality >= 0 AND culls >= 0 AND feed_kg >= 0 AND water_l >= 0);
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_climate_check"
  CHECK (temp_c BETWEEN -10 AND 60 AND humidity_pct BETWEEN 0 AND 100);
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_feed_check"
  CHECK (jsonb_typeof(feed) = 'array');
-- An entry that needed approval is late and says why (BR-05, M-45).
ALTER TABLE "daily_record_entry" ADD CONSTRAINT "daily_record_entry_late_check"
  CHECK (late_approval_status IS NULL OR (is_late AND coalesce(late_reason, '') ~ '\S'));
ALTER TABLE "daily_record" ADD CONSTRAINT "daily_record_counts_check"
  CHECK (mortality >= 0 AND culls >= 0 AND feed_kg >= 0 AND entry_count >= 0);
ALTER TABLE "mortality_detail" ADD CONSTRAINT "mortality_detail_count_check" CHECK (count <> 0);
ALTER TABLE "daily_record_revision" ADD CONSTRAINT "daily_record_revision_changes_check"
  CHECK (jsonb_typeof(changes) = 'object');
ALTER TABLE "late_entry_approval" ADD CONSTRAINT "late_entry_approval_decision_check" CHECK (
  (status = 'PENDING') = (decided_at IS NULL) AND (decided_at IS NULL) = (decided_by IS NULL)
  AND (status <> 'REJECTED' OR coalesce(note, '') ~ '\S'));

DO $$
DECLARE t text;
BEGIN
  -- Change feed (§1.3).
  FOREACH t IN ARRAY ARRAY['daily_record_entry', 'daily_record', 'late_entry_approval'] LOOP
    EXECUTE format('CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_sync_bump()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['mortality_detail', 'daily_record_revision'] LOOP
    EXECUTE format('CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation()', t);
  END LOOP;
  -- Row-level security: tenant-isolated per command, no DELETE policy; append-only tables no UPDATE.
  FOREACH t IN ARRAY ARRAY['daily_record_entry', 'daily_record', 'late_entry_approval',
                           'mortality_detail', 'daily_record_revision'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
    IF t NOT IN ('mortality_detail', 'daily_record_revision') THEN
      EXECUTE format('CREATE POLICY tenant_isolation_update ON %I FOR UPDATE
                      USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END IF;
  END LOOP;
END $$;
