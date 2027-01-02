-- B33: dealer workspace (DatabaseSchema §14; FR-DLR-01..04, -06, BR-11, AC-16, AC-17).

-- CreateEnum
CREATE TYPE "dealer_link_status" AS ENUM ('PENDING', 'ACTIVE', 'DECLINED', 'REVOKED');

-- CreateEnum
CREATE TYPE "dealer_ledger_type" AS ENUM ('CREDIT_SUPPLY', 'PAYMENT', 'BUYBACK', 'DISCOUNT', 'ADJUSTMENT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "dispute_status" AS ENUM ('NONE', 'OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "dispute_resolution" AS ENUM ('CORRECTED', 'KEPT');

-- CreateEnum
CREATE TYPE "repayment_term" AS ENUM ('AT_SALE', 'BY_DATE');

-- AlterTable
ALTER TABLE "batch" ADD COLUMN     "dealer_link_id" UUID;

-- AlterTable
ALTER TABLE "sale" ADD COLUMN     "dealer_entry_id" UUID,
ADD COLUMN     "dealer_link_id" UUID;

-- CreateTable
CREATE TABLE "dealer_profile" (
    "tenant_id" UUID NOT NULL,
    "geo_lat" DECIMAL(9,6),
    "geo_lng" DECIMAL(9,6),
    "products" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "brands" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "trade_licence_no" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealer_profile_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "dealer_link" (
    "id" UUID NOT NULL,
    "dealer_tenant_id" UUID NOT NULL,
    "farmer_tenant_id" UUID,
    "invited_mobile" VARCHAR(16) NOT NULL,
    "farmer_name" TEXT NOT NULL,
    "requested_scopes" TEXT[],
    "status" "dealer_link_status" NOT NULL DEFAULT 'PENDING',
    "linked_at" TIMESTAMPTZ,
    "invited_by" UUID NOT NULL,
    "sms_sent_at" TIMESTAMPTZ NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealer_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_ledger_entry" (
    "id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "dealer_tenant_id" UUID NOT NULL,
    "farmer_tenant_id" UUID NOT NULL,
    "type" "dealer_ledger_type" NOT NULL,
    "entry_date" DATE NOT NULL,
    "batch_id" UUID,
    "amount" DECIMAL(15,2) NOT NULL,
    "balance_effect" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "repayment" "repayment_term",
    "due_date" DATE,
    "buyback" JSONB,
    "reversal_of" UUID,
    "replaces_id" UUID,
    "dispute_status" "dispute_status" NOT NULL DEFAULT 'NONE',
    "created_by" UUID NOT NULL,
    "created_by_tenant_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sync_seq" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealer_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_ledger_line" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_name" TEXT NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unit" "qty_unit" NOT NULL,
    "credit_price" DECIMAL(15,2) NOT NULL,
    "cash_price" DECIMAL(15,2),
    "line_total" DECIMAL(15,2) NOT NULL,

    CONSTRAINT "dealer_ledger_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_dispute" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "raised_by_tenant_id" UUID NOT NULL,
    "raised_by" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "raised_at" TIMESTAMPTZ NOT NULL,
    "resolution" "dispute_resolution",
    "resolution_note" TEXT,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ,

    CONSTRAINT "ledger_dispute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dealer_link_dealer_tenant_id_sync_seq_idx" ON "dealer_link"("dealer_tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "dealer_link_farmer_tenant_id_sync_seq_idx" ON "dealer_link"("farmer_tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "dealer_link_dealer_tenant_id_created_at_id_idx" ON "dealer_link"("dealer_tenant_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_link_dealer_tenant_id_farmer_tenant_id_key" ON "dealer_link"("dealer_tenant_id", "farmer_tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_link_dealer_tenant_id_invited_mobile_key" ON "dealer_link"("dealer_tenant_id", "invited_mobile");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_link_farmer_tenant_id_id_key" ON "dealer_link"("farmer_tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_link_id_dealer_tenant_id_farmer_tenant_id_key" ON "dealer_link"("id", "dealer_tenant_id", "farmer_tenant_id");

-- CreateIndex
CREATE INDEX "dealer_ledger_entry_link_id_entry_date_created_at_id_idx" ON "dealer_ledger_entry"("link_id", "entry_date", "created_at", "id");

-- CreateIndex
CREATE INDEX "dealer_ledger_entry_dealer_tenant_id_sync_seq_idx" ON "dealer_ledger_entry"("dealer_tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "dealer_ledger_entry_farmer_tenant_id_sync_seq_idx" ON "dealer_ledger_entry"("farmer_tenant_id", "sync_seq");

-- CreateIndex
CREATE INDEX "dealer_ledger_entry_farmer_tenant_id_batch_id_idx" ON "dealer_ledger_entry"("farmer_tenant_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_ledger_entry_farmer_tenant_id_id_key" ON "dealer_ledger_entry"("farmer_tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_ledger_entry_link_id_id_key" ON "dealer_ledger_entry"("link_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_ledger_entry_link_id_reversal_of_key" ON "dealer_ledger_entry"("link_id", "reversal_of");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_ledger_entry_link_id_replaces_id_key" ON "dealer_ledger_entry"("link_id", "replaces_id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_ledger_line_entry_id_line_no_key" ON "dealer_ledger_line"("entry_id", "line_no");

-- CreateIndex
CREATE INDEX "ledger_dispute_entry_id_raised_at_idx" ON "ledger_dispute"("entry_id", "raised_at");

-- AddForeignKey
ALTER TABLE "batch" ADD CONSTRAINT "batch_tenant_id_dealer_link_id_fkey" FOREIGN KEY ("tenant_id", "dealer_link_id") REFERENCES "dealer_link"("farmer_tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_dealer_link_id_fkey" FOREIGN KEY ("tenant_id", "dealer_link_id") REFERENCES "dealer_link"("farmer_tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale" ADD CONSTRAINT "sale_tenant_id_dealer_entry_id_fkey" FOREIGN KEY ("tenant_id", "dealer_entry_id") REFERENCES "dealer_ledger_entry"("farmer_tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_profile" ADD CONSTRAINT "dealer_profile_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_dealer_tenant_id_fkey" FOREIGN KEY ("dealer_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_farmer_tenant_id_fkey" FOREIGN KEY ("farmer_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_link_id_dealer_tenant_id_farmer_tenant_fkey" FOREIGN KEY ("link_id", "dealer_tenant_id", "farmer_tenant_id") REFERENCES "dealer_link"("id", "dealer_tenant_id", "farmer_tenant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_dealer_tenant_id_fkey" FOREIGN KEY ("dealer_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_farmer_tenant_id_fkey" FOREIGN KEY ("farmer_tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_farmer_tenant_id_batch_id_fkey" FOREIGN KEY ("farmer_tenant_id", "batch_id") REFERENCES "batch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_link_id_reversal_of_fkey" FOREIGN KEY ("link_id", "reversal_of") REFERENCES "dealer_ledger_entry"("link_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_link_id_replaces_id_fkey" FOREIGN KEY ("link_id", "replaces_id") REFERENCES "dealer_ledger_entry"("link_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_ledger_line" ADD CONSTRAINT "dealer_ledger_line_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "dealer_ledger_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_dispute" ADD CONSTRAINT "ledger_dispute_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "dealer_ledger_entry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_dispute" ADD CONSTRAINT "ledger_dispute_raised_by_fkey" FOREIGN KEY ("raised_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_dispute" ADD CONSTRAINT "ledger_dispute_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks.
ALTER TABLE "dealer_profile" ADD CONSTRAINT "dealer_profile_products_check" CHECK (
  products IS NOT NULL AND products <@ ARRAY['FEED', 'DOC', 'MEDICINE', 'FINGERLING']);
ALTER TABLE "dealer_profile" ADD CONSTRAINT "dealer_profile_geo_check" CHECK (
  (geo_lat IS NULL) = (geo_lng IS NULL) AND geo_lat BETWEEN -90 AND 90 AND geo_lng BETWEEN -180 AND 180);
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_parties_check" CHECK (farmer_tenant_id <> dealer_tenant_id);
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_mobile_check"
  CHECK (invited_mobile ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "dealer_link" ADD CONSTRAINT "dealer_link_status_check" CHECK (
  (status IN ('PENDING', 'DECLINED') OR linked_at IS NOT NULL)
  AND (farmer_tenant_id IS NOT NULL OR (status = 'PENDING' AND linked_at IS NULL)));
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_amount_check" CHECK (
  CASE WHEN type IN ('ADJUSTMENT', 'REVERSAL') THEN amount <> 0 ELSE amount > 0 END);
-- What a farm writes down itself: what it took, paid and sold back. Discounts are the dealer's to give.
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_author_check" CHECK (
  created_by_tenant_id = dealer_tenant_id
  OR (created_by_tenant_id = farmer_tenant_id AND type IN ('CREDIT_SUPPLY', 'PAYMENT', 'BUYBACK', 'REVERSAL')));
ALTER TABLE "dealer_ledger_entry" ADD CONSTRAINT "dealer_ledger_entry_type_check" CHECK (
  (type = 'REVERSAL') = (reversal_of IS NOT NULL)
  AND (type = 'BUYBACK') = (buyback IS NOT NULL)
  AND (replaces_id IS NULL OR type = 'BUYBACK')
  AND (type NOT IN ('ADJUSTMENT', 'REVERSAL') OR note IS NOT NULL)
  AND (repayment IS NULL OR type = 'CREDIT_SUPPLY')
  AND (due_date IS NOT NULL) = (repayment IS NOT DISTINCT FROM 'BY_DATE'));
ALTER TABLE "dealer_ledger_line" ADD CONSTRAINT "dealer_ledger_line_amounts_check" CHECK (
  line_no > 0 AND qty > 0 AND credit_price >= 0 AND cash_price > 0 AND line_total = round(qty * credit_price, 2));
ALTER TABLE "ledger_dispute" ADD CONSTRAINT "ledger_dispute_resolved_check" CHECK (
  (resolved_at IS NULL) = (resolution IS NULL) AND (resolved_at IS NULL) = (resolved_by IS NULL)
  AND (resolved_at IS NULL) = (resolution_note IS NULL));
ALTER TABLE "sale" ADD CONSTRAINT "sale_dealer_check" CHECK (
  (channel = 'DEALER_BUYBACK') = (dealer_link_id IS NOT NULL)
  AND (channel = 'DEALER_BUYBACK') = (dealer_entry_id IS NOT NULL));
ALTER TABLE "batch" ADD CONSTRAINT "batch_dealer_check" CHECK (
  (funding_type = 'DEALER_CREDIT') = (dealer_link_id IS NOT NULL));

-- One open dispute about a line, and one sale behind a buy-back.
CREATE UNIQUE INDEX "ledger_dispute_open_key" ON "ledger_dispute" (entry_id) WHERE resolved_at IS NULL;
CREATE UNIQUE INDEX "sale_dealer_entry_key" ON "sale" (dealer_entry_id) WHERE cancelled_at IS NULL;

-- The change feed of rows that two tenants read. A writer holds the feed lock of both (see trg_sync_bump):
-- with the lock of one only, a device of the other could move its token past a row that commits later.
CREATE FUNCTION trg_two_party_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1801, hashtext(NEW.dealer_tenant_id::text));
  PERFORM pg_advisory_xact_lock_shared(1801, hashtext(NEW.farmer_tenant_id::text));
  NEW.sync_seq   := nextval('sync_seq_global');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER two_party_bump BEFORE INSERT OR UPDATE ON "dealer_link"
  FOR EACH ROW EXECUTE FUNCTION trg_two_party_bump();
CREATE TRIGGER two_party_bump BEFORE INSERT OR UPDATE ON "dealer_ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION trg_two_party_bump();

-- A link stays between the same two, and only the farm can agree to it.
CREATE FUNCTION trg_dealer_link_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.dealer_tenant_id, NEW.invited_mobile, NEW.created_at)
       IS DISTINCT FROM (OLD.id, OLD.dealer_tenant_id, OLD.invited_mobile, OLD.created_at)
     OR (OLD.farmer_tenant_id IS NOT NULL AND NEW.farmer_tenant_id IS DISTINCT FROM OLD.farmer_tenant_id)
     OR (OLD.linked_at IS NOT NULL AND NEW.linked_at IS DISTINCT FROM OLD.linked_at) THEN
    RAISE EXCEPTION 'APPEND_ONLY: this part of a dealer link cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.linked_at IS DISTINCT FROM OLD.linked_at OR (NEW.status = 'ACTIVE' AND OLD.status <> 'ACTIVE'))
     AND app_tenant() IS DISTINCT FROM NEW.farmer_tenant_id THEN
    RAISE EXCEPTION 'Only the farm can agree to a dealer link' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fixed_fields BEFORE UPDATE ON "dealer_link"
  FOR EACH ROW EXECUTE FUNCTION trg_dealer_link_fixed();

-- INV-07: a line of the account is never changed. Only the state of its dispute is, and its number in the feed.
CREATE FUNCTION trg_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := ARRAY['dispute_status', 'version', 'sync_seq', 'updated_at'];
BEGIN
  IF to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'APPEND_ONLY: % on % is not allowed', TG_OP, TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER immutable BEFORE UPDATE ON "dealer_ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION trg_ledger_immutable();

-- What a line adds to what the farmer owes (DomainModel §5.5). A reversal takes back exactly the line it
-- names; the farm can only take back its own.
CREATE FUNCTION trg_ledger_effect() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record;
BEGIN
  IF NEW.type = 'REVERSAL' THEN
    SELECT type, amount, balance_effect, created_by_tenant_id INTO o
      FROM "dealer_ledger_entry" WHERE link_id = NEW.link_id AND id = NEW.reversal_of;
    IF o IS NULL OR o.type = 'REVERSAL' OR o.amount <> NEW.amount
       OR (NEW.created_by_tenant_id = NEW.farmer_tenant_id AND o.created_by_tenant_id <> NEW.farmer_tenant_id) THEN
      RAISE EXCEPTION 'A reversal takes back one line of the same account' USING ERRCODE = 'check_violation';
    END IF;
    NEW.balance_effect := -o.balance_effect;
  ELSIF NEW.type IN ('CREDIT_SUPPLY', 'ADJUSTMENT') THEN
    NEW.balance_effect := NEW.amount;
  ELSE
    NEW.balance_effect := -NEW.amount;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_effect BEFORE INSERT ON "dealer_ledger_entry"
  FOR EACH ROW EXECUTE FUNCTION trg_ledger_effect();

-- The devices hear that a line was reversed: it goes through the feed again.
CREATE FUNCTION trg_ledger_reversed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "dealer_ledger_entry" SET version = version WHERE link_id = NEW.link_id AND id = NEW.reversal_of;
  RETURN NULL;
END $$;
CREATE TRIGGER reversed AFTER INSERT ON "dealer_ledger_entry"
  FOR EACH ROW WHEN (NEW.reversal_of IS NOT NULL) EXECUTE FUNCTION trg_ledger_reversed();

-- A dispute is settled once; the line shows its state.
CREATE FUNCTION trg_dispute_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := ARRAY['resolution', 'resolution_note', 'resolved_by', 'resolved_at'];
BEGIN
  IF OLD.resolved_at IS NOT NULL OR to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN
    RAISE EXCEPTION 'APPEND_ONLY: a dispute is resolved once' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resolved_once BEFORE UPDATE ON "ledger_dispute"
  FOR EACH ROW EXECUTE FUNCTION trg_dispute_fixed();
CREATE FUNCTION trg_dispute_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "dealer_ledger_entry"
     SET dispute_status = (CASE WHEN NEW.resolved_at IS NULL THEN 'OPEN' ELSE 'RESOLVED' END)::dispute_status
   WHERE id = NEW.entry_id;
  RETURN NULL;
END $$;
CREATE TRIGGER dispute_state AFTER INSERT OR UPDATE ON "ledger_dispute"
  FOR EACH ROW EXECUTE FUNCTION trg_dispute_state();

-- Nothing of an account is deleted (BR-11); goods supplied are not changed either.
CREATE TRIGGER deny_delete BEFORE DELETE ON "dealer_link" FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();
CREATE TRIGGER deny_delete BEFORE DELETE ON "dealer_ledger_entry" FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();
CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON "dealer_ledger_line"
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();
CREATE TRIGGER deny_delete BEFORE DELETE ON "ledger_dispute" FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();

-- Row-level security.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dealer_profile', 'dealer_link', 'dealer_ledger_entry', 'dealer_ledger_line',
                           'ledger_dispute'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
CREATE POLICY tenant_isolation_select ON "dealer_profile" FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_insert ON "dealer_profile" FOR INSERT WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation_update ON "dealer_profile" FOR UPDATE
  USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- The dealer asks, both read, and both may move the status (the trigger above says who may what).
CREATE POLICY two_party_select ON "dealer_link" FOR SELECT
  USING (app_tenant() IN (dealer_tenant_id, farmer_tenant_id));
CREATE POLICY dealer_insert ON "dealer_link" FOR INSERT
  WITH CHECK (dealer_tenant_id = app_tenant() AND status = 'PENDING' AND linked_at IS NULL);
CREATE POLICY two_party_update ON "dealer_link" FOR UPDATE
  USING (app_tenant() IN (dealer_tenant_id, farmer_tenant_id))
  WITH CHECK (app_tenant() IN (dealer_tenant_id, farmer_tenant_id));
-- The job after a sign-up looks for invitations of the new number.
CREATE POLICY system_jobs_select ON "dealer_link" FOR SELECT
  USING (app_role() = 'SYSTEM' AND farmer_tenant_id IS NULL);

-- No consent is needed to read the account: it stays with both after the farm stops sharing (AC-17).
CREATE POLICY two_party_select ON "dealer_ledger_entry" FOR SELECT
  USING (app_tenant() IN (dealer_tenant_id, farmer_tenant_id));
CREATE POLICY two_party_insert ON "dealer_ledger_entry" FOR INSERT WITH CHECK (
  app_tenant() IN (dealer_tenant_id, farmer_tenant_id) AND created_by_tenant_id = app_tenant()
  AND EXISTS (SELECT 1 FROM "dealer_link" l WHERE l.id = link_id AND l.linked_at IS NOT NULL));
CREATE POLICY two_party_update ON "dealer_ledger_entry" FOR UPDATE
  USING (app_tenant() IN (dealer_tenant_id, farmer_tenant_id))
  WITH CHECK (app_tenant() IN (dealer_tenant_id, farmer_tenant_id));

-- Lines and disputes are seen by who sees the entry.
CREATE POLICY two_party_select ON "dealer_ledger_line" FOR SELECT
  USING (EXISTS (SELECT 1 FROM "dealer_ledger_entry" e WHERE e.id = entry_id));
CREATE POLICY two_party_insert ON "dealer_ledger_line" FOR INSERT WITH CHECK (EXISTS (
  SELECT 1 FROM "dealer_ledger_entry" e
   WHERE e.id = entry_id AND e.created_by_tenant_id = app_tenant() AND e.type = 'CREDIT_SUPPLY'));
CREATE POLICY two_party_select ON "ledger_dispute" FOR SELECT
  USING (EXISTS (SELECT 1 FROM "dealer_ledger_entry" e WHERE e.id = entry_id));
CREATE POLICY farmer_insert ON "ledger_dispute" FOR INSERT WITH CHECK (
  raised_by_tenant_id = app_tenant() AND resolved_at IS NULL
  AND EXISTS (SELECT 1 FROM "dealer_ledger_entry" e WHERE e.id = entry_id AND e.farmer_tenant_id = app_tenant()));
CREATE POLICY dealer_update ON "ledger_dispute" FOR UPDATE USING (
  EXISTS (SELECT 1 FROM "dealer_ledger_entry" e WHERE e.id = entry_id AND e.dealer_tenant_id = app_tenant()));
