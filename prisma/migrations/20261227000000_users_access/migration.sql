-- B11: consultant access grants, owner-issued recovery codes and the recovery attempt log
-- (DatabaseSchema §2, SecurityAndAccessControl §2.2, §2.4, §4.1; FR-USR-04..06, FR-USR-08).
-- Also the RLS policies B11 needs on the B08 tables: invitation acceptance by token, a user's own
-- farm access in every tenant, and the tenant and user rows behind an access grant.

-- CreateTable
CREATE TABLE "access_grant" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "grantee_user_id" UUID NOT NULL,
    "role" "role" NOT NULL DEFAULT 'VET',
    "farm_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_grant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recovery_code" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "issued_by" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempt" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "ip" VARCHAR(45),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "access_grant_tenant_id_grantee_user_id_idx" ON "access_grant"("tenant_id", "grantee_user_id");

-- CreateIndex
CREATE INDEX "access_grant_grantee_user_id_idx" ON "access_grant"("grantee_user_id");

-- CreateIndex
CREATE INDEX "recovery_code_user_id_created_at_idx" ON "recovery_code"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "recovery_code_tenant_id_idx" ON "recovery_code"("tenant_id");

-- CreateIndex
CREATE INDEX "login_attempt_kind_ip_created_at_idx" ON "login_attempt"("kind", "ip", "created_at");

-- AddForeignKey
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_grantee_user_id_fkey" FOREIGN KEY ("grantee_user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Value checks (Prisma does not model CHECK constraints).
-- Consultant access is VET only for now (FR-USR-06); other consultant roles widen this list.
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_role_check" CHECK (role IN ('VET'));
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_expiry_check" CHECK (expires_at > created_at);
ALTER TABLE "access_grant" ADD CONSTRAINT "access_grant_farm_ids_check" CHECK (farm_ids IS NOT NULL);
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_expiry_check" CHECK (expires_at > created_at);
ALTER TABLE "recovery_code" ADD CONSTRAINT "recovery_code_not_self_check" CHECK (user_id <> issued_by);
ALTER TABLE "login_attempt" ADD CONSTRAINT "login_attempt_kind_check" CHECK (kind IN ('RECOVERY'));

-- Row-level security.
ALTER TABLE "access_grant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "access_grant" FORCE ROW LEVEL SECURITY;
ALTER TABLE "recovery_code" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recovery_code" FORCE ROW LEVEL SECURITY;
ALTER TABLE "login_attempt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "login_attempt" FORCE ROW LEVEL SECURITY;

-- access_grant: tenant-isolated per command; the grantee also reads their own grants in every tenant
-- (tenant switch and the per-request grant check run before any tenant is set). No DELETE policy: a
-- grant ends by revoked_at or expires_at, so the history stays.
CREATE POLICY tenant_isolation_select ON "access_grant" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "access_grant" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "access_grant" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY own_grant_select ON "access_grant" FOR SELECT USING (grantee_user_id = app_user());

-- recovery_code: tenant-isolated per command for the owner who issues it; the auth service redeems it
-- by mobile before any user or tenant is known. No DELETE policy: issued codes stay for the audit.
CREATE POLICY tenant_isolation_select ON "recovery_code" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "recovery_code" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "recovery_code" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY auth_service_select ON "recovery_code" FOR SELECT USING (app_role() = 'AUTH');
CREATE POLICY auth_service_update ON "recovery_code" FOR UPDATE
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');

-- login_attempt: the auth service only (per-IP limit on recovery-code redemption, APIEndpoint §35).
CREATE POLICY auth_service ON "login_attempt"
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');

-- invitation: the auth service finds and closes an invitation by its token hash when the invitee
-- accepts; the token itself is the proof (DatabaseSchema §2, B11).
CREATE POLICY auth_service_select ON "invitation" FOR SELECT USING (app_role() = 'AUTH');
CREATE POLICY auth_service_update ON "invitation" FOR UPDATE
  USING (app_role() = 'AUTH') WITH CHECK (app_role() = 'AUTH');

-- farm_access: a user reads the farm assignments of their own memberships (/me/tenants).
CREATE POLICY own_farm_access_select ON "farm_access" FOR SELECT USING (EXISTS (
  SELECT 1 FROM "membership" m
  WHERE m.id = "farm_access".membership_id AND m.user_id = app_user()));

-- tenant: a grantee reads the tenants that granted them access and have not revoked it.
CREATE POLICY tenant_grantee_select ON "tenant" FOR SELECT USING (EXISTS (
  SELECT 1 FROM "access_grant" g
  WHERE g.tenant_id = "tenant".id AND g.grantee_user_id = app_user() AND g.revoked_at IS NULL));

-- app_user: the current tenant sees the people it granted access to (GET /access-grants).
CREATE POLICY tenant_grantee_select ON "app_user" FOR SELECT USING (EXISTS (
  SELECT 1 FROM "access_grant" g
  WHERE g.grantee_user_id = "app_user".id AND g.tenant_id = app_tenant()));
