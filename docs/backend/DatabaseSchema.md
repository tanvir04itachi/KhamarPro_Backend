# KhamarPro Backend — Database Schema

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.27 (3 Jan 2027) — §14 dealer tables as built in B33 (1.26 (2 Jan 2027) — §1.4 partners read `consented_*` views instead of the tables; §3 as built in B32 (1.25 (1 Jan 2027) — §6 `batch_closing_cost` (B30) (1.24 (1 Jan 2027) — §9, §11 and §12 expenses, supplier payments and cancelled purchases as built in B29 (1.23 (31 Dec 2026) — §11 buyers, sales and payments as built in B28 (1.22 (31 Dec 2026) — §17 `notification`, `notification_pref` and `sms_usage` as built in B27; `alert.escalated_at`; `device.push_token` unique (1.21 (31 Dec 2026) — §17 `alert` and `alert_threshold_override` as built in B26; the cutoff of the daily entry moved there from the tenant settings (1.20 (30 Dec 2026) — §10 disease columns of `health_event` and §5 `government_office` as built in B25 (1.19 (30 Dec 2026) — §10 withdrawal columns of `health_event` as built in B24 (1.18 (30 Dec 2026) — §10 `schedule_task` and `health_event` as built in B23 (1.17 (30 Dec 2026) — §19 `job_outbox`, `cron_run` and the role `SYSTEM` as built in B22 (1.16 (30 Dec 2026) — §9 `stock_adjustment`, consumption and its locks, `daily_record_entry.negative_stock_reason` as built in B21 (1.15 (30 Dec 2026) — §9 items, suppliers, purchases, lots, movements and balances and §6 `source_supplier_id` as built in B20 (1.14 (30 Dec 2026) — §8 `sample` and §6 `batch_kpi` as built in B19 (1.13 (29 Dec 2026) — §1.3 and §19 as built in B18: `trg_sync_bump` with the feed lock, `field_versions`, `sync_op_log`, `conflict_log`, `revocation_marker` (1.12 (29 Dec 2026) — §19 `media`, `media_upload` and §7 `mortality_detail.media_ids` as built in B17 (1.11 (28 Dec 2026) — §7 `power_outage` as built in B16 (1.10 (28 Dec 2026) — §7 as built in B15: plain tables, `daily_record_revision`, late reason and device (1.9 (28 Dec 2026) — §6 as built in B14; `closeGraceDays` setting (1.8 (28 Dec 2026) — §5 catalog tables as built in B13 (1.7 (28 Dec 2026) — §4 `farm`, `unit` and `unit_status_log` as built in B12, with the FKs of `farm_access` (1.6 (27 Dec 2026) — §2 `access_grant`, `recovery_code` and `login_attempt` as built in B11, with the B11 RLS rules on the tenancy tables (invitation by token, own farm access, grantee rows) (1.5 (26 Dec 2026) — §2 `device`, `refresh_token`, `otp_request` as built in B09, with their checks and RLS rules (1.4, 26 Dec 2026: no Docker: the database is the developer's native PostgreSQL 18, set up by `npm run db:setup`; integration tests use throwaway databases on it; `prototype_tester` deferred with hosting (1.3, 26 Dec 2026: local build, no hosting: the database is local PostgreSQL; Supabase notes kept for later; §22 steps 3, 6 and 7 updated; 1.2, 21 Dec 2026: §2 RLS rules for the tenancy tables and the auth service context (B08) (1.1, 21 Dec 2026: migration check uses the weekly local backup, §22 step 6; 1.0, 12 Dec 2026))))))))))))))))))))))))) |
| Engine | PostgreSQL 18 installed natively on the developer's machine now (migrations stay compatible with 17); **Supabase Free** when hosting starts (same major version) (extensions: `pgcrypto`, `citext`, `pg_trgm`, `btree_gist`; `pg_partman` only at launch, §20) |
| Source | SRS §7, §10.5; `../DomainModelAndBusinessRules.md` |
| ORM | Prisma 6 (`prisma/schema.prisma`, `url = DATABASE_URL` (app role), `directUrl = DATABASE_MIGRATION_URL` (owner role); on Supabase later these are the transaction and session poolers); RLS and triggers in raw SQL inside migrations |

---

## 1. Global Conventions

### 1.1 Standard columns

| Column | Type | On | Purpose |
|---|---|---|---|
| `id` | `uuid` PK | all | UUID v7, client-generated allowed |
| `tenant_id` | `uuid NOT NULL` FK → tenant | all tenant-owned | RLS key |
| `version` | `int NOT NULL DEFAULT 1` | mutable syncable | Optimistic concurrency |
| `sync_seq` | `bigint NOT NULL` | syncable | Global change feed (trigger) |
| `created_at` / `updated_at` | `timestamptz NOT NULL DEFAULT now()` | all | |
| `deleted_at` | `timestamptz NULL` | soft-deletable | Soft delete |
| `created_by` | `uuid NULL` FK → app_user | most | Who entered |
| `source` | `entry_source` enum | records | `OWNER_APP`, `WORKER_APP`, `WEB`, `AGENT`, `DEALER`, `SMS`, `IMPORT` |

### 1.2 Types

| Kind | SQL type |
|---|---|
| Money | `numeric(15,2)` |
| Weight (kg) | `numeric(12,3)` |
| Quantity of item (kg, L, bags) | `numeric(14,3)` |
| Percent / ratio | `numeric(7,3)` |
| Counts | `integer` (CHECK ≥ 0) |
| Business date | `date` (Asia/Dhaka) |
| Mobile | `varchar(16)` E.164, unique per user |
| Flexible config | `jsonb` (schema-validated in app) |

### 1.3 Shared SQL functions (created in the first migration)

```sql
CREATE SEQUENCE sync_seq_global;

CREATE FUNCTION trg_sync_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock_shared(1801, hashtext(NEW.tenant_id::text));  -- B18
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

-- helper to read session context
CREATE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app_user()   RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
```

Per syncable table:
```sql
CREATE TRIGGER sync_bump BEFORE INSERT OR UPDATE ON <table>
  FOR EACH ROW EXECUTE FUNCTION trg_sync_bump();
CREATE INDEX ON <table> (tenant_id, sync_seq);
```
**Feed lock (B18).** A row draws its number before it is committed. Writers hold the lock 1801 of their tenant shared until they end. A pull reads the last number and then waits until nobody holds the lock, so it never moves its token past a row that commits later.

Per table whose edits are merged field by field (`farm`, `unit`, `batch`, `daily_record_entry`, `power_outage`; B18):
```sql
ALTER TABLE <table> ADD COLUMN field_versions jsonb NOT NULL DEFAULT '{}';  -- column → version that last changed it
CREATE TRIGGER track_fields BEFORE UPDATE ON <table>                       -- fires after sync_bump (by name)
  FOR EACH ROW EXECUTE FUNCTION trg_track_fields();
```
Per append-only table:
```sql
CREATE TRIGGER deny_update BEFORE UPDATE OR DELETE ON <table>
  FOR EACH ROW EXECUTE FUNCTION trg_deny_mutation();
```

### 1.4 RLS template

```sql
ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
ALTER TABLE <table> FORCE ROW LEVEL SECURITY;

-- own tenant
CREATE POLICY tenant_isolation ON <table>
  USING (tenant_id = app_tenant())
  WITH CHECK (tenant_id = app_tenant());
```

**Consented reading across tenants (B32).** Row-level security works on whole rows, and the rows of `batch` and `batch_kpi` hold costs. A policy on the tables would show them to a dealer. Partners therefore get **no policy on the tables**; they read views that have the shared columns only and never money:

| View | Scope | Content |
|---|---|---|
| `consented_batch` | `BATCH_STATUS` | Batch, farm and unit name, template version, dates, age, population |
| `consented_mortality`, `consented_batch_mortality` | `MORTALITY` | Deaths and culls per day; totals and percentages |
| `consented_alert` | `ALERTS` | Alerts that are not resolved |
| `consented_daily_record` | `DAILY_RECORDS` | The merged day with its notes |
| `consented_health_event`, `consented_schedule_task` | `HEALTH` | Records that were not cancelled, without notes, stock and people; the schedule |

- `live_consent` is the one place that says when a consent counts: granted to `app_tenant()`, not revoked, not expired, farm account open. Every view joins it and checks scope and farm.
- A view reads with the rights of its owner. A policy `consent_views … TO <owner>` on `farm`, `unit`, `batch`, `batch_kpi`, `daily_record`, `alert`, `health_event` and `schedule_task` lets that role read farms with a live consent. The views carry the whole condition themselves, so they also hold where the owner bypasses RLS (Supabase).
- `khamar_app` may only `SELECT` the views and may not read `live_consent`. Ordinary queries of a partner never see rows of a farm.
- `PROFIT` has no view: only the API answers it, when the scope is active.

Roles:
```sql
-- Owner: the role that runs migrations and owns tables.
--   local:        khamar_owner (created by npm run db:setup, scripts/db-setup.ts)
--   Supabase:     the built-in postgres role
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'khamar_app') THEN
    CREATE ROLE khamar_app LOGIN NOBYPASSRLS;   -- api + worker; password set by hand, never in a migration
  END IF;
END $$;
-- Launch only (needs a replica / break-glass process):
--   khamar_ro    LOGIN NOBYPASSRLS  -- read replica / reporting
--   khamar_admin LOGIN BYPASSRLS    -- break-glass; on Supabase use the dashboard's postgres role instead

-- Supabase: nothing is reachable through the auto-generated Data API
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
```
The `anon`/`authenticated` roles exist only on Supabase; the migration wraps these statements in `IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon')` so it also runs on the local PostgreSQL and the throwaway test databases.

Connection pooling: the app connects through Supavisor in transaction mode (`?pgbouncer=true`, prepared statements off). Tenant context uses `set_config(..., true)` (transaction-local) inside each transaction, which is safe with transaction pooling. Never use session-level `SET`.

Platform tables without `tenant_id` (catalog, plans) are readable by `khamar_app` and writable only through admin services (checked in the app; admin endpoints run with `app.role = 'SUPER_ADMIN'` and policies allow writes when `current_setting('app.role') IN ('SUPER_ADMIN','EXPERT_REVIEWER')`).

---

## 2. Identity and Tenancy

### `tenant`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| type | `tenant_type` | FARM, DEALER, PROGRAMME, CONTRACT_COMPANY, PLATFORM |
| name | text | |
| status | text | ACTIVE, SUSPENDED, DELETION_PENDING, DELETED |
| plan_id | uuid FK plan | current base plan |
| settings | jsonb | `{ costingMethod, backdateWindowDays, bighaDecimals, closeGraceDays, currency:"BDT" }` |
| data_ownership_version | text | accepted statement version (FR-TEN-08) |
| partner_code_id | uuid NULL | acquisition channel |
| district, upazila | text | for analytics/channel |
| deletion_requested_at | timestamptz NULL | FR-TEN-06 |

### `app_user`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| mobile | varchar(16) UNIQUE | E.164 |
| name | text | |
| password_hash | text NULL | argon2id |
| language | text | bn/en |
| prefs | jsonb | numerals, moneyGrouping, units, highContrast, quietHours |
| failed_login_count | int | FR-USR-04 |
| locked_until | timestamptz NULL | |
| status | text | ACTIVE, DEACTIVATED |

(No `tenant_id`: a user may belong to many tenants. RLS: user can read own row; tenant members visible via `membership`.)

### `membership`
`id, tenant_id, user_id, role (role enum), can_view_finance bool, status, invited_by, joined_at` — UNIQUE (tenant_id, user_id).

### `farm_access`
`id, tenant_id, membership_id, farm_id, unit_id NULL` — empty set for OWNER = all farms.

### `invitation`
`id, tenant_id, mobile, role, farm_ids uuid[], unit_ids uuid[], can_view_finance, token_hash, expires_at, accepted_at`.

### RLS rules for the tenancy tables (B08)
| Table | Who sees / changes rows |
|---|---|
| `tenant` | Its own row (`id = app_tenant()`, select/insert/update); signup inserts with `app.tenant_id` already set to the new id. Also readable for every tenant where `app_user()` has an `ACTIVE` membership (`/me/tenants`). No delete policy: removal is by `status` (FR-TEN-06). |
| `app_user` | Own row (select, update); members of the current tenant (select, through `membership`); the auth service context (select, insert, update). No delete policy. |
| `membership` | Tenant isolation; a user also reads their own memberships in every tenant. |
| `farm_access`, `invitation` | Tenant isolation. `farm_access` references `membership (tenant_id, id)`, so it cannot point into another tenant. `invitation.role` refuses `SUPER_ADMIN` and `EXPERT_REVIEWER` (CHECK). |

**Auth service context.** OTP login, signup and lockout must find a user by mobile before any user id is known. Server code sets `app.role = 'AUTH'` for those transactions only (`AUTH_DB_ROLE` in `TenantPrismaService`); `AUTH` is not a member role, so it can never come from a token or a request. Invitation acceptance by token (B11) uses it too: the token is the proof, and only after it matches the caller's number does the transaction set `app.tenant_id` to the inviting tenant to create the membership.

### `access_grant` (consultant, time-limited — FR-USR-06)
`id, tenant_id, grantee_user_id, role, farm_ids uuid[], expires_at, revoked_at, created_by, created_at`. As built (B11): `role` is `VET` only (CHECK); `expires_at > created_at`; indexes `(tenant_id, grantee_user_id)` and `(grantee_user_id)`. One live grant per person and tenant is enforced by the service under an advisory lock.

### RLS rules added in B11
| Table | Who sees / changes rows |
|---|---|
| `access_grant` | Tenant isolation for select, insert and update (no delete: a grant ends by `revoked_at` or `expires_at`); the grantee reads their own grants in every tenant. |
| `recovery_code` | Tenant isolation for select, insert and update (no delete); the auth service context selects and updates (redeem by mobile). |
| `login_attempt` | Only the auth service context. |
| `invitation` | Also the auth service context (select, update): acceptance by token. |
| `farm_access` | Also the farm access of the caller's own memberships (`/me/tenants`). |
| `tenant` | Also tenants with an unrevoked grant to the caller. |
| `app_user` | Also the grantees of the current tenant (`GET /access-grants`). |

### `device`
`id (client device UUID), user_id, name, platform, app_version, push_token, last_seen_at, revoked_at, created_at`. `platform` is `ANDROID` or `WEB` (CHECK). A new login on a revoked device clears `revoked_at`. `push_token` is unique: a token leaves the device it was on before (B27).

### `refresh_token`
`id, user_id, device_id, token_hash, family_id, expires_at, rotated_at, revoked_at, reuse_detected_at, created_at`. `token_hash` is the unique SHA-256 of the opaque token (never the token); `family_id` groups one login's rotations and is the `sid` claim. Indexes on `family_id`, `device_id`, `user_id`.

### `otp_request`
`id, mobile, purpose (LOGIN|SIGNUP|RESET), code_hash, channel (SMS|VOICE), attempts, expires_at, consumed_at, ip, created_at`. `code_hash` is HMAC-SHA256 with `OTP_PEPPER` over the id and code. CHECKs: `mobile` is `+8801[3-9]XXXXXXXX`, `attempts` 0–5, `expires_at > created_at`. Indexes `(mobile, created_at)` and `(ip, created_at)` serve the rate limits; requests for one number are serialised with a transaction advisory lock.

### RLS rules for the session tables (B09)
| Table | Who sees / changes rows |
|---|---|
| `otp_request` | Only the auth service context (`app_role() = 'AUTH'`). |
| `device` | The auth service context (all); a user reads and updates their own devices (`user_id = app_user()`). |
| `refresh_token` | The auth service context (select, insert, update); a user reads their own sessions. No delete policy: tokens are revoked, never deleted. |

### `recovery_code` (FR-USR-08)
`id, tenant_id, user_id, issued_by, code_hash, expires_at (10 min), used_at, created_at`. As built (B11): `code_hash` is HMAC-SHA256 with `OTP_PEPPER` over the user id and the code; CHECKs `expires_at > created_at` and `user_id <> issued_by`; index `(user_id, created_at)`: redemption checks only the newest unused, unexpired code.

### `login_attempt` (platform table, B11)
`id, kind, ip, created_at`. One row per recovery-code redemption (`kind` `RECOVERY`, CHECK) for the per-IP limit (APIEndpoint §35); index `(kind, ip, created_at)`. Postgres instead of Redis, so the limit survives restarts.

### `prototype_tester` (deferred with hosting, platform table)
Not in the schema now: it is added with the hosted prototype mode when hosting starts (`../FreeTierDeployment.md` §6).
`id, mobile UNIQUE, code_hash (argon2id), expires_at, note, created_by, revoked_at, failed_attempts, locked_until`. Used when `OTP_MODE=tester-codes` (`SecurityAndAccessControl.md` §2.1a). No RLS tenant policy; reachable only through admin services (`app.role = 'SUPER_ADMIN'`) and the auth service.

---

## 3. Consent

### `consent` (B32)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid | The farm that shares — RLS owner |
| grantee_tenant_id | uuid | dealer / programme / contract company / platform support |
| grantee_type | text | DEALER, PROGRAMME, CONTRACT_COMPANY, VET, SUPPORT |
| scopes | text[] | `{BATCH_STATUS,MORTALITY,ALERTS,LEDGER_SELF}`; CHECK: known values, at least one |
| all_farms, farm_ids | bool, uuid[] | Every farm, also later ones, or the named ones. CHECK: an empty list never means all |
| consent_method | text | ON_SCREEN, PAPER_PHOTO, SMS |
| consent_media_id | uuid NULL | photo of signed form (B52) |
| granted_by, revoked_by | uuid | user |
| granted_at, expires_at, revoked_at | timestamptz | |
| version, sync_seq | | Change feed of the owner |

Unique `(tenant_id, grantee_tenant_id) WHERE revoked_at IS NULL`: one consent between two tenants at a time. A trigger refuses any change after the revocation and any change of the parties. RLS: both sides read, only the farm writes, nobody deletes. There is no history of scope changes before the audit log (B41).

### `consent_request` (B32)
`id, tenant_id (the farm), requester_tenant_id, requested_scopes text[], message, status (PENDING|ACCEPTED|DECLINED|EXPIRED), requested_by, created_at, decided_at, decided_by, consent_id`. Written by the partner, decided once by the farm (trigger), read by both. One `PENDING` per pair. Nothing sets `EXPIRED` yet.

`tenant`: the farm reads the partners that ask or have a consent; a partner reads the farms that gave it one, not those it only asked.

---

## 4. Farms and Units

### `farm`
`id, tenant_id, name, type (POULTRY|FISH|MIXED), address, district, upazila, union_name, geo_lat numeric(9,6), geo_lng numeric(9,6), registrations jsonb [{authority, number, expiresOn}], power_backup jsonb {type, capacityKva}, contact_mobile, status` + standard columns.

### `unit`
`id, tenant_id, farm_id, name, type (SHED|POND|GHER), capacity int, area_value numeric(12,3), area_unit, area_sqm numeric(14,3), depth_m numeric(6,2), water_source, status (unit_status), allow_multiple_active_batches bool, last_cycle_end date` + standard.

### `unit_status_log`
Append-only: `id, tenant_id, unit_id, from_status, to_status, note, changed_by, changed_at`.

### As built (B12)
- `farm` and `unit` are syncable (`version`, `sync_seq`, `deleted_at`, `created_by`; trigger `sync_bump`; index `(tenant_id, sync_seq)`). Enums `farm_type`, `unit_type`, `unit_status`, `area_unit`.
- `farm`: `district` and `upazila` are NOT NULL; `status` is `ACTIVE` only for now (CHECK); `geo_lat` and `geo_lng` come together and in range (CHECK).
- `unit`: `area_value`, `area_unit` and `area_sqm` are NOT NULL and above 0; `capacity` is above 0 and required for a `SHED`; `last_cycle_end` is set when the unit leaves `ACTIVE`.
- Foreign keys carry the tenant: `unit (tenant_id, farm_id)` → `farm`, `unit_status_log (tenant_id, unit_id)` → `unit`, `farm_access (tenant_id, farm_id)` → `farm` and `farm_access (tenant_id, farm_id, unit_id)` → `unit`. No row can point into another tenant, and a unit limit always belongs to the farm of its row. `invitation` and `access_grant` hold id arrays, which the services check.
- RLS: `farm` and `unit` have select, insert and update policies and no delete policy (soft delete, SRS §7.3); `unit_status_log` has select and insert only, and `deny_update` refuses the rest for every role.

### `preparation` (R1.0) · `biosecurity_log` (R1.0)
`id, tenant_id, unit_id|farm_id, kind, checklist jsonb, done_on date, media_ids uuid[], notes`.

### `lease` (R1.0)
`id, tenant_id, unit_id, lessor_name, lessor_mobile, start_date, end_date, amount numeric(15,2), payment_schedule jsonb, status`.

### `ownership` (R1.0)
`id, tenant_id, farm_id NULL, unit_id NULL, partner_name, partner_mobile, share_pct numeric(5,2), capital numeric(15,2), terms text` — CHECK exactly one of farm_id/unit_id; sum = 100 enforced in service + deferred constraint trigger.

---

## 5. Catalog (platform, versioned)

| Table | Key columns |
|---|---|
| `species` | id, code (BROILER…), category, name_bn, name_en |
| `breed` | id, species_id, name, supplier_hint |
| `batch_template` | id, species_id, breed_id NULL, name, active_version |
| `batch_template_version` | id, template_id, version, status (DRAFT, SUBMITTED, APPROVED, RETIRED), effective_from, curves jsonb (weight/feed by age), schedule jsonb, thresholds jsonb, feed_phases jsonb, approved_by, approved_at |
| `symptom` | id, species_category, code, name_bn, name_en, image_url, notifiable bool |
| `mortality_cause` | id, code, name_bn, name_en |
| `product` | id, type (VACCINE, MEDICINE…), name, generic, withdrawal_days int NULL, withdrawal_verified bool, verified_by, verified_at, restricted bool |
| `restricted_substance` | id, name, regulation_ref, notes |
| `unit_conversion` | from_unit, to_unit, factor numeric(18,8), region NULL |
| `water_range` | species_id, parameter, min, max, unit |
| `feed_table` | species_id, size_from_g, size_to_g, temp_from, temp_to, feeding_rate_pct |
| `alert_rule_default` | type, species_category, params jsonb, severity, dedupe_hours |
| `heat_threshold` | species_category, age_from_days, age_to_days, formula_id, bands jsonb |
| `knowledge_article` (R1.0) | id, topic, species_category, title_bn, body_bn, title_en, body_en, media, status, reviewed_by |
| `feature_flag` | key, enabled, rollout jsonb |
| `government_office` (B25) | id, kind (LIVESTOCK, FISHERIES), district, upazila, phone NULL, address NULL. UNIQUE `(kind, district, upazila)`. Empty until the platform enters real contact details; not part of `catalog_version` |

Catalog changes bump `catalog_version` (row in `system_setting`) so mobile refetches.

### As built (B13)
- Built: `species`, `breed`, `batch_template`, `batch_template_version`, `symptom`, `mortality_cause`, `product`, `unit_conversion`, `alert_rule_default` and `system_setting (key PK, value jsonb)`, all with `created_at` (not `system_setting`) and `updated_at`. `restricted_substance`, `water_range`, `feed_table`, `heat_threshold`, `knowledge_article` and `feature_flag` come with the steps that use them.
- `species` has a `category` and a `species_group` (`POULTRY`, `FISH`). `symptom` and `alert_rule_default` use `species_group` in place of `species_category` (NULL in `alert_rule_default`: every species). `symptom` also has a `severity`.
- `batch_template.active_version` is a foreign key to an existing version (NULL: not offered). `batch_template_version` also has `source`. `APPROVED` needs `approved_by`, `approved_at` and `effective_from` (CHECK).
- `product.withdrawal_verified` needs `withdrawal_days`, `verified_by` and `verified_at` (CHECK, FR-HLT-18).
- `unit_conversion (from_unit, to_unit, region)` and `alert_rule_default (type, species_group)` are unique with `NULLS NOT DISTINCT`.
- RLS: everyone reads; `SUPER_ADMIN` and `EXPERT_REVIEWER` write. The trigger `bump_catalog` moves `catalog_version` once per transaction that changes a row, and an update that changes nothing does not count.

---

## 6. Batches

### `batch`
| Column | Type | Notes |
|---|---|---|
| id, tenant_id, farm_id, unit_id | uuid | |
| code | text | `BR-2612-01` unique per tenant |
| species_id, breed_id | uuid | |
| template_version_id | uuid | |
| template_snapshot | jsonb | copied at creation (INV-10) |
| status | batch_status | ACTIVE, CLOSED, CANCELLED |
| culture_mode | text | SINGLE_CYCLE, ROLLING |
| funding_type | text | CASH, DEALER_CREDIT, CONTRACT |
| dealer_link_id, contract_id | uuid NULL | |
| start_date | date | |
| initial_qty | int CHECK > 0 | |
| initial_avg_weight_kg | numeric(12,3) | |
| unit_cost | numeric(15,2) | per DOC/fingerling |
| source_supplier_id | uuid NULL | |
| supplier_batch_ref | text | traceability |
| closed_at | timestamptz NULL | |
| close_grace_until | timestamptz NULL | FR-BAT-07 |
| + standard | | |

One active batch per unit (INV-03). A partial index cannot read `unit.allow_multiple_active_batches`, so `batch` carries `exclusive_unit_id uuid NULL`, set by `BatchesService` to `unit_id` when the unit is exclusive and `NULL` when it allows several batches:
```sql
CREATE UNIQUE INDEX batch_one_active_per_exclusive_unit
  ON batch (exclusive_unit_id)
  WHERE status = 'ACTIVE' AND deleted_at IS NULL AND exclusive_unit_id IS NOT NULL;
```
The service also checks the rule first so the user gets `UNIT_OCCUPIED` instead of a constraint error.

### `stocking_line`
`id, tenant_id, batch_id, species_id, count int, avg_weight_g numeric(10,3), size_grade, source_supplier_id, unit_cost, stocked_on date, kind (INITIAL|RESTOCK)` + standard.

### `batch_kpi` (1 row per batch, refreshed by service)
`batch_id PK, tenant_id, as_of date, age_days, stage, population, cum_mortality, cum_culls, sold_units, mortality_pct, livability_pct, cum_feed_kg, latest_avg_weight_kg, target_avg_weight_kg, fcr, fcr_target, epef, sgr, biomass_kg, feed_days_remaining, cost_to_date, projected_profit, withdrawal_blocked_until date, last_record_date, record_completeness_pct, sync_seq, updated_at`.

### `batch_closing_cost` (B30)
`batch_id PK, tenant_id, feed_cost, health_cost, expense_cost, overhead_cost NULL, closed_at`. Migration `20270101150000_batch_closing_cost`. What a batch had cost when it was closed. Written once: only `overhead_cost` is filled in later, one time, when the last shares of common costs are worked out (trigger `written_once`); no DELETE. Batches closed before B30 have no row.

### `batch_phase` (R1.0 layers) · `batch_transfer` (R1.0)

### As built (B14)
- Built: `batch`, `stocking_line` (no endpoint before R1.0), `batch_kpi` and `batch_adjustment`. `culture_mode` and `funding_type` are database enums.
- `batch` also has `name`, `notes`, `extra_costs jsonb` (`[{ category, amount }]`) and `created_by`. `breed_id`, `initial_avg_weight_kg` and the two template columns may be NULL. `source_supplier_id` exists since B20; `dealer_link_id` and `contract_id` come with the tables they point to. `(tenant_id, farm_id, unit_id)` and `(species_id, breed_id)` are composite foreign keys, so a batch cannot mix farms or species.
- `batch_kpi` also has `lost_units` and `version`; it is written with every change to the batch. Reads compute the figures anew, because age and targets change every day. Since B19 also `daily_gain_g` and `latest_sample_date`.
- `batch_adjustment`: `id, tenant_id, batch_id, kind (CLOSE_REMAINDER|POST_CLOSE|PLACEMENT), mortality, culls, lost, feed_kg, changes jsonb, reason, created_by, created_at`. Append-only (`trg_deny_mutation`), with a `reason` always. The counts are signed and part of the population (INV-01). `changes` holds the old and new placement values, unit cost included: leave it out for readers without `finance.view`.

---

## 7. Daily Records

As built in B15 (migration `20261228210000_daily_records`): plain tables. Partitioning by `record_date` comes at launch (§20); the indexes already carry the date.

### `daily_record_entry` (one row per entry a person makes)
| Column | Type |
|---|---|
| id | uuid PK (client) |
| tenant_id, batch_id | uuid, composite FK → batch |
| record_date | date |
| mortality, culls | int ≥ 0 |
| feed | jsonb `[{feedName, qty, qtyUnit, kgPerUnit, kg}]`; `itemId` and `lotAllocations` with inventory |
| feed_kg | numeric(14,3) |
| water_l | numeric(12,3) NULL |
| temp_c, humidity_pct | numeric(5,2) NULL, −10…60 and 0…100 |
| tasks_done | text[] |
| notes | text |
| source | entry_source |
| device_id | uuid; two devices on a day set `conflict_flag` |
| entered_by | uuid |
| is_late, late_reason | bool, text NULL (a reason only when late) |
| late_approval_status | `late_approval_status` enum NULL (PENDING, APPROVED, REJECTED); NULL = no approval needed |
| client_created_at | timestamptz NULL |
| + standard | |

`confirmed_at` and `confirmed_by` (BR-15) come with agent entries. Entries are never deleted.

### `daily_record` (merged day of a batch)
`batch_id, record_date (PK pair), tenant_id, mortality, culls, feed_kg, water_l, temp_c, humidity_pct, tasks_done, notes, entry_count, conflict_flag, version, sync_seq, created_at, updated_at`. `has_unconfirmed_agent_entry` comes with agents.

Recomputed in the same transaction as each entry write, under the lock of the batch row. Only entries with status NULL or APPROVED count; a day with none keeps its row with `entry_count` 0. The batch KPIs sum this table and `batch_adjustment`.

### `mortality_detail`
Append-only: `id, tenant_id, entry_id, batch_id, record_date, count, cause_id, created_by, created_at`. A correction is a further row with a negative count; the sum per cause is the current value. `media_ids uuid[]` (B17, GIN index) names the photos; there is no foreign key, because a record may arrive before its photos.

### `daily_record_revision`
Append-only: `id, tenant_id, entry_id, changes jsonb {field: {from, to}}, reason NULL, changed_by, changed_at`. One row per edit (M-44).

### `power_outage` (B16)
As built in B16 (migration `20261228220000_power_outages`): `id, tenant_id, farm_id (composite FK → farm), start_at, end_at NULL (still out), generator_minutes int DEFAULT 0, fuel_litres numeric(8,2) NULL, fuel_cost numeric(15,2) NULL, created_by NOT NULL` + standard, without `deleted_at`. CHECK: end after start, amounts ≥ 0. Outages of a farm do not overlap; the service checks this under the lock of the farm row. The shares of the batches are computed, not stored.

### `late_entry_approval`
`id, tenant_id, entry_id (unique), batch_id, status, requested_by, decided_by, decided_at, note` + standard. A decided row has a person and a time; a pending one has neither.

---

## 8. Sampling, Water, Eggs

| Table | Columns |
|---|---|
| `sample` | id, tenant_id, batch_id, stocking_line_id NULL, sample_date, sample_count, total_weight_kg, individual_weights_kg numeric[] NULL, avg_weight_kg, cv_pct, notes + standard |
| `water_reading` (R1.0; partitioned) | id, tenant_id, unit_id, batch_id NULL, read_at, temp_c, ph, do_mg_l, ammonia_mg_l, transparency_cm, alkalinity_mg_l, salinity_ppt, color_obs, smell_obs, method + standard |
| `pond_treatment` (R1.0) | id, tenant_id, unit_id, kind (AERATOR, WATER_EXCHANGE, LIME, MINERAL, PROBIOTIC, CHEMICAL), started_at, minutes, item_id, qty, cost |
| `egg_record` (R1.0) | id, tenant_id, batch_id, record_date, grade_counts jsonb, broken, double_yolk, total + standard |
| `egg_movement` (R1.0, append-only) | id, tenant_id, farm_id, type, qty_pieces, ref_type, ref_id, moved_on |

### As built (B19)
- `sample` is append-only (`trg_deny_mutation`; policies for SELECT and INSERT only). `individual_weights_kg` is an empty array when only the total was weighed, else it has `sample_count` values. `avg_weight_kg` is `numeric(12,6)`, because fry weigh a few grams. It also has `client_created_at`. `stocking_line_id` comes with B48.
- Of several samples of one day the one with the highest `sync_seq` counts.
| `layer_event` (R1.0) | id, tenant_id, batch_id, kind (LIGHTING, MOLT, CULL), data jsonb, event_date |

---

## 9. Inventory

| Table | Columns | Notes |
|---|---|---|
| `inventory_item` | id, tenant_id, name, category, base_unit (KG, L, PIECE, DOSE), pack_size_kg, product_id NULL, withdrawal_days NULL, shelf_life_days, restricted bool, reorder_days int | |
| `supplier` | id, tenant_id, type (FEED, CHICK, FINGERLING, MEDICINE, OTHER), name, mobile, address, opening_balance | |
| `purchase` | id, tenant_id, farm_id, supplier_id NULL, dealer_link_id NULL, purchase_date, discount, transport_cost, total, paid, due, due_date, payment_status + standard | APPEND-FIN |
| `purchase_line` | id, tenant_id, purchase_id, item_id, qty, qty_unit, qty_base, unit_price, cash_unit_price NULL, line_total, batch_no, expiry_date | |
| `stock_lot` | id, tenant_id, item_id, farm_id, purchase_line_id NULL, mix_id NULL, qty_in, qty_remaining, unit_cost (landed), expiry_date, received_on | `qty_remaining` maintained by service under row lock |
| `stock_movement` | id, tenant_id, lot_id, item_id, farm_id, type, qty (signed), unit_cost, value, ref_type, ref_id, batch_id NULL, moved_on, reason NULL | Append-only |
| `stock_balance` | item_id, farm_id PK, tenant_id, qty_on_hand, avg_cost, value | Maintained for WAVG + fast reads |
| `stock_adjustment` | id, tenant_id, item_id, farm_id, qty, reason, note, status (PENDING, APPROVED, REJECTED), created_by, decided_by, decided_at, decision_note | |
| `stock_transfer` (R1.0) | id, tenant_id, item_id, from_farm_id, to_farm_id, qty, moved_on | |
| `feed_mix` (R1.0) | id, tenant_id, name, recipe jsonb [{itemId, proportionPct}], last_cost_per_kg | |
| `feed_mix_run` (R1.0) | id, tenant_id, mix_id, farm_id, qty_kg, cost_per_kg, produced_on, lot_id | |

Concurrency: consumption locks the relevant `stock_lot` rows `FOR UPDATE` (FIFO order) or the `stock_balance` row (WAVG).

### As built (B20)
- Tables: `supplier`, `inventory_item`, `purchase`, `purchase_line`, `stock_lot`, `stock_movement`, `stock_balance` (migration `20261230150000_inventory`). The others above come later.
- `inventory_item` also has `doses_per_vial`. `restricted` is read from the product and is no column; `reorder_days` comes with the alerts.
- `purchase` has `payment_method`; `supplier_id` is NOT NULL until dealer links exist. Checks: total = paid + due, and paid, due, method and due date fit the payment status. `purchase_line` also has `line_no`.
- `purchase`, `purchase_line` and `stock_movement` are append-only (`trg_deny_mutation`; policies for SELECT and INSERT only). Since B29 the paid amounts of a `purchase` change and it can be cancelled (§12). No table has a DELETE policy.
- `stock_lot.unit_cost` and `stock_balance.avg_cost` are `numeric(15,6)`. The value of a balance is exact to the paisa; the average comes from it.
- A purchase locks the farm, then the items (`FOR SHARE`, so that their units stay), then the balances in the order of the item id.
- A second partial index on `stock_lot` serves the expiry list.

### As built (B21)
- Migration `20261230180000_costing`: `stock_adjustment`, `daily_record_entry.negative_stock_reason`, and indexes on `stock_movement` for the record, the batch and what was used without a lot.
- Every change of the stock locks the `stock_balance` rows of its items in the order of the item id, with both costing methods. Lots are read and changed under that lock.
- The order of locks: batch or farm, items (`FOR SHARE`), balances, `batch_kpi`. The batch and the farm are locked `FOR NO KEY UPDATE`, so that a movement that names them does not wait for them.
- A movement with `lot_id` NULL was used without stock. When goods cover it, one movement takes it back and another takes it from the lot.
- `stock_adjustment` checks: `qty` is not 0, `SPOILAGE` and `THEFT` are negative, and only `PENDING` has no decision. No DELETE policy.
- The feed cost of a batch is the sum of its `CONSUME` movements; `batch_kpi.cost_to_date` holds it together with the placement cost.

---

## 10. Health

| Table | Columns |
|---|---|
| `schedule_task` (B23) | id, tenant_id, batch_id, item_key, day, kind (VACCINATION, TREATMENT, SAMPLING, CHECK), name_bn, name_en, note, planned_date, due_date, due_until NULL, status (PENDING, DONE, SKIPPED), done_at, done_by, health_event_id NULL, skip_reason, reschedule_reason, rescheduled_at, rescheduled_by + standard. UNIQUE `(batch_id, item_key, day)` and `(tenant_id, health_event_id)` |
| `health_event` (B23) | id, tenant_id, batch_id, type, event_date, product_id NULL, item_id NULL, lot_id NULL, product_name, batch_no, expiry_date, dose, dose_unit, route, qty, qty_unit, duration_days, negative_stock_reason, notes, administered_by, client_created_at, cancelled_at, cancelled_by, cancel_reason, created_by, withdrawal_days NULL, withdrawal_until date NULL, withdrawal_verified bool NULL (B24), symptom_ids uuid[], severity, media_ids uuid[], notifiable_suspected bool (B25) + standard. Later: diagnosis (B53) |
| `consultation` (R1.0) | id, tenant_id, batch_id, requester_id, consultant_user_id, status (OPEN, ANSWERED, CLOSED), snapshot jsonb |
| `consultation_message` (R1.0) | id, tenant_id, consultation_id, author_id, body, media_ids, created_at |
| `prescription` (R1.0) | id, tenant_id, consultation_id, lines jsonb, confirmed_at, confirmed_by |

Index: `health_event (tenant_id, batch_id, withdrawal_until)` for preflight. (B24)

**As built (B25).**
- A `DISEASE` has at least one symptom, photo or note and none of the fields of goods; `product_name` is NULL only there. The other types have no symptoms, photos, severity or suspicion (CHECK).
- `notifiable_suspected` is written with the record; a later change of the catalog does not change it.
- GIN index on `media_ids`, for who may open a photo.

**As built (B24).**
- `withdrawal_until = event_date + duration_days + withdrawal_days` (CHECK). Days and date are both set or both NULL.
- `withdrawal_verified`: true = approved by an expert, false = not approved, or not known when the days are NULL, NULL = no withdrawal applies.
- The three columns are written with the record and never change (trigger of B23).
- `batch_kpi.withdrawal_blocked_until` is the latest `withdrawal_until` of verified records that are not cancelled.

**As built (B23).**
- A task of the kind VACCINATION or TREATMENT is `DONE` exactly when it has a `health_event_id` (CHECK). Overdue is not stored.
- A health event can only be cancelled, once (trigger); it is never edited or deleted.
- There is no `cost` column: the cost is the sum of the stock movements with `ref_type = 'HEALTH_EVENT'`, so it follows when a purchase arrives later.
- Batches placed before B23 have no tasks; there were none in any database when it was built.

---

## 11. Sales and Payments

| Table | Columns |
|---|---|
| `buyer` | id, tenant_id, type, name, mobile, address, opening_balance + standard |
| `sale` | id, tenant_id, farm_id, batch_id, stocking_line_id NULL, sale_date, product_type, is_final, qty_units, farm_weight_kg, buyer_weight_kg, settlement_weight_kg, pricing_unit, unit_price, gross_amount, deduction_total, net_amount, paid, due, buyer_id, channel, dealer_link_id NULL, vehicle_no, withdrawal_override_reason NULL, withdrawal_override_by NULL, withdrawal_unverified_confirmed bool + standard (APPEND-FIN; corrections via `reversal_of`) |
| `sale_deduction` | id, tenant_id, sale_id, type, amount |
| `payment` | id, tenant_id, party_type, party_id, direction (IN, OUT), amount, method, reference, paid_on, reversal_of NULL + standard (APPEND-FIN) |
| `payment_allocation` | id, tenant_id, payment_id, target_type (SALE, PURCHASE, EXPENSE, DEALER_ENTRY), target_id, amount |
| `market_price_note` (not built) | id, tenant_id, product, district, market, price, unit, observed_on, share_anonymously bool |

**As built (B28),** where it differs from the table:
- `sale` has no `reversal_of`: a wrong sale gets `cancelled_at`, `cancelled_by` and `cancel_reason` and is written again. `payment` the same. The trigger `keep_as_written` lets only `paid`/`due` or `unallocated` and the cancellation change, and nothing after it; no DELETE.
- `sale` also has `withdrawal_blocked_until`, the last day of the period that was overridden. `stocking_line_id` comes with B48. Since B33: `dealer_link_id` and `dealer_entry_id`, set exactly for the channel `DEALER_BUYBACK`; one sale that is not cancelled per line.
- `payment`: `farm_id`, `buyer_id` (a foreign key per kind of party instead of `party_id`; `supplier_id` since B29), `unallocated`, and `sale_id` for money received with a sale (unique).
- `payment_allocation`: `sale_id` instead of `target_id`; `target_type` also `OPENING`. Append-only: what is taken back is a row with a minus, so the sum of the rows is what counts.
- `sale_deduction`: `line_no`. Append-only.
- CHECKs: net = gross − deductions; net = paid + due, both 0 once cancelled; animals are counted and weighed; an override has a reason, a person and a day.
- Locks: batch, then buyer (`FOR UPDATE`), then the figures. Whatever changes a debt takes the lock of the buyer.

---

## 12. Finance

| Table | Columns |
|---|---|
| `expense` | id, tenant_id, farm_id, batch_id NULL, category, amount, expense_date, allocation_rule, payment_method, paid, notes, reversal_of NULL + standard |
| `allocation_rule` | id, tenant_id, category, rule |
| `expense_allocation` | id, tenant_id, expense_id, batch_id, amount, basis jsonb — recomputed by job when inputs change |
| `budget` (R1.0) | id, tenant_id, batch_id, lines jsonb |
| `loan` / `loan_installment` (R1.0) | lender, principal, rate, schedule; installment due/paid |
| `worker` / `worker_txn` (R1.0) | wage_type, wage_rate; type (WAGE, ADVANCE, PAYMENT), amount, date |
| `capital_txn` (R1.0) | type (WITHDRAWAL, INJECTION), amount, date |
| `insurance_policy` (R1.0) | insurer, policy_no, scope jsonb, sum_insured, premium, start, end |

**As built (B29),** migration `20270101090000_expenses`, where it differs from the tables:
- `expense`: also `unit_id`, `period_from`, `period_to`, `reference` and `cancelled_at`, `cancelled_by`, `cancel_reason` instead of `reversal_of`; no `paid`, because it always is. CHECK: `DIRECT` has a batch and no unit or period, the others the reverse. `keep_as_written` as for sales.
- `expense_allocation`: `expense_id` or `power_outage_id` (exactly one), `amount`, `weight` instead of `basis`. Worked out again at any time, so rows are updated and deleted.
- `allocation_rule`: key `(tenant_id, category)`; only what the owner chose.
- `purchase`: the cancel columns; `paid`, `due` and `payment_status` follow the payments. Both are 0 once cancelled.
- `payment`: `supplier_id` and `purchase_id`; `payment_allocation`: `purchase_id`. The migration makes a payment for everything that was already paid on purchases.
- Locks: a shared cost takes an advisory lock of its farm; cancelling a purchase takes the farm, the supplier, then the balances in the order of the item id.

---

## 13. Contracts (R1.0)

`contract (id, tenant_id, farm_id, company_name, company_tenant_id NULL, status)`, `contract_version (contract_id, version, terms jsonb, effective_from, approved_by_farmer, approved_by_company)`, `input_receipt`, `delivery`, `settlement (contract_id, batch_id, contract_version, lines jsonb, net_payable, status)`, `settlement_dispute (settlement_id, line_key, note, status)`.

---

## 14. Dealer

| Table | Columns | Notes |
|---|---|---|
| `dealer_profile` | tenant_id PK, shop_name, district, upazila, geo, products text[] | |
| `dealer_link` | id, dealer_tenant_id, farmer_tenant_id, consent_id, status (PENDING, ACTIVE, REVOKED), invited_mobile, credit_limit NULL, created_at | RLS: visible to both tenants |
| `dealer_ledger_entry` | id, link_id, dealer_tenant_id, farmer_tenant_id, type, entry_date, batch_id NULL, amount, note, created_by, created_by_tenant_id, reversal_of NULL, dispute_status, sync_seq, created_at | **Append-only**; RLS: `app_tenant() IN (dealer_tenant_id, farmer_tenant_id)` |
| `dealer_ledger_line` | id, entry_id, item_id NULL, item_name, qty, unit, credit_price, cash_price, line_total | Append-only |
| `ledger_dispute` | id, entry_id, raised_by_tenant_id, note, status (OPEN, RESOLVED), resolution, resolved_at | |
| `sponsored_seat` | id, owner_tenant_id (dealer/programme), plan_id, assigned_tenant_id NULL, valid_from, valid_to, status | |
| `dealer_collection` | id, dealer_tenant_id, farmer_tenant_id, plan_id, batch_id, amount, method, collected_on, billing_payment_id | |
| `dealer_broadcast` (R1.0) | id, dealer_tenant_id, title, body, channels, audience, sent_at, stats jsonb | |

Note: dealer ledger tables use `dealer_tenant_id`/`farmer_tenant_id` instead of a single `tenant_id`; their RLS policy is the two-party policy above.

**As built (B33).**
- `dealer_profile`: tenant_id PK, geo_lat, geo_lng, products text[], brands text[], trade_licence_no, version. The name and place of the shop are those of the `tenant`.
- `dealer_link`: id, dealer_tenant_id, farmer_tenant_id NULL (until the number has a farm), invited_mobile, farmer_name, requested_scopes, status (also DECLINED), linked_at (first agreement), invited_by, sms_sent_at, version, sync_seq. One per dealer and farm, and per dealer and number. No `consent_id`: the live consent of the pair is the one that counts. No `credit_limit`: nothing sets it yet. Only the farm can make it ACTIVE (trigger).
- `dealer_ledger_entry`: also balance_effect, repayment, due_date, buyback jsonb, replaces_id, version, updated_at. A trigger works out `balance_effect` and checks that a reversal takes back one line of the same account with the same amount, once; the farm reverses only its own lines. Nothing but `dispute_status` ever changes (INV-07), not even for the owner of the database. The farm may write only `CREDIT_SUPPLY`, `PAYMENT`, `BUYBACK` and `REVERSAL`.
- `dealer_ledger_line`: line_no, no `item_id` yet; `line_total` is checked.
- `ledger_dispute`: raised_by, raised_at, resolution (KEPT, CORRECTED), resolution_note, resolved_by, resolved_at; open while `resolved_at` is null, one open per line, resolved once by the dealer.
- RLS: both tenants read; a line needs `linked_at`, not a live consent. The role SYSTEM reads invitations without a farm (job `dealer-invites`).
- **Change feed of two tenants:** the trigger `two_party_bump` takes the feed lock of both before it draws `sync_seq`, otherwise a device could move past a line that commits later.
- `batch.dealer_link_id`: set exactly for `DEALER_CREDIT`.

---

## 15. Programmes (R1.0)

`programme (tenant_id PK, name, sponsor, start_date, end_date, licence_count)`, `programme_enrolment (id, programme_tenant_id, farmer_tenant_id, agent_user_id, consent_id, enrolled_at, status)`, `agent_visit (id, tenant_id = programme, agent_user_id, farmer_tenant_id, farm_id, visited_at, geo_lat, geo_lng, duration_min, notes, media_ids)`.

---

## 16. Prices, Weather, Risk

| Table | Columns |
|---|---|
| `price_report` | id, reporter_tenant_id, reporter_type (FARMER, DEALER, PUBLIC, ADMIN), product, district, market, price, unit, observed_on, verified bool, status (ACCEPTED, OUTLIER, REJECTED) |
| `market_price` | product, district, price_date (PK triple), price_median, price_min, price_max, report_count, has_verified_source, trend_7d_pct, published bool (BR-14) |
| `price_source` | id, name, kind, config jsonb, active |
| `weather_snapshot` | id, farm_id, tenant_id, fetched_at, hourly jsonb (72 h), max_thi, max_thi_at, band, warnings jsonb |
| `loss_event` (R1.0) | id, tenant_id, farm_id, unit_id, batch_id, type, event_date, qty_lost, kg_lost, est_value, media_ids, witnesses jsonb, notes + standard |
| `readiness_checklist` (R1.0) | id, tenant_id, farm_id, season, items jsonb |

`price_report` and `market_price` are platform tables (no tenant RLS); reporter identity is never exposed (NFR-SEC-13).

---

## 17. Alerts and Notifications

| Table | Columns |
|---|---|
| `alert` | id, tenant_id, farm_id, unit_id, batch_id, type, severity, status, title_key, params jsonb, dedupe_key, checklist jsonb, suggestions jsonb, disclaimer_key, first_seen_at, acknowledged_by/at, snoozed_until, resolved_by/at, resolution_note, escalated_at + standard |
| `alert_threshold_override` | id, tenant_id, scope (TENANT, FARM, BATCH), scope_id, type, params jsonb |
| `notification` | id, tenant_id, user_id, alert_id NULL, channel (PUSH, SMS, IN_APP, WHATSAPP), template_key, params, status (QUEUED, SENT, DELIVERED, FAILED), provider_id, sent_at, delivered_at, idempotency_key UNIQUE |
| `notification_pref` | user_id, tenant_id, alert_type, channels text[], quiet_from time, quiet_to time |
| `sms_usage` | tenant_id, month, segments_sent, quota |
| `sms_inbound` | id, from_mobile, body, parsed jsonb, tenant_id NULL, status |

Unique open alert: `CREATE UNIQUE INDEX alert_dedupe ON alert (tenant_id, dedupe_key) WHERE status <> 'RESOLVED';`

**As built (B26).**
- `alert`: id, tenant_id, farm_id, batch_id NULL, type, severity, status, dedupe_key (type and batch or farm), occasion NULL (the day, tasks or lots it is about), params, threshold, checklist, suggestions jsonb, first_seen_at, acknowledged_by/at/device_id, snoozed_by/at/until/device_id, resolution (PERSON, CLEARED, SUPERSEDED, BATCH_CLOSED), resolved_by/at/device_id, resolution_note + standard. The unit is that of the batch; titles and the disclaimer are made from the type. `escalated_at` since B27. CHECKs keep the status and its columns together. No DELETE.
- `alert_threshold_override`: one row per tenant, scope_id and type; with the scope TENANT `scope_id` is the tenant. The cutoff for missing entries is one of its parameters.
- `alert_rule_default` got `checklist` and `suggestions` (`[{ key, textBn, textEn }]`), empty until experts enter them.
- The role SYSTEM may read the ids of the tenants, to make one job for each.

**As built (B27).**
- `notification`: id, tenant_id, user_id, alert_id, reason (RAISED, ESCALATED), channel (PUSH, SMS, IN_APP), status (QUEUED, SENT, DELIVERED, FAILED, SKIPPED), params (names and figures as they were), attempts, segments (SMS parts), provider_id, error (a code), sent_at, delivered_at, read_at (IN_APP). UNIQUE (tenant_id, alert_id, reason, user_id, channel) instead of an idempotency key. No DELETE but by the cleanup, after 90 days.
- `notification_pref`: one row per tenant and person: push, sms, types jsonb (only what differs). Quiet hours stay in `app_user.prefs`.
- `sms_usage`: one row per tenant and month (`YYYY-MM` in Dhaka): segments_sent, quota (NULL = no limit until plans exist).

---

## 18. Billing

| Table | Columns |
|---|---|
| `plan` | id, code, type (FREE, PER_BATCH, MONTHLY, ANNUAL, SPONSORED), tenant_type, price numeric(15,2), vat_pct, limits jsonb {farms, units, activeBatches, users, smsPerMonth}, features text[], active |
| `subscription` | id, tenant_id, plan_id, state, current_period_start/end, grace_until, auto_renew bool |
| `batch_charge` | id, tenant_id, batch_id, plan_id, amount, status (PENDING_PAYMENT, PAID, SPONSORED, WAIVED), payment_id |
| `billing_payment` | id, tenant_id, provider, provider_txn_id UNIQUE, amount, status, raw jsonb, paid_at, collected_by_tenant_id NULL |
| `invoice` | id, tenant_id, number (sequential per FY), bin, lines jsonb, subtotal, vat, total, issued_at, pdf_media_id |
| `partner_code` | id, code UNIQUE, owner_tenant_id, commission_pct, active |
| `partner_commission` | id, partner_code_id, billing_payment_id, amount, status |

---

## 19. Sync, Media, Audit, Ops

| Table | Columns | Notes |
|---|---|---|
| `sync_op_log` (B18) | op_id PK, tenant_id, device_id, entity, record_id, status, result jsonb, created_at | Applied ops only: status APPLIED, MERGED or CONFLICT_FLAGGED, `result` `{serverVersion, changed}`. RLS: select and insert. TTL 30 days (`cleanup`, B22); only `app.role = SYSTEM` may delete |
| `conflict_log` (B18) | id, tenant_id, entity, record_id, field, prev_value jsonb, new_value jsonb, device_id, resolved_by NULL, created_at | One row per replaced value. RLS: select, insert, update |
| `revocation_marker` (B18) | id, grantee_tenant_id, grantor_tenant_id, sync_seq, created_at | For `revokedScopes` in pull. RLS: the grantee reads, the grantor inserts. Written from B32 on |
| `idempotency_key` | key, user_id, route, request_hash, response jsonb, status_code, created_at | TTL 24 h; kept in Postgres (Redis has no persistence in the prototype) |
| `job_outbox` (B22) | id, tenant_id NULL, queue, job_id, payload jsonb, run_at, sent_at, failed_at, error, cron_job, cron_slot, created_at | Partial UNIQUE `(queue, job_id)` while unsent. Deleted when the job is done; a failed one is kept 30 days. RLS: a tenant reads and writes its own rows (no DELETE), `SYSTEM` all |
| `media` (B17) | id (client UUID), tenant_id, purpose, mime, size_bytes, sha256, storage_key NULL, thumb_key NULL, status (UPLOADING, READY, REJECTED), uploaded_by, created_at, updated_at | Size and hash of the file as sent. CHECK: a `storage_key` exactly when READY |
| `media_upload` (B17) | id, tenant_id, media_id (composite FK, unique), chunk_size, total_chunks, received int[], expires_at | The chunks lie in the storage under `uploads/<id>/<index>`. `expires_at` moves 24 h ahead with every request; `cleanup` may delete after it. `SYSTEM` may delete uploads and `media` rows that are still UPLOADING, never a stored file (B22) |
| `audit_log` (partitioned monthly at launch) | id, tenant_id, user_id, device_id, action, entity, entity_id, before jsonb, after jsonb, ip, request_id, ts | Append-only; FR-AUD-01/02 |
| `support_ticket` | id, tenant_id, user_id, channel, subject, body, screen, status, assignee, created_at, resolved_at | |
| `support_session` | id, tenant_id, agent_user_id, consent_id, started_at, ends_at | |
| `survey` / `survey_response` (R1.0) | | |
| `analytics.analytics_event` (separate schema; partitioned at launch; prototype keeps 90 days) | id, tenant_id, user_id, event, props jsonb, ts, app_version, platform | No money values (FR-OPS-03) |
| `import_job` / `import_row_error` (R1.0) | | |
| `report_job` / `export_file` | id, tenant_id, user_id, code, filters, format, status, progress, media_id, error | |
| `cron_run` | job, slot (timestamptz), started_at, finished_at, status, error; PK `(job, slot)` | (B22) RLS: `SYSTEM` only. Status ENQUEUED, DONE, FAILED, SKIPPED. Makes each cron slot run once across the in-process timer and the external tick; catch-up after downtime; TTL 30 days |
| `trace_code` (R1.0) | id, tenant_id, sale_id, code UNIQUE, shared_fields text[], views int, created_at | |

---

## 20. Partitioning (launch only)

The prototype uses plain tables: at pilot volume (a few hundred farms) they stay far below the size where partitioning helps, and `pg_partman` isn't something to depend on in Supabase Free. Keep the partition key (`record_date` / `ts`) in primary indexes so the conversion is a migration later. Target design:

```sql
-- daily_record_entry, daily_record, audit_log, water_reading, analytics.analytics_event
CREATE TABLE daily_record_entry ( … ) PARTITION BY RANGE (record_date);
SELECT partman.create_parent('public.daily_record_entry', 'record_date', 'native', 'monthly', p_premake := 3);
```
`pg_partman` maintenance runs daily (cron). Old audit partitions are detached and archived after the retention period (default 7 years for financial-related audit; configurable).

---

## 21. Key Indexes (beyond PK/FK)

| Table | Index |
|---|---|
| all syncable | `(tenant_id, sync_seq)` |
| `batch` | `(tenant_id, farm_id, status)`; `(tenant_id, unit_id) WHERE status='ACTIVE'` |
| `daily_record` | `(tenant_id, batch_id, record_date DESC)` |
| `daily_record_entry` | `(tenant_id, batch_id, record_date)`; `(late_approval_status) WHERE late_approval_status='PENDING'` |
| `stock_lot` | `(tenant_id, farm_id, item_id, received_on) WHERE qty_remaining > 0` |
| `stock_movement` | `(tenant_id, item_id, farm_id, moved_on)` |
| `health_event` | `(tenant_id, batch_id, event_date, id)`; `(tenant_id, batch_id, withdrawal_until)` |
| `schedule_task` | `(tenant_id, due_date, id)`, `(tenant_id, batch_id, due_date)` |
| `sale` | `(tenant_id, batch_id, sale_date)`; `(tenant_id, buyer_id)` |
| `dealer_ledger_entry` | `(link_id, entry_date)`; `(dealer_tenant_id, sync_seq)`; `(farmer_tenant_id, sync_seq)` |
| `alert` | `(tenant_id, status, severity, created_at DESC)` |
| `market_price` | `(district, product, price_date DESC)` |
| `farm` | GiST on `(geo_lat, geo_lng)` not needed in MVP; `(district)` |
| `app_user` | unique `(mobile)` |

---

## 22. Migration Rules

1. One migration per feature PR; name `YYYYMMDDHHMMSS_<module>_<change>`.
2. New tenant table checklist: `tenant_id` NOT NULL + FK, standard columns, `ENABLE`/`FORCE` RLS, policy, `sync_bump` trigger (if syncable), `(tenant_id, sync_seq)` index, append-only trigger if applicable, GRANTs to `khamar_app`.
3. Never edit a migration that has been merged to `develop` (other machines, and later the hosted database, may have run it). Write a new one.
4. Backfills run as separate scripts/jobs, not inside schema migrations, when > 100k rows.
5. Destructive changes are two-step (expand → migrate → contract) across releases; mobile clients in the field may still send old fields.
6. The local check run (`GitWorkflow.md` A4) runs `prisma migrate deploy` on an empty throwaway database (`test/helpers/test-database.ts`) and on the developer's seeded local database, then the RLS test suite. (When a hosted database exists, also on a schema-only dump of it, `../FreeTierDeployment.md` §9.)
7. Migrations must stay runnable on Supabase (for later hosting): no superuser-only statements (`CREATE EXTENSION` only for extensions Supabase allows, no `ALTER SYSTEM`, no `BYPASSRLS` roles).

---

## 23. SRS v1.0 Schema Expansion

The following names are logical model names; Prisma naming may follow repository conventions. Reuse existing cattle tables through an additive compatibility migration where safe. Never duplicate an existing cattle animal when introducing the common livestock engine.

### 23.1 Farm activities and livestock identity

- `farm_activity`: farm, species/domain, production purpose, enabled/disabled dates, profile version, entitlement and status.
- `livestock_animal`: permanent UUID v7, tenant/farm, species/breed/cross, sex, birth estimate, acquisition, independent status fields, current assignment summaries and opening carrying value.
- `livestock_identifier`: animal, type/value, issued/retired dates, reason and primary flag; tenant-wide historical reuse protection.
- `animal_parentage`: animal, dam/sire or external parent, source/confidence, verification and effective/superseded dates.
- `livestock_group` and `livestock_group_membership`: species-aware herd/flock/group and effective-dated members.
- `animal_movement`, `animal_weight`, `animal_valuation`, `animal_disposition`: append-only lifecycle facts with reversal links.

Compatibility rule: existing cattle IDs remain permanent IDs. A mapping/backfill introduces `livestock_animal` without changing public IDs, tag history, sync IDs, audit or foreign-key meaning.

### 23.2 Reproduction and offspring

- `heat_observation`, `breeding_service`, `pregnancy_check`, `pregnancy` generalized by `animal_id` and species profile.
- `birth_event`: dam, pregnancy, type, actual time, assistance, difficulty, complications, professional, location, cost and operation key.
- `birth_offspring`: birth, outcome, sex, weight, live animal ID when applicable, parentage source, initial valuation and logical offspring key.
- `newborn_care`, `weaning_record`: colostrum/nursing/orphan/feeding/health and effective feeding transition.
- Constraints prevent overlapping active pregnancies, self-parentage, ancestry cycles, duplicate live offspring and birth/population mismatches.

### 23.3 Grazing, wool and shared products

- `pasture`, `pasture_rotation`, `grazing_record` with measured/estimated intake basis and group/animal links.
- `shearing_record`, `wool_lot`, `wool_movement`, `wool_quality_test` for enabled sheep-wool activities.
- Generalized product-lot/movement dimensions support milk, eggs, harvested fish, wool, manure and compost while retaining product-specific validation and lineage.

### 23.4 Procurement, workforce and assets

- `purchase_request`, `purchase_order`, `purchase_order_line`, `goods_receipt`, `goods_receipt_line`, `purchase_invoice`, `purchase_return`.
- `customer`, `sales_order`, `sales_invoice`, `delivery`, `sales_return` linked to stock/animal lifecycle and receivables.
- `employee`, `attendance`, `leave`, `farm_task`, `payroll`, `payroll_line`, `employee_advance`.
- `farm_asset`, `asset_assignment`, `maintenance_record`, `depreciation_run`.

### 23.5 Accounting

- `account`, `accounting_period`, `journal_entry`, `journal_entry_line`, `posting_source`, `cost_allocation`, `budget`, `loan` and `loan_schedule`.
- Posted journals are immutable and balanced. `(tenant_id, source_type, source_id, posting_purpose)` is unique.
- Operational transactions post within the same database transaction or transactional outbox boundary. Retried sources return the existing posting.
- Internal transfers carry cost and never post external revenue/profit. Market valuation stays separate from cost-basis accounting.

### 23.6 Subscription and support access

- `subscription_plan`, `plan_version`, `feature_entitlement`, `subscription`, `subscription_invoice`, `subscription_payment`, `entitlement_snapshot`.
- `support_access_request`, `support_access_grant`, and `support_access_event` record tenant, platform actor, purpose, scope, approver, start, expiry, revocation and every privileged access.
- Expiry/downgrade never cascades to operational data. Platform tables never create an RLS bypass to tenant-private tables.

### 23.7 Required indexes and migration gates

- Tenant plus species/status/date indexes on animal, reproduction, movement, product, procurement, journal, workforce and asset tables.
- Partial unique indexes for active identifiers, exclusive assignments, active pregnancy and stable posting-source IDs.
- RLS and cross-tenant tests for every tenant table, including job payloads, exports and support access.
- Migration fixtures must contain existing poultry, fish and cattle histories. CI verifies identity counts, tags, parentage, stock, milk, ledger and audit before/after migration.
