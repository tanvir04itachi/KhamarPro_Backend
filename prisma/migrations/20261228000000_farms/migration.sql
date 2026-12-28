-- B12: farms, units and the unit status log (DatabaseSchema §4; FR-FRM-01..05, -11, -12), and the
-- FKs from farm_access that waited for these tables. No farm could exist before this migration, so a
-- farm_access row written earlier points at nothing and makes the FK fail loudly.

-- CreateEnum
CREATE TYPE "farm_type" AS ENUM ('POULTRY', 'FISH', 'MIXED');

-- CreateEnum
CREATE TYPE "unit_type" AS ENUM ('SHED', 'POND', 'GHER');

-- CreateEnum
CREATE TYPE "unit_status" AS ENUM ('EMPTY', 'PREPARING', 'ACTIVE', 'CLEANING', 'RESTING', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "area_unit" AS ENUM ('DECIMAL', 'BIGHA', 'SQFT', 'SQM', 'HECTARE');

-- CreateTable
CREATE TABLE "farm" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "farm_type" NOT NULL,
    "address" TEXT,
    "district" TEXT NOT NULL,
    "upazila" TEXT NOT NULL,
    "union_name" TEXT,
    "geo_lat" DECIMAL(9,6),
    "geo_lng" DECIMAL(9,6),
    "registrations" JSONB NOT NULL DEFAULT '[]',
    "power_backup" JSONB,
    "contact_mobile" VARCHAR(16),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "farm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "unit_type" NOT NULL,
    "capacity" INTEGER,
    "area_value" DECIMAL(12,3) NOT NULL,
    "area_unit" "area_unit" NOT NULL,
    "area_sqm" DECIMAL(14,3) NOT NULL,
    "depth_m" DECIMAL(6,2),
    "water_source" TEXT,
    "status" "unit_status" NOT NULL DEFAULT 'EMPTY',
    "allow_multiple_active_batches" BOOLEAN NOT NULL DEFAULT false,
    "last_cycle_end" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_status_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "from_status" "unit_status" NOT NULL,
    "to_status" "unit_status" NOT NULL,
    "note" TEXT,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "unit_status_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "farm_tenant_id_sync_seq_idx" ON "farm"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "farm_tenant_id_id_key" ON "farm"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "unit_tenant_id_sync_seq_idx" ON "unit"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "unit_tenant_id_id_key" ON "unit"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_tenant_id_farm_id_id_key" ON "unit"("tenant_id", "farm_id", "id");

-- CreateIndex
CREATE INDEX "unit_status_log_tenant_id_unit_id_changed_at_idx" ON "unit_status_log"("tenant_id", "unit_id", "changed_at");

-- CreateIndex
CREATE INDEX "farm_access_tenant_id_farm_id_idx" ON "farm_access"("tenant_id", "farm_id");

-- AddForeignKey
ALTER TABLE "farm_access" ADD CONSTRAINT "farm_access_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_access" ADD CONSTRAINT "farm_access_tenant_id_farm_id_unit_id_fkey" FOREIGN KEY ("tenant_id", "farm_id", "unit_id") REFERENCES "unit"("tenant_id", "farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm" ADD CONSTRAINT "farm_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm" ADD CONSTRAINT "farm_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_tenant_id_farm_id_fkey" FOREIGN KEY ("tenant_id", "farm_id") REFERENCES "farm"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_status_log" ADD CONSTRAINT "unit_status_log_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_status_log" ADD CONSTRAINT "unit_status_log_tenant_id_unit_id_fkey" FOREIGN KEY ("tenant_id", "unit_id") REFERENCES "unit"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_status_log" ADD CONSTRAINT "unit_status_log_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Value checks (Prisma does not model CHECK constraints).
ALTER TABLE "farm" ADD CONSTRAINT "farm_status_check" CHECK (status IN ('ACTIVE'));
ALTER TABLE "farm" ADD CONSTRAINT "farm_geo_check" CHECK (
  (geo_lat IS NULL AND geo_lng IS NULL)
  OR (geo_lat IS NOT NULL AND geo_lng IS NOT NULL
      AND geo_lat BETWEEN -90 AND 90 AND geo_lng BETWEEN -180 AND 180));
ALTER TABLE "farm" ADD CONSTRAINT "farm_registrations_check" CHECK (jsonb_typeof(registrations) = 'array');
ALTER TABLE "farm" ADD CONSTRAINT "farm_contact_mobile_check"
  CHECK (contact_mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "unit" ADD CONSTRAINT "unit_capacity_check"
  CHECK (capacity > 0 AND (type <> 'SHED' OR capacity IS NOT NULL));
ALTER TABLE "unit" ADD CONSTRAINT "unit_area_check" CHECK (area_value > 0 AND area_sqm > 0);
ALTER TABLE "unit" ADD CONSTRAINT "unit_depth_check" CHECK (depth_m > 0);
ALTER TABLE "unit_status_log" ADD CONSTRAINT "unit_status_log_change_check" CHECK (from_status <> to_status);

-- Change feed (§1.3): sync_seq, version and updated_at on every write.
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "farm"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "unit"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON "unit_status_log"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security.
ALTER TABLE "farm" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "farm" FORCE ROW LEVEL SECURITY;
ALTER TABLE "unit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit" FORCE ROW LEVEL SECURITY;
ALTER TABLE "unit_status_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit_status_log" FORCE ROW LEVEL SECURITY;

-- farm, unit: tenant-isolated per command. No DELETE policy: farms are soft-deleted (SRS §7.3), so
-- devices learn of it through the change feed.
CREATE POLICY tenant_isolation_select ON "farm" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "farm" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "farm" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_select ON "unit" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "unit" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "unit" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- unit_status_log: read and append only.
CREATE POLICY tenant_isolation_select ON "unit_status_log" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "unit_status_log" FOR INSERT WITH CHECK (tenant_id = app_tenant());
