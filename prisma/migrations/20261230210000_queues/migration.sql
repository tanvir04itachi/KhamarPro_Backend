-- B22: background jobs (BackgroundJobsAndIntegrations §1–2; DatabaseSchema §19) and the access of `cleanup`.

-- CreateTable
CREATE TABLE "job_outbox" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "queue" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "run_at" TIMESTAMPTZ NOT NULL,
    "sent_at" TIMESTAMPTZ,
    "failed_at" TIMESTAMPTZ,
    "error" TEXT,
    "cron_job" TEXT,
    "cron_slot" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "job_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cron_run" (
    "job" TEXT NOT NULL,
    "slot" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "cron_run_pkey" PRIMARY KEY ("job","slot")
);

-- CreateIndex
CREATE INDEX "job_outbox_tenant_id_idx" ON "job_outbox"("tenant_id");

-- AddForeignKey
ALTER TABLE "job_outbox" ADD CONSTRAINT "job_outbox_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One waiting job per name: a second request before the first was sent is the same work (debounce).
CREATE UNIQUE INDEX "job_outbox_unsent_key" ON "job_outbox"("queue", "job_id") WHERE sent_at IS NULL;
-- What the relay looks for every second, and what it checks again after a restart.
CREATE INDEX "job_outbox_due_idx" ON "job_outbox"("run_at", "id") WHERE sent_at IS NULL;
CREATE INDEX "job_outbox_running_idx" ON "job_outbox"("id") WHERE sent_at IS NOT NULL AND failed_at IS NULL;

ALTER TABLE "job_outbox" ADD CONSTRAINT "job_outbox_state_check" CHECK (
  jsonb_typeof(payload) = 'object'
  AND (failed_at IS NULL OR sent_at IS NOT NULL)
  AND (cron_job IS NULL) = (cron_slot IS NULL));
ALTER TABLE "cron_run" ADD CONSTRAINT "cron_run_status_check" CHECK (
  status IN ('ENQUEUED', 'DONE', 'FAILED', 'SKIPPED')
  AND (status = 'ENQUEUED') = (finished_at IS NULL));

-- Row-level security. app.role = 'SYSTEM' is the context of the relay, the scheduler and `cleanup`, which
-- work across tenants. Server code sets it; no token can. Jobs of one tenant run in that tenant instead.
ALTER TABLE "job_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "job_outbox" FORCE ROW LEVEL SECURITY;
ALTER TABLE "cron_run" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cron_run" FORCE ROW LEVEL SECURITY;
CREATE POLICY system_jobs ON "job_outbox" USING (app_role() = 'SYSTEM') WITH CHECK (app_role() = 'SYSTEM');
CREATE POLICY system_jobs ON "cron_run" USING (app_role() = 'SYSTEM') WITH CHECK (app_role() = 'SYSTEM');
CREATE POLICY tenant_isolation_select ON "job_outbox" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "job_outbox" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "job_outbox" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- `cleanup` may delete old ops and uploads that never finished; never a stored file.
CREATE POLICY system_cleanup_select ON "sync_op_log" FOR SELECT USING (app_role() = 'SYSTEM');
CREATE POLICY system_cleanup_delete ON "sync_op_log" FOR DELETE USING (app_role() = 'SYSTEM');
CREATE POLICY system_cleanup_select ON "media_upload" FOR SELECT USING (app_role() = 'SYSTEM');
CREATE POLICY system_cleanup_delete ON "media_upload" FOR DELETE USING (app_role() = 'SYSTEM');
CREATE POLICY system_cleanup_select ON "media" FOR SELECT
  USING (app_role() = 'SYSTEM' AND status = 'UPLOADING');
CREATE POLICY system_cleanup_delete ON "media" FOR DELETE
  USING (app_role() = 'SYSTEM' AND status = 'UPLOADING');
-- They are found by age across all numbers and addresses.
CREATE INDEX "otp_request_created_at_idx" ON "otp_request"("created_at");
CREATE INDEX "login_attempt_created_at_idx" ON "login_attempt"("created_at");
