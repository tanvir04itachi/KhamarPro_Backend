-- B08: identity and tenancy tables (DatabaseSchema §2) with row-level security (§1.4).
-- Not syncable (SyncProtocol §3), so no version / sync_seq columns.
-- FKs added later: farm_access.farm_id / unit_id → farm / unit (B12), tenant.plan_id → plan (billing).

-- CreateEnum
CREATE TYPE "tenant_type" AS ENUM ('FARM', 'DEALER', 'PROGRAMME', 'CONTRACT_COMPANY', 'PLATFORM');

-- CreateEnum
CREATE TYPE "role" AS ENUM ('OWNER', 'MANAGER', 'WORKER', 'VET', 'ACCOUNTANT', 'CONTRACT_OFFICER', 'SUPPLIER', 'CO_OWNER', 'DEALER_ADMIN', 'DEALER_STAFF', 'FIELD_AGENT', 'PROGRAMME_MANAGER', 'SUPPORT_AGENT', 'SUPER_ADMIN', 'EXPERT_REVIEWER');

-- CreateTable
CREATE TABLE "tenant" (
    "id" UUID NOT NULL,
    "type" "tenant_type" NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "plan_id" UUID,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "data_ownership_version" TEXT,
    "partner_code_id" UUID,
    "district" TEXT,
    "upazila" TEXT,
    "deletion_requested_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "mobile" VARCHAR(16) NOT NULL,
    "name" TEXT,
    "password_hash" TEXT,
    "language" TEXT NOT NULL DEFAULT 'bn',
    "prefs" JSONB NOT NULL DEFAULT '{}',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "role" NOT NULL,
    "can_view_finance" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "invited_by" UUID,
    "joined_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farm_access" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "unit_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "farm_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitation" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "mobile" VARCHAR(16) NOT NULL,
    "role" "role" NOT NULL,
    "farm_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "unit_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "can_view_finance" BOOLEAN NOT NULL DEFAULT false,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "accepted_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_mobile_key" ON "app_user"("mobile");

-- CreateIndex
CREATE INDEX "membership_user_id_idx" ON "membership"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_tenant_id_user_id_key" ON "membership"("tenant_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_tenant_id_id_key" ON "membership"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "farm_access_tenant_id_membership_id_idx" ON "farm_access"("tenant_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitation_token_hash_key" ON "invitation"("token_hash");

-- CreateIndex
CREATE INDEX "invitation_tenant_id_mobile_idx" ON "invitation"("tenant_id", "mobile");

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_access" ADD CONSTRAINT "farm_access_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_access" ADD CONSTRAINT "farm_access_tenant_id_membership_id_fkey" FOREIGN KEY ("tenant_id", "membership_id") REFERENCES "membership"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Value checks (Prisma does not model CHECK constraints).
ALTER TABLE "tenant" ADD CONSTRAINT "tenant_status_check"
  CHECK (status IN ('ACTIVE', 'SUSPENDED', 'DELETION_PENDING', 'DELETED'));
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_mobile_check" CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_language_check" CHECK (language IN ('bn', 'en'));
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_failed_login_count_check" CHECK (failed_login_count >= 0);
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_status_check" CHECK (status IN ('ACTIVE', 'DEACTIVATED'));
ALTER TABLE "membership" ADD CONSTRAINT "membership_status_check" CHECK (status IN ('ACTIVE', 'DEACTIVATED'));
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_mobile_check" CHECK (mobile ~ '^\+[1-9][0-9]{7,14}$');
-- Platform roles are never granted through a tenant invitation (SecurityAndAccessControl §2.6).
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_role_check"
  CHECK (role NOT IN ('SUPER_ADMIN', 'EXPERT_REVIEWER'));

-- Row-level security. khamar_app has the table grants through the default privileges of B05.
-- app.role = 'AUTH' is the auth service's context (OTP login and signup look a user up by mobile
-- before any user id is known). It is set only by server code, never from a request: it is not a
-- member role, so no JWT or membership can carry it.
ALTER TABLE "tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "app_user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "app_user" FORCE ROW LEVEL SECURITY;
ALTER TABLE "membership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership" FORCE ROW LEVEL SECURITY;
ALTER TABLE "farm_access" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "farm_access" FORCE ROW LEVEL SECURITY;
ALTER TABLE "invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitation" FORCE ROW LEVEL SECURITY;

-- tenant: the current tenant's own row. Signup creates the tenant with app.tenant_id already set to
-- the new id. No DELETE policy: tenants are removed by status (FR-TEN-06), never by the app role.
CREATE POLICY tenant_self_select ON "tenant" FOR SELECT USING (id = app_tenant());
CREATE POLICY tenant_self_insert ON "tenant" FOR INSERT WITH CHECK (id = app_tenant());
CREATE POLICY tenant_self_update ON "tenant" FOR UPDATE
  USING (id = app_tenant()) WITH CHECK (id = app_tenant());
-- …and every tenant the signed-in user is an active member of (/me/tenants, tenant switch).
CREATE POLICY tenant_member_select ON "tenant" FOR SELECT USING (EXISTS (
  SELECT 1 FROM "membership" m
  WHERE m.tenant_id = "tenant".id AND m.user_id = app_user() AND m.status = 'ACTIVE'));

-- membership: tenant-isolated; a user also sees their own memberships in every tenant.
CREATE POLICY tenant_isolation ON "membership"
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY own_membership_select ON "membership" FOR SELECT USING (user_id = app_user());

-- app_user: own row; members of the current tenant; the auth service. No DELETE policy.
CREATE POLICY self_select ON "app_user" FOR SELECT USING (id = app_user());
CREATE POLICY self_update ON "app_user" FOR UPDATE USING (id = app_user()) WITH CHECK (id = app_user());
CREATE POLICY tenant_member_select ON "app_user" FOR SELECT USING (EXISTS (
  SELECT 1 FROM "membership" m WHERE m.user_id = "app_user".id AND m.tenant_id = app_tenant()));
CREATE POLICY auth_service_select ON "app_user" FOR SELECT USING (app_role() = 'AUTH');
CREATE POLICY auth_service_insert ON "app_user" FOR INSERT WITH CHECK (app_role() = 'AUTH');
CREATE POLICY auth_service_update ON "app_user" FOR UPDATE
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');

-- farm_access, invitation: plain tenant isolation.
CREATE POLICY tenant_isolation ON "farm_access"
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation ON "invitation"
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
