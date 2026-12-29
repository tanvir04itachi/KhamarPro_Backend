-- B18: offline sync (SyncProtocol, DatabaseSchema §1.3, §19; FR-SYN-01..05, NFR-SEC-10).

-- AlterTable
ALTER TABLE "farm" ADD COLUMN     "field_versions" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "unit" ADD COLUMN     "field_versions" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "batch" ADD COLUMN     "field_versions" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "daily_record_entry" ADD COLUMN     "field_versions" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "power_outage" ADD COLUMN     "field_versions" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "sync_op_log" (
    "op_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sync_op_log_pkey" PRIMARY KEY ("op_id")
);

-- CreateTable
CREATE TABLE "conflict_log" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "prev_value" JSONB,
    "new_value" JSONB,
    "device_id" UUID NOT NULL,
    "resolved_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "conflict_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revocation_marker" (
    "id" UUID NOT NULL,
    "grantee_tenant_id" UUID NOT NULL,
    "grantor_tenant_id" UUID NOT NULL,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "revocation_marker_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sync_op_log_tenant_id_device_id_record_id_idx" ON "sync_op_log"("tenant_id", "device_id", "record_id");

-- CreateIndex
CREATE INDEX "sync_op_log_created_at_idx" ON "sync_op_log"("created_at");

-- CreateIndex
CREATE INDEX "conflict_log_tenant_id_entity_record_id_created_at_idx" ON "conflict_log"("tenant_id", "entity", "record_id", "created_at");

-- CreateIndex
CREATE INDEX "revocation_marker_grantee_tenant_id_sync_seq_idx" ON "revocation_marker"("grantee_tenant_id", "sync_seq");

-- AddForeignKey
ALTER TABLE "sync_op_log" ADD CONSTRAINT "sync_op_log_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflict_log" ADD CONSTRAINT "conflict_log_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflict_log" ADD CONSTRAINT "conflict_log_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revocation_marker" ADD CONSTRAINT "revocation_marker_grantee_tenant_id_fkey" FOREIGN KEY ("grantee_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revocation_marker" ADD CONSTRAINT "revocation_marker_grantor_tenant_id_fkey" FOREIGN KEY ("grantor_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "sync_op_log" ADD CONSTRAINT "sync_op_log_status_check"
  CHECK (status IN ('APPLIED', 'MERGED', 'CONFLICT_FLAGGED') AND jsonb_typeof(result) = 'object');
ALTER TABLE "revocation_marker" ADD CONSTRAINT "revocation_marker_parties_check"
  CHECK (grantee_tenant_id <> grantor_tenant_id);

-- Change feed without gaps. A sequence number is drawn before its transaction commits, so a reader could
-- see 12, move its token there and never get 11, which commits later. Every writer therefore holds this
-- lock (shared, so writers do not wait for each other) from before it draws a number until it ends. A
-- reader notes the last number, then waits until it can take the lock alone: all rows up to that number
-- are then visible. 1801 is the lock class of the feed.
CREATE OR REPLACE FUNCTION trg_sync_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1801, hashtext(NEW.tenant_id::text));
  NEW.sync_seq   := nextval('sync_seq_global');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND NEW.version = OLD.version THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION trg_revocation_seq() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1801, hashtext(NEW.grantee_tenant_id::text));
  NEW.sync_seq := nextval('sync_seq_global');
  RETURN NEW;
END $$;
CREATE TRIGGER sync_seq BEFORE INSERT ON "revocation_marker"
  FOR EACH ROW EXECUTE FUNCTION trg_revocation_seq();

-- The feed reads the last number drawn.
GRANT SELECT ON SEQUENCE sync_seq_global TO khamar_app;

-- Which version last changed each column, so an offline edit is compared field by field (SyncProtocol
-- §6.1), whoever wrote in between. Runs after sync_bump (triggers fire by name), which sets the version.
CREATE FUNCTION trg_track_fields() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed jsonb;
BEGIN
  SELECT jsonb_object_agg(n.key, NEW.version) INTO changed
    FROM jsonb_each(to_jsonb(NEW)) n
    JOIN jsonb_each(to_jsonb(OLD)) o USING (key)
   WHERE n.value IS DISTINCT FROM o.value
     AND n.key NOT IN ('version', 'sync_seq', 'updated_at', 'field_versions');
  NEW.field_versions := OLD.field_versions || coalesce(changed, '{}');
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['farm', 'unit', 'batch', 'daily_record_entry', 'power_outage'] LOOP
    EXECUTE format('CREATE TRIGGER track_fields BEFORE UPDATE ON %I
                    FOR EACH ROW EXECUTE FUNCTION trg_track_fields()', t);
  END LOOP;
  -- Row-level security: tenant-isolated per command. No DELETE policy (the cleanup of B22 gets its own),
  -- and no UPDATE of an op that was applied.
  FOREACH t IN ARRAY ARRAY['sync_op_log', 'conflict_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING (tenant_id = app_tenant())', t);
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
CREATE POLICY tenant_isolation_update ON "conflict_log" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- The tenant that lost the access reads its markers; the one that withdrew it writes them.
ALTER TABLE "revocation_marker" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "revocation_marker" FORCE ROW LEVEL SECURITY;
CREATE POLICY grantee_select ON "revocation_marker" FOR SELECT USING (grantee_tenant_id = app_tenant());
CREATE POLICY grantor_insert ON "revocation_marker" FOR INSERT WITH CHECK (grantor_tenant_id = app_tenant());
