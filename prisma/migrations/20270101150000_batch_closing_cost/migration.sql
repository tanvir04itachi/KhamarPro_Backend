-- B30: what a batch had cost when it was closed (DatabaseSchema §6; owner's decision of 30 Dec 2026).
-- CreateTable
CREATE TABLE "batch_closing_cost" (
    "batch_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "feed_cost" DECIMAL(15,2) NOT NULL,
    "health_cost" DECIMAL(15,2) NOT NULL,
    "expense_cost" DECIMAL(15,2) NOT NULL,
    "overhead_cost" DECIMAL(15,2),
    "closed_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "batch_closing_cost_pkey" PRIMARY KEY ("batch_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "batch_closing_cost_tenant_id_batch_id_key" ON "batch_closing_cost"("tenant_id", "batch_id");

-- AddForeignKey
ALTER TABLE "batch_closing_cost" ADD CONSTRAINT "batch_closing_cost_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batch_closing_cost" ADD CONSTRAINT "batch_closing_cost_tenant_id_batch_id_fkey" FOREIGN KEY ("tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Written once: only the share of the common costs is added later, and never changed.
CREATE FUNCTION trg_batch_closing_cost_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.overhead_cost IS NOT NULL
     OR to_jsonb(NEW) - 'overhead_cost' IS DISTINCT FROM to_jsonb(OLD) - 'overhead_cost' THEN
    RAISE EXCEPTION 'APPEND_ONLY: batch_closing_cost is written once' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER written_once BEFORE UPDATE ON "batch_closing_cost"
  FOR EACH ROW EXECUTE FUNCTION trg_batch_closing_cost_once();
CREATE TRIGGER deny_delete BEFORE DELETE ON "batch_closing_cost"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security per command; no DELETE policy.
ALTER TABLE "batch_closing_cost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "batch_closing_cost" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "batch_closing_cost" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "batch_closing_cost" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "batch_closing_cost" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
