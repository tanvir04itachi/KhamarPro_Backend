-- B09: OTP requests, devices and refresh tokens (DatabaseSchema §2, SecurityAndAccessControl §2.1, §2.3).
-- Platform tables without tenant_id and not syncable. Codes and tokens are stored only as hashes.

-- CreateEnum
CREATE TYPE "otp_purpose" AS ENUM ('LOGIN', 'SIGNUP', 'RESET');

-- CreateEnum
CREATE TYPE "otp_channel" AS ENUM ('SMS', 'VOICE');

-- CreateTable
CREATE TABLE "otp_request" (
    "id" UUID NOT NULL,
    "mobile" VARCHAR(16) NOT NULL,
    "purpose" "otp_purpose" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "channel" "otp_channel" NOT NULL DEFAULT 'SMS',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,
    "ip" VARCHAR(45),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(100),
    "platform" VARCHAR(16),
    "app_version" VARCHAR(32),
    "push_token" TEXT,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_token" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "rotated_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "reuse_detected_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "otp_request_mobile_created_at_idx" ON "otp_request"("mobile", "created_at");

-- CreateIndex
CREATE INDEX "otp_request_ip_created_at_idx" ON "otp_request"("ip", "created_at");

-- CreateIndex
CREATE INDEX "device_user_id_idx" ON "device"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_token_token_hash_key" ON "refresh_token"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_token_family_id_idx" ON "refresh_token"("family_id");

-- CreateIndex
CREATE INDEX "refresh_token_device_id_idx" ON "refresh_token"("device_id");

-- CreateIndex
CREATE INDEX "refresh_token_user_id_idx" ON "refresh_token"("user_id");

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Value checks (Prisma does not model CHECK constraints).
ALTER TABLE "otp_request" ADD CONSTRAINT "otp_request_mobile_check" CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "otp_request" ADD CONSTRAINT "otp_request_attempts_check" CHECK (attempts BETWEEN 0 AND 5);
ALTER TABLE "otp_request" ADD CONSTRAINT "otp_request_expiry_check" CHECK (expires_at > created_at);
ALTER TABLE "device" ADD CONSTRAINT "device_platform_check" CHECK (platform IN ('ANDROID', 'WEB'));
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_expiry_check" CHECK (expires_at > created_at);

-- Row-level security. app.role = 'AUTH' is the auth service's context (see the B08 migration): it
-- issues OTPs and sessions before or without a user context. Server code sets it; no token can.
ALTER TABLE "otp_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "otp_request" FORCE ROW LEVEL SECURITY;
ALTER TABLE "device" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "device" FORCE ROW LEVEL SECURITY;
ALTER TABLE "refresh_token" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refresh_token" FORCE ROW LEVEL SECURITY;

-- otp_request: the auth service only. No user ever reads OTP rows.
CREATE POLICY auth_service ON "otp_request"
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');

-- device: the auth service; a signed-in user sees and updates their own devices (B11 /me/devices).
CREATE POLICY auth_service ON "device"
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');
CREATE POLICY own_device_select ON "device" FOR SELECT USING (user_id = app_user());
CREATE POLICY own_device_update ON "device" FOR UPDATE
  USING (user_id = app_user()) WITH CHECK (user_id = app_user());

-- refresh_token: the auth service; a user may list their own sessions. No delete policy: sessions end
-- by rotated_at / revoked_at, which keeps reuse detection possible.
CREATE POLICY auth_service_select ON "refresh_token" FOR SELECT USING (app_role() = 'AUTH');
CREATE POLICY auth_service_insert ON "refresh_token" FOR INSERT WITH CHECK (app_role() = 'AUTH');
CREATE POLICY auth_service_update ON "refresh_token" FOR UPDATE
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');
CREATE POLICY own_session_select ON "refresh_token" FOR SELECT USING (user_id = app_user());
