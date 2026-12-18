-- B05: platform base (DatabaseSchema §1.3, §1.4). No tables yet; feature migrations add them with
-- their RLS policies and triggers. Runs on local Docker (khamar_owner), Testcontainers and Supabase
-- (postgres): no superuser-only statements (DatabaseSchema §22 rule 7).

-- Extensions (all "trusted": a database owner may create them; on Supabase pgcrypto already exists).
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Global change feed for sync (SyncProtocol): every syncable row takes the next value on write.
CREATE SEQUENCE sync_seq_global;

CREATE FUNCTION trg_sync_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.sync_seq   := nextval('sync_seq_global');
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND NEW.version = OLD.version THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION trg_deny_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % on % is not allowed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'P0001';
END $$;

-- Session context set by TenantPrismaService with set_config(..., true) (transaction-local).
CREATE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app_user()   RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
-- Used by platform-table policies (SUPER_ADMIN / EXPERT_REVIEWER writes, DatabaseSchema §1.4).
CREATE FUNCTION app_role()   RETURNS text LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.role', true), '') $$;

-- Application role: api + worker connect as khamar_app, which cannot bypass RLS.
-- Its password is set by hand (Supabase SQL editor) or by the local init script, never here.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'khamar_app') THEN
    CREATE ROLE khamar_app LOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO khamar_app;
GRANT USAGE ON SEQUENCE sync_seq_global TO khamar_app;
GRANT EXECUTE ON FUNCTION trg_sync_bump(), trg_deny_mutation(), app_tenant(), app_user(), app_role() TO khamar_app;
-- Tables and sequences created by later migrations (as the owner role) are usable by khamar_app;
-- RLS policies still decide which rows it sees.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO khamar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO khamar_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO khamar_app;

-- Supabase: nothing is reachable through the auto-generated Data API. anon/authenticated exist
-- only on Supabase, so the block is skipped on local Docker and Testcontainers.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
  END IF;
END $$;
