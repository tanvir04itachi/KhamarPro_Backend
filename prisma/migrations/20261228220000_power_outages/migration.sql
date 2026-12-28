-- B16: power outages of a farm with generator time and fuel (DatabaseSchema §7; FR-DLY-13).
-- CreateTable
CREATE TABLE "power_outage" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "start_at" TIMESTAMPTZ NOT NULL,
    "end_at" TIMESTAMPTZ,
    "generator_minutes" INTEGER NOT NULL DEFAULT 0,
    "fuel_litres" DECIMAL(8,2),
    "fuel_cost" DECIMAL(15,2),
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "power_outage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "power_outage_tenant_id_farm_id_start_at_id_idx" ON "power_outage"("tenant_id", "farm_id", "start_at", "id");

-- CreateIndex
CREATE INDEX "power_outage_tenant_id_sync_seq_idx" ON "power_outage"("tenant_id", "sync_seq");

-- AddForeignKey
ALTER TABLE "power_outage" ADD CONSTRAINT "power_outage_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "power_outage" ADD CONSTRAINT "power_outage_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "power_outage" ADD CONSTRAINT "power_outage_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "power_outage" ADD CONSTRAINT "power_outage_times_check" CHECK (end_at > start_at);
ALTER TABLE "power_outage" ADD CONSTRAINT "power_outage_amounts_check"
  CHECK (generator_minutes >= 0 AND fuel_litres >= 0 AND fuel_cost >= 0);

-- Change feed (§1.3).
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "power_outage"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

-- Row-level security: tenant-isolated per command, no DELETE policy.
ALTER TABLE "power_outage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "power_outage" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "power_outage" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "power_outage" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "power_outage" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
