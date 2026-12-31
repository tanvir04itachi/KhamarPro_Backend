-- B27: notifications by push, SMS and in the app; preferences; SMS usage; escalation of alerts.

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('PUSH', 'SMS', 'IN_APP');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "alert" ADD COLUMN     "escalated_at" TIMESTAMPTZ;

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "alert_id" UUID NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'QUEUED',
    "params" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "segments" INTEGER,
    "provider_id" TEXT,
    "error" VARCHAR(64),
    "sent_at" TIMESTAMPTZ,
    "delivered_at" TIMESTAMPTZ,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_pref" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "push" BOOLEAN NOT NULL DEFAULT true,
    "sms" BOOLEAN NOT NULL DEFAULT true,
    "types" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pref_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_usage" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "month" CHAR(7) NOT NULL,
    "segments_sent" INTEGER NOT NULL DEFAULT 0,
    "quota" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_tenant_id_user_id_channel_created_at_id_idx" ON "notification"("tenant_id", "user_id", "channel", "created_at", "id");

-- CreateIndex
CREATE INDEX "notification_created_at_idx" ON "notification"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_tenant_id_alert_id_reason_user_id_channel_key" ON "notification"("tenant_id", "alert_id", "reason", "user_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "notification_pref_tenant_id_user_id_key" ON "notification_pref"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sms_usage_tenant_id_month_key" ON "sms_usage"("tenant_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "device_push_token_key" ON "device"("push_token");

-- CreateIndex
CREATE UNIQUE INDEX "alert_tenant_id_id_key" ON "alert"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_tenant_id_alert_id_fkey" FOREIGN KEY ("tenant_id", "alert_id") REFERENCES "alert"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_pref" ADD CONSTRAINT "notification_pref_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_pref" ADD CONSTRAINT "notification_pref_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_usage" ADD CONSTRAINT "sms_usage_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "notification" ADD CONSTRAINT "notification_reason_check" CHECK (reason IN ('RAISED', 'ESCALATED'));
ALTER TABLE "notification" ADD CONSTRAINT "notification_params_check" CHECK (jsonb_typeof(params) = 'object');
ALTER TABLE "notification" ADD CONSTRAINT "notification_status_check" CHECK (
  (status IN ('SENT', 'DELIVERED')) = (sent_at IS NOT NULL)
  AND (status = 'DELIVERED') = (delivered_at IS NOT NULL));
ALTER TABLE "notification" ADD CONSTRAINT "notification_channel_check" CHECK (
  (read_at IS NULL OR channel = 'IN_APP')
  AND (segments IS NULL OR (channel = 'SMS' AND segments > 0))
  AND attempts >= 0);
ALTER TABLE "notification_pref" ADD CONSTRAINT "notification_pref_types_check" CHECK (jsonb_typeof(types) = 'object');
ALTER TABLE "sms_usage" ADD CONSTRAINT "sms_usage_values_check" CHECK (
  month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND segments_sent >= 0 AND (quota IS NULL OR quota >= 0));

-- Row-level security. Of one person's rows the services take care, as everywhere else in a tenant.
ALTER TABLE "notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "notification" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "notification" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "notification" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
-- `cleanup` deletes the old ones; the alerts stay.
CREATE POLICY system_cleanup_select ON "notification" FOR SELECT USING (app_role() = 'SYSTEM');
CREATE POLICY system_cleanup_delete ON "notification" FOR DELETE USING (app_role() = 'SYSTEM');

ALTER TABLE "notification_pref" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_pref" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notification_pref"
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE "sms_usage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sms_usage" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "sms_usage" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "sms_usage" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "sms_usage" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
