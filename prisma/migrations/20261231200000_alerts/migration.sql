-- B26 alerts and their thresholds (FR-ALT-01..04, -12, -13; DatabaseSchema §17).
-- CreateEnum
CREATE TYPE "alert_status" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'SNOOZED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "alert_resolution" AS ENUM ('PERSON', 'CLEARED', 'SUPERSEDED', 'BATCH_CLOSED');

-- CreateEnum
CREATE TYPE "threshold_scope" AS ENUM ('TENANT', 'FARM', 'BATCH');

-- AlterEnum
ALTER TYPE "alert_type" ADD VALUE 'SAMPLING_DUE';
ALTER TYPE "alert_type" ADD VALUE 'NOTIFIABLE_DISEASE';

-- AlterTable
ALTER TABLE "alert_rule_default" ADD COLUMN     "checklist" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "suggestions" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "alert" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "batch_id" UUID,
    "type" "alert_type" NOT NULL,
    "severity" "alert_severity" NOT NULL,
    "status" "alert_status" NOT NULL DEFAULT 'OPEN',
    "dedupe_key" TEXT NOT NULL,
    "occasion" TEXT,
    "params" JSONB NOT NULL,
    "threshold" JSONB NOT NULL,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "suggestions" JSONB NOT NULL DEFAULT '[]',
    "first_seen_at" TIMESTAMPTZ NOT NULL,
    "acknowledged_by" UUID,
    "acknowledged_at" TIMESTAMPTZ,
    "acknowledged_device_id" UUID,
    "snoozed_by" UUID,
    "snoozed_at" TIMESTAMPTZ,
    "snoozed_until" TIMESTAMPTZ,
    "snoozed_device_id" UUID,
    "resolution" "alert_resolution",
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ,
    "resolved_device_id" UUID,
    "resolution_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_threshold_override" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "scope" "threshold_scope" NOT NULL,
    "scope_id" UUID NOT NULL,
    "type" "alert_type" NOT NULL,
    "params" JSONB NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_threshold_override_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alert_tenant_id_created_at_id_idx" ON "alert"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "alert_tenant_id_dedupe_key_created_at_idx" ON "alert"("tenant_id", "dedupe_key", "created_at");

-- CreateIndex
CREATE INDEX "alert_tenant_id_batch_id_idx" ON "alert"("tenant_id", "batch_id");

-- CreateIndex
CREATE INDEX "alert_tenant_id_farm_id_idx" ON "alert"("tenant_id", "farm_id");

-- CreateIndex
CREATE INDEX "alert_tenant_id_sync_seq_idx" ON "alert"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "alert_threshold_override_tenant_id_scope_id_type_key" ON "alert_threshold_override"("tenant_id", "scope_id", "type");

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_acknowledged_by_fkey" FOREIGN KEY ("acknowledged_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_snoozed_by_fkey" FOREIGN KEY ("snoozed_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert" ADD CONSTRAINT "alert_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_threshold_override" ADD CONSTRAINT "alert_threshold_override_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_threshold_override" ADD CONSTRAINT "alert_threshold_override_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One alert at a time for a rule and what it watches; the engine replaces it when something new happens.
CREATE UNIQUE INDEX "alert_dedupe" ON "alert" (tenant_id, dedupe_key) WHERE status <> 'RESOLVED';

ALTER TABLE "alert_rule_default" ADD CONSTRAINT "alert_rule_default_lists_check" CHECK (
  jsonb_typeof(checklist) = 'array' AND jsonb_typeof(suggestions) = 'array');
ALTER TABLE "alert" ADD CONSTRAINT "alert_json_check" CHECK (
  jsonb_typeof(params) = 'object' AND jsonb_typeof(threshold) = 'object'
  AND jsonb_typeof(checklist) = 'array' AND jsonb_typeof(suggestions) = 'array');
ALTER TABLE "alert" ADD CONSTRAINT "alert_acknowledged_check" CHECK (
  (acknowledged_by IS NULL) = (acknowledged_at IS NULL)
  AND (acknowledged_device_id IS NULL OR acknowledged_by IS NOT NULL)
  AND (status <> 'ACKNOWLEDGED' OR acknowledged_by IS NOT NULL));
ALTER TABLE "alert" ADD CONSTRAINT "alert_snoozed_check" CHECK (
  (snoozed_by IS NULL) = (snoozed_until IS NULL) AND (snoozed_by IS NULL) = (snoozed_at IS NULL)
  AND (snoozed_device_id IS NULL OR snoozed_by IS NOT NULL)
  AND (status <> 'SNOOZED' OR snoozed_by IS NOT NULL));
-- Only a person has a name, a device and a note; the engine gives a reason.
ALTER TABLE "alert" ADD CONSTRAINT "alert_resolved_check" CHECK (
  (status = 'RESOLVED') = (resolution IS NOT NULL) AND (resolution IS NULL) = (resolved_at IS NULL)
  AND (resolution IS NOT DISTINCT FROM 'PERSON') = (resolved_by IS NOT NULL)
  AND (resolved_by IS NOT NULL OR num_nonnulls(resolved_device_id, resolution_note) = 0));
ALTER TABLE "alert_threshold_override" ADD CONSTRAINT "alert_threshold_override_params_check" CHECK (
  jsonb_typeof(params) = 'object' AND params <> '{}'::jsonb);
ALTER TABLE "alert_threshold_override" ADD CONSTRAINT "alert_threshold_override_tenant_check" CHECK (
  (scope = 'TENANT') = (scope_id = tenant_id));

-- Change feed (§1.3).
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "alert"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

-- Row-level security. Alerts are never deleted (no DELETE policy); an override is, to go back to the default.
ALTER TABLE "alert" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "alert" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "alert" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "alert" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "alert" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
ALTER TABLE "alert_threshold_override" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "alert_threshold_override" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "alert_threshold_override"
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
-- The scheduled checks make one job per tenant, so the system has to know which tenants there are.
CREATE POLICY system_jobs_select ON "tenant" FOR SELECT USING (app_role() = 'SYSTEM');
