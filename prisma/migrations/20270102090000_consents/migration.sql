-- B32: consents (DatabaseSchema §1.4, §3; BR-10, NFR-SEC-10, AC-17).

-- CreateEnum
CREATE TYPE "consent_request_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED');

-- CreateTable
CREATE TABLE "consent" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "grantee_tenant_id" UUID NOT NULL,
    "grantee_type" TEXT NOT NULL,
    "scopes" TEXT[],
    "all_farms" BOOLEAN NOT NULL,
    "farm_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "consent_method" TEXT NOT NULL,
    "consent_media_id" UUID,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ NOT NULL,
    "expires_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "revoked_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_request" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requester_tenant_id" UUID NOT NULL,
    "requested_scopes" TEXT[],
    "message" TEXT,
    "status" "consent_request_status" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL,
    "decided_at" TIMESTAMPTZ,
    "decided_by" UUID,
    "consent_id" UUID,

    CONSTRAINT "consent_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "consent_grantee_tenant_id_tenant_id_granted_at_idx" ON "consent"("grantee_tenant_id", "tenant_id", "granted_at");

-- CreateIndex
CREATE INDEX "consent_tenant_id_grantee_tenant_id_idx" ON "consent"("tenant_id", "grantee_tenant_id");

-- CreateIndex
CREATE INDEX "consent_tenant_id_sync_seq_idx" ON "consent"("tenant_id", "sync_seq");

-- CreateIndex
CREATE UNIQUE INDEX "consent_tenant_id_id_key" ON "consent"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "consent_request_tenant_id_status_created_at_idx" ON "consent_request"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "consent_request_requester_tenant_id_tenant_id_created_at_idx" ON "consent_request"("requester_tenant_id", "tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_grantee_tenant_id_fkey" FOREIGN KEY ("grantee_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_requester_tenant_id_fkey" FOREIGN KEY ("requester_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- AddForeignKey
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_tenant_id_consent_id_fkey" FOREIGN KEY ("tenant_id", "consent_id") REFERENCES "consent"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Value checks.
ALTER TABLE "consent" ADD CONSTRAINT "consent_parties_check" CHECK (grantee_tenant_id <> tenant_id);
ALTER TABLE "consent" ADD CONSTRAINT "consent_type_check"
  CHECK (grantee_type IN ('DEALER', 'PROGRAMME', 'CONTRACT_COMPANY', 'VET', 'SUPPORT'));
ALTER TABLE "consent" ADD CONSTRAINT "consent_method_check"
  CHECK (consent_method IN ('ON_SCREEN', 'PAPER_PHOTO', 'SMS'));
ALTER TABLE "consent" ADD CONSTRAINT "consent_scopes_check" CHECK (
  scopes IS NOT NULL AND cardinality(scopes) > 0 AND
  scopes <@ ARRAY['BATCH_STATUS', 'MORTALITY', 'ALERTS', 'DAILY_RECORDS', 'HEALTH', 'PROFIT', 'LEDGER_SELF',
                  'RECORD_ON_BEHALF', 'SUPPORT_SCREENS']);
ALTER TABLE "consent" ADD CONSTRAINT "consent_farms_check"
  CHECK (farm_ids IS NOT NULL AND all_farms = (cardinality(farm_ids) = 0));
ALTER TABLE "consent" ADD CONSTRAINT "consent_revoked_check" CHECK ((revoked_at IS NULL) = (revoked_by IS NULL));
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_parties_check"
  CHECK (requester_tenant_id <> tenant_id);
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_scopes_check" CHECK (
  requested_scopes IS NOT NULL AND cardinality(requested_scopes) > 0 AND
  requested_scopes <@ ARRAY['BATCH_STATUS', 'MORTALITY', 'ALERTS', 'DAILY_RECORDS', 'HEALTH', 'PROFIT',
                            'LEDGER_SELF', 'RECORD_ON_BEHALF', 'SUPPORT_SCREENS']);
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_decision_check" CHECK (
  (status = 'PENDING') = (decided_at IS NULL) AND (status = 'ACCEPTED') = (consent_id IS NOT NULL));

-- One consent between two tenants at a time, and one question.
CREATE UNIQUE INDEX "consent_open_key" ON "consent" (tenant_id, grantee_tenant_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX "consent_request_pending_key" ON "consent_request" (tenant_id, requester_tenant_id)
  WHERE status = 'PENDING';

CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON "consent"
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();

-- Who shares with whom never changes, and a consent that has ended stays ended: sharing again is a new one.
CREATE FUNCTION trg_consent_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL
     OR (NEW.tenant_id, NEW.grantee_tenant_id, NEW.grantee_type, NEW.granted_by, NEW.granted_at, NEW.consent_method)
        IS DISTINCT FROM
        (OLD.tenant_id, OLD.grantee_tenant_id, OLD.grantee_type, OLD.granted_by, OLD.granted_at, OLD.consent_method) THEN
    RAISE EXCEPTION 'APPEND_ONLY: this part of a consent cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fixed_fields BEFORE UPDATE ON "consent"
  FOR EACH ROW EXECUTE FUNCTION trg_consent_fixed();

CREATE FUNCTION trg_consent_request_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'PENDING'
     OR to_jsonb(NEW) - '{status,decided_at,decided_by,consent_id}'::text[]
        IS DISTINCT FROM to_jsonb(OLD) - '{status,decided_at,decided_by,consent_id}'::text[] THEN
    RAISE EXCEPTION 'APPEND_ONLY: a consent request is decided once' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER decided_once BEFORE UPDATE ON "consent_request"
  FOR EACH ROW EXECUTE FUNCTION trg_consent_request_fixed();

-- Row-level security. Both sides read; only the farm writes its consents. A partner writes the question and
-- the farm the answer. No DELETE policy: consent records are kept (SRS §6.7).
ALTER TABLE "consent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "consent" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY grantee_select ON "consent" FOR SELECT USING (grantee_tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "consent" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "consent" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
ALTER TABLE "consent_request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent_request" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "consent_request" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY requester_select ON "consent_request" FOR SELECT USING (requester_tenant_id = app_tenant());
CREATE POLICY requester_insert ON "consent_request" FOR INSERT
  WITH CHECK (requester_tenant_id = app_tenant() AND status = 'PENDING');
CREATE POLICY tenant_isolation_update ON "consent_request" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- tenant: the farm reads who asks and who has a consent; a partner reads the farms that gave one. A partner
-- with an open question learns nothing about the farm.
CREATE POLICY tenant_consent_select ON "tenant" FOR SELECT USING (
  EXISTS (SELECT 1 FROM "consent" c
           WHERE (c.grantee_tenant_id = app_tenant() AND c.tenant_id = "tenant".id)
              OR (c.tenant_id = app_tenant() AND c.grantee_tenant_id = "tenant".id))
  OR EXISTS (SELECT 1 FROM "consent_request" r
              WHERE r.tenant_id = app_tenant() AND r.requester_tenant_id = "tenant".id));

-- What a partner may read. Row-level security works on whole rows, and the rows of a batch hold its costs, so
-- partners get nothing from the tables. They read views with the shared columns only, each for one scope.
-- Money is in none of them: PROFIT is answered by the API alone. live_consent is the one place that says when
-- a consent counts; revoking it closes every view with the next statement.
CREATE VIEW "live_consent" WITH (security_barrier) AS
  SELECT c.tenant_id, c.scopes, c.all_farms, c.farm_ids
    FROM "consent" c JOIN "tenant" t ON t.id = c.tenant_id AND t.status IN ('ACTIVE', 'DELETION_PENDING')
   WHERE c.grantee_tenant_id = app_tenant()
     AND c.revoked_at IS NULL
     AND (c.expires_at IS NULL OR c.expires_at > now());

CREATE VIEW "consented_batch" WITH (security_barrier) AS
  SELECT b.id, b.tenant_id, b.farm_id, f.name AS farm_name, b.unit_id, u.name AS unit_name, b.code, b.name,
         b.species_id, b.breed_id, b.template_version_id, b.status, b.start_date, b.initial_qty, b.closed_at,
         k.as_of, k.age_days, k.stage, k.population
    FROM "batch" b
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'BATCH_STATUS' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids))
    JOIN "farm" f ON f.tenant_id = b.tenant_id AND f.id = b.farm_id
    JOIN "unit" u ON u.tenant_id = b.tenant_id AND u.id = b.unit_id
    LEFT JOIN "batch_kpi" k ON k.tenant_id = b.tenant_id AND k.batch_id = b.id
   WHERE b.deleted_at IS NULL;

CREATE VIEW "consented_mortality" WITH (security_barrier) AS
  SELECT b.tenant_id, b.farm_id, d.batch_id, d.record_date, d.mortality, d.culls
    FROM "daily_record" d
    JOIN "batch" b ON b.tenant_id = d.tenant_id AND b.id = d.batch_id AND b.deleted_at IS NULL
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'MORTALITY' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids));

CREATE VIEW "consented_batch_mortality" WITH (security_barrier) AS
  SELECT b.tenant_id, b.farm_id, k.batch_id, k.as_of, k.cum_mortality, k.cum_culls, k.mortality_pct, k.livability_pct
    FROM "batch_kpi" k
    JOIN "batch" b ON b.tenant_id = k.tenant_id AND b.id = k.batch_id AND b.deleted_at IS NULL
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'MORTALITY' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids));

CREATE VIEW "consented_alert" WITH (security_barrier) AS
  SELECT a.id, a.tenant_id, a.farm_id, a.batch_id, a.type, a.severity, a.status, a.params, a.first_seen_at
    FROM "alert" a
    JOIN "live_consent" c ON c.tenant_id = a.tenant_id AND 'ALERTS' = ANY (c.scopes)
                         AND (c.all_farms OR a.farm_id = ANY (c.farm_ids))
   WHERE a.status <> 'RESOLVED';

CREATE VIEW "consented_daily_record" WITH (security_barrier) AS
  SELECT b.tenant_id, b.farm_id, d.batch_id, d.record_date, d.mortality, d.culls, d.feed_kg, d.water_l, d.temp_c,
         d.humidity_pct, d.tasks_done, d.notes
    FROM "daily_record" d
    JOIN "batch" b ON b.tenant_id = d.tenant_id AND b.id = d.batch_id AND b.deleted_at IS NULL
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'DAILY_RECORDS' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids));

CREATE VIEW "consented_health_event" WITH (security_barrier) AS
  SELECT h.id, b.tenant_id, b.farm_id, h.batch_id, h.type, h.event_date, h.product_id, h.product_name, h.dose,
         h.dose_unit, h.route, h.duration_days, h.withdrawal_until, h.withdrawal_verified, h.symptom_ids, h.severity,
         h.notifiable_suspected
    FROM "health_event" h
    JOIN "batch" b ON b.tenant_id = h.tenant_id AND b.id = h.batch_id AND b.deleted_at IS NULL
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'HEALTH' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids))
   WHERE h.cancelled_at IS NULL;

CREATE VIEW "consented_schedule_task" WITH (security_barrier) AS
  SELECT s.id, b.tenant_id, b.farm_id, s.batch_id, s.day, s.kind, s.name_bn, s.name_en, s.due_date, s.due_until,
         s.status, s.done_at
    FROM "schedule_task" s
    JOIN "batch" b ON b.tenant_id = s.tenant_id AND b.id = s.batch_id AND b.deleted_at IS NULL
    JOIN "live_consent" c ON c.tenant_id = b.tenant_id AND 'HEALTH' = ANY (c.scopes)
                         AND (c.all_farms OR b.farm_id = ANY (c.farm_ids));

-- A view reads with the rights of its owner, whom FORCE ROW LEVEL SECURITY binds too. These policies are for
-- that role only, and only for farms with a live consent; khamar_app gets no policy and sees no row.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['farm', 'unit', 'batch', 'batch_kpi', 'daily_record', 'alert', 'health_event',
                           'schedule_task'] LOOP
    EXECUTE format('CREATE POLICY consent_views ON %I FOR SELECT TO CURRENT_USER
                    USING (tenant_id IN (SELECT c.tenant_id FROM "live_consent" c))', t);
  END LOOP;
  -- New tables and views are granted to khamar_app in full; of these it only reads.
  FOREACH t IN ARRAY ARRAY['consented_batch', 'consented_mortality', 'consented_batch_mortality', 'consented_alert',
                           'consented_daily_record', 'consented_health_event', 'consented_schedule_task'] LOOP
    EXECUTE format('REVOKE ALL ON %I FROM khamar_app', t);
    EXECUTE format('GRANT SELECT ON %I TO khamar_app', t);
  END LOOP;
  REVOKE ALL ON "live_consent" FROM khamar_app;
END $$;
