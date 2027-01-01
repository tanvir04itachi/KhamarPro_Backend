# KhamarPro Backend — Environment and Deployment

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.10 (1 Jan 2027) — `CHROMIUM_PATH` (B31) (1.9 (31 Dec 2026) — `PUSH_PROVIDER` (B27) (1.8 (30 Dec 2026) — §1.1 installing Memurai from an administrator terminal (B22) (1.7 (29 Dec 2026) — `MIN_APP_VERSION` (B18) (1.6 (29 Dec 2026) — the `s3` storage driver comes with hosting (B17) (1.5 (28 Dec 2026) — `db:seed` as built in B13 (1.4 (26 Dec 2026) — **no Docker**: native PostgreSQL 18 + Memurai, `npm run db:setup`, integration tests on throwaway local databases; the hosted prototype mode (`APP_ENV=prototype`, `OTP_MODE`, Supabase storage settings) is removed from the code and kept only as part of the deferred hosting plan (1.3, 26 Dec 2026: **local build only**: no hosting, no deploy; GitHub stores the full source and runs no workflows (`GitWorkflow.md` A0). §1–§3 apply now; §4–§10 are deferred until hosting starts; 1.2, 21 Dec 2026: deploy-only repo; 1.1, 12 Dec 2026: free-tier prototype))))))) |
| Source | SRS §2.4, §6.2, NFR-MNT-02/03, §10.2 |
| Environments now | `local` (your machine: native PostgreSQL 18 and Memurai, no Docker) and `test` (local check run; integration tests use throwaway databases on the same PostgreSQL). There is no hosted environment. |
| Deferred | `prototype` (Render + Supabase, free; its code is not in the repo now and is added when hosting starts) and `staging` / `production` (paid). Plans kept in §4–§10 and `../FreeTierDeployment.md`. `APP_ENV` accepts `local`, `test` and `production` (the launch target, validated strictly). |

> **Current delivery mode (since 26 Dec 2026): local build, no hosting.** The backend, the web portal and the Android app are built, run and tested on the developer's machine. Nothing is deployed: no Render, Supabase, Vercel, UptimeRobot, Firebase App Distribution or Google Play. GitHub stores the complete source code and runs no GitHub Actions. Do not create hosting accounts, deploy hooks, GitHub secrets or deploy workflows until the owner decides to start hosting; then this document's deferred sections and `../FreeTierDeployment.md` become the plan.

---

## 1. Local Development

### 1.1 Prerequisites
Node 22 (`.nvmrc`, includes npm 10), Git, `openssl` (JWT keys), and two native Windows services (no Docker):

- **PostgreSQL 18** (EDB installer, service `postgresql-x64-18`, port 5432). Remember the superuser (`postgres`) password chosen during installation; it goes in `DATABASE_ADMIN_URL`.
- **Memurai Developer** (free, Redis-compatible, service on port 6379). Redis holds nothing durable (`job_outbox`, `idempotency_key` and `cron_run` live in PostgreSQL), so a Memurai restart loses nothing. Install it from a terminal opened **as administrator**: `winget install --id Memurai.MemuraiDeveloper --exact`. From a normal terminal version 4.1.2 can stop with error 1603 although the administrator prompt was confirmed. Keep its setting `maxmemory-policy noeviction` (the default); BullMQ needs it.

Optional: `gitleaks` (secret scan in the local check run).

### 1.2 First run
```bash
git clone git@github.com:<you>/khamarpro-backend.git
cd khamarpro-backend
npm install
cp .env.example .env                     # set DATABASE_ADMIN_URL to the postgres superuser password
./scripts/gen-jwt-keys.sh                # writes keys/jwt-private.pem, keys/jwt-public.pem (gitignored)
npm run db:setup                         # once: roles khamar_owner + khamar_app, database, extensions
npm run db:migrate                       # prisma migrate deploy (as the DB owner role)
npm run db:seed                          # catalog placeholders (local only; plans and a demo tenant join later)
npm run start:dev                        # api + worker + scheduler in one process on http://localhost:3000
```
Swagger UI: `http://localhost:3000/docs`.
Dev login: OTP is printed in the log when `SMS_PROVIDER=fake`; with `OTP_DEV_FIXED=true` (local only) the code is always `123456`.

To run the processes separately (as a future production setup would): `PROCESS_ROLES=api npm run start:dev` and `PROCESS_ROLES=worker,scheduler npm run start:dev` in two terminals.

### 1.3 Local services and `npm run db:setup`

| Service | What | Port | Notes |
|---|---|---|---|
| PostgreSQL 18 | Native Windows service | 5432 | `npm run db:setup` (`scripts/db-setup.ts`) connects as the superuser in `DATABASE_ADMIN_URL` and creates, if missing: `khamar_owner` (owns the database, runs migrations; `CREATEROLE`, `CREATEDB` for Prisma's shadow database), `khamar_app` (`LOGIN NOBYPASSRLS`), the database named in `DATABASE_URL`, the extensions `pgcrypto`, `citext`, `pg_trgm`, `btree_gist`, and `public` schema ownership. Passwords come from `DATABASE_MIGRATION_URL` and `DATABASE_URL`. Safe to run again; refuses non-local hosts. Keep migrations portable to a managed PostgreSQL (no superuser-only SQL, no `pg_partman`) so hosting can be added later without rewrites |
| Memurai | Native Windows service, Redis 7 compatible | 6379 | `REDIS_URL=redis://localhost:6379/0` |

Files are stored on disk under `./.storage/` (`STORAGE_DRIVER=local`); no MinIO needed. Email is logged (`EMAIL_PROVIDER=log`).

### 1.4 Reaching the local API from the web and Android apps

| Client | API address |
|---|---|
| Web portal (`npm run dev`, port 3001) | Next.js rewrites `/api/*` to `API_ORIGIN=http://localhost:3000` (`../Frontend/EnvironmentAndDeployment.md` §1) |
| Android emulator | `http://10.0.2.2:3000` |
| Physical Android phone on the same Wi-Fi | `http://<your PC's LAN IP>:3000` (allow port 3000 in the Windows firewall for private networks); cleartext HTTP is allowed only in the `dev` app variant |

Add the web origin to `CORS_ORIGINS` only if something calls the API directly instead of through the rewrite.

### 1.5 package.json scripts

| Script | Command |
|---|---|
| `start:dev` | `nest start --watch` (roles from `PROCESS_ROLES`, default all) |
| `build` | `nest build` |
| `start:prod` | `node --max-old-space-size=400 dist/main.js` (run the built app locally) |
| `lint` / `format` | ESLint / Prettier |
| `typecheck` | `tsc --noEmit` |
| `test:unit` / `test:int` / `test:e2e` / `test:rls` | Jest projects |
| `db:setup` | `tsx scripts/db-setup.ts` (one-time roles, database and extensions; §1.3) |
| `db:migrate` | `prisma migrate deploy` |
| `db:migrate:dev` | `prisma migrate dev` |
| `db:seed` | `tsx prisma/seed/index.ts` (catalog; local only, safe to run again) |
| `db:reset` | drop + migrate + seed (local only; refuses unless `APP_ENV=local`) |
| `openapi:export` | export `openapi.json` for the web and mobile type generators |
| `boot:check` | `bash scripts/boot-check.sh` |

---

## 2. Environment Variables

Validated at boot by `src/config/env.schema.ts`; the process exits with a clear message on missing/invalid values or forbidden combinations (e.g. `OTP_DEV_FIXED=true` outside `local`). The **Local** column is what you use now. The **Hosted (deferred)** column is kept for when hosting starts; nothing in it needs to be set up today. With `APP_ENV=production` the schema refuses unsafe values: `SMS_PROVIDER=fake`, `STORAGE_DRIVER=local`, `PAYMENTS_MODE=fake`, `EXPOSE_OPENAPI=true`, and a `CRON_SECRET` or `OTP_PEPPER` shorter than 16 characters.

| Variable | Local | Hosted prototype (deferred) | Notes |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | |
| `APP_ENV` | `local` | `production` at launch | `local` \| `test` \| `production`. `prototype` (tester codes, SMS off) is part of the deferred hosting plan and is refused by the current code |
| `PORT` | `3000` | set by the host | |
| `PROCESS_ROLES` | `api,worker,scheduler` | `api,worker,scheduler` | |
| `CRON_MODE` | `in-process` | `in-process` | Locally the in-process timer is enough; no external tick |
| `CRON_SECRET` | any | secret | Header `X-Cron-Secret` for `/internal/cron/tick` |
| `PUBLIC_API_URL` | `http://localhost:3000` | `https://<api>.onrender.com` | |
| `WEB_APP_URL` | `http://localhost:3001` | `https://<web>.vercel.app` | Links in notifications |
| `CORS_ORIGINS` | `http://localhost:3001` | `https://<web>.vercel.app` | Browser traffic normally arrives same-origin through the Next.js rewrite |
| `TRUST_PROXY` | `false` | `true` | |
| `DATABASE_URL` | `postgresql://khamar_app:…@localhost:5432/khamarpro` | Supabase transaction pooler, user `khamar_app.<ref>` | App role (NOBYPASSRLS) |
| `DATABASE_MIGRATION_URL` | `postgresql://khamar_owner:…@localhost:5432/khamarpro` | Supabase session pooler | Prisma `directUrl`; migrations only |
| `DATABASE_ADMIN_URL` | `postgresql://postgres:…@localhost:5432/postgres` | — | Local superuser. Read only by `npm run db:setup` and the integration tests, never by the app |
| `DATABASE_REPLICA_URL` | — | — | Unset → reports use the primary |
| `REDIS_URL` | `redis://localhost:6379/0` | host's Redis URL | |
| `STORAGE_DRIVER` | `local` | `s3` | `local` \| `s3`; `local` is refused in production. The `s3` driver is not in the code yet (B17): it needs an account and settings that come with hosting, and the process does not start with it. A `supabase` driver belongs to the deferred prototype plan |
| `STORAGE_LOCAL_DIR` | `./.storage` | — | |
| `STORAGE_BUCKET_MEDIA` / `STORAGE_BUCKET_EXPORTS` | `media` / `exports` | same | Folder names under `./.storage/` locally |
| `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY` | from `keys/` | host secret env (PEM, `\n` escaped) | RS256 |
| `JWT_KID` | `local` | `2026-12` | |
| `ACCESS_TOKEN_TTL_SEC` | `900` | `900` | NFR-SEC-03 |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | `30` | |
| `OTP_TTL_SEC` | `300` | `300` | NFR-SEC-01 |
| `OTP_PEPPER` | any | secret | |
| `OTP_DEV_FIXED` | `true` | `false` (enforced) | Allowed only when `APP_ENV=local` |
| `SMS_PROVIDER` | `fake` | `sslwireless` \| `alphasms` at launch | `fake` is refused in production |
| `SMS_ALERTS_ENABLED` | `false` | `false` | |
| `SMS_API_KEY` / `SMS_SENDER_ID` | — | — | Launch only (masked sender, BTRC) |
| `VOICE_OTP_PROVIDER` | — | — | Launch only (FR-USR-08) |
| `EMAIL_PROVIDER` | `log` | `log` | |
| `PUSH_PROVIDER` | `fake` (prints to the log) | `fcm` \| `log` | `fake` is refused in production (B27) |
| `FCM_PROJECT_ID` / `FCM_SERVICE_ACCOUNT_JSON` | only with `PUSH_PROVIDER=fcm`; the key file as one line of JSON | Firebase project | Free |
| `PAYMENTS_MODE` | `fake` | `sandbox` | Gateway callbacks need a public URL, so local work uses the `fake` provider; `live` at launch |
| `BKASH_*` / `SSLCZ_*` / `NAGAD_*` | — | sandbox values | Optional; `fake` used if unset |
| `WEATHER_PROVIDER` | `openmeteo` | `openmeteo` | No key; works from a local machine |
| `PDF_RENDERER` | `client` | `client` | `chromium` at launch |
| `CHROMIUM_PATH` | — | — | Only with `chromium`: the browser to use. Empty: the one installed with `npx playwright-core install chromium` (B31) |
| `SENTRY_DSN` | — | Sentry project | Not needed locally |
| `OTEL_ENABLED` | `false` | `false` | |
| `LOG_LEVEL` | `debug` | `info` | |
| `EXPOSE_OPENAPI` | `true` | `false` (enforced in production) | Web/mobile type generation |
| `ADMIN_IP_ALLOWLIST` | — | — | Admin relies on MFA |
| `COMPANY_BIN` / `COMPANY_VAT_PCT` | placeholder | placeholder | FR-BIL-06 |
| `TZ` | `UTC` | `UTC` | Always UTC on servers |

**Deferred with hosting, not in the code now:** `APP_ENV=prototype`, `OTP_MODE` (`sms` \| `tester-codes`), the prototype tester codes, `STORAGE_DRIVER=supabase` with `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`, `STORAGE_BUCKET_DOWNLOADS` and `RENDER_GIT_COMMIT`. They come back, with their validation rules, when the owner starts hosting (`../FreeTierDeployment.md` §5–§6).

---

## 3. Environments

| Env | Status | Purpose | Where | Data | Integrations |
|---|---|---|---|---|---|
| local | **Active** | Development, demos, full-stack testing with the web and Android apps | Your machine (native PostgreSQL 18 + Memurai) | Seed + demo data only | Fakes; Open-Meteo; FCM optional |
| test (local check run) | **Active** | Automated tests before every PR | Your machine; integration tests create and drop throwaway databases on the local PostgreSQL (`GitWorkflow.md` A4) | Ephemeral | Fakes |
| prototype | Deferred | Hosted demos and tester pilots (prototype mode is added to the code when hosting starts) | Render Free + Supabase Free (Singapore) | Test data and consenting volunteers only | FCM, Open-Meteo, payment sandboxes; no SMS |
| staging / production | Deferred (launch) | Paid hosting | §10 | Real data | Live providers |

Milestone demos (M1–M4, checkpoints) run on the local stack. Never put real farmer data on a developer machine.

---

## 4. Render Service (deferred: hosted prototype)

Not set up now. Kept as the plan for when hosting starts.

| Setting | Value |
|---|---|
| Type / plan | Web Service, **Free**, region Singapore |
| Runtime | Node |
| Build command | `npm ci --include=dev && npm run build:shared && npx prisma generate && npm run build` (`--include=dev` is needed because Render sets `NODE_ENV=production`, which would skip the Nest CLI, Prisma CLI and tsup) |
| Start command | `npm run start:prod` |
| Health check path | `/api/v1/health` (returns 200 after `SELECT 1` on the DB and a Redis `PING`) |
| Auto-deploy | Off — migrations run first, then the deploy hook |
| Instance count | 1 (free) |

**PDFs (applies locally too).** With `PDF_RENDERER=client`, every document endpoint (`/sales/{id}/memo.pdf`, invoices, reports with `format: PDF`, etc.) is also served as `.html` — a print-ready A4 page with the Noto Sans Bengali web font. The `.pdf` path returns `501 PDF_RENDERER_DISABLED`. Web prints the HTML; mobile converts it on the device (`expo-print`).

The launch runtime images (NFR-MNT-03: a container image for the API and one for the worker with Chromium) are written at launch; nothing uses containers now.

---

## 5. Pipelines

**Now:** GitHub runs no workflows. Lint, format, typecheck, tests (shared, unit, integration + RLS, e2e), build, boot check, OpenAPI export, `npm audit` and gitleaks are the local check run before every PR (`GitWorkflow.md` A4, `TestingStrategy.md` §9). Migrations are applied locally with `npm run db:migrate`. Shared releases run locally (`../SharedPackage.md` §4). GitHub Releases for `v*.*.*` tags may be created with `gh release create` (source archive only).

**Deferred (when hosting starts):**

| Workflow (GitHub Actions) | Trigger | Steps |
|---|---|---|
| `deploy-prototype.yml` | push to `develop` | Build check → `npx prisma migrate deploy` with `DATABASE_MIGRATION_URL` → `curl -X POST $RENDER_DEPLOY_HOOK` → poll `/api/v1/health` until the new `version` appears → smoke tests |
| `cron-tick.yml` | hourly + manual | `curl -X POST -H "X-Cron-Secret: $CRON_SECRET" $API_BASE_URL/api/v1/internal/cron/tick` |
| `deploy-production.yml` (launch) | tag `v*.*.*` on `main` | Production deploy (§10) |

### Migration safety (applies now)
- Expand/contract: new columns nullable/defaulted; code handles both shapes; contract in a later change.
- Long index builds use `CREATE INDEX CONCURRENTLY` in a separate non-transactional migration.
- Migrations stay portable to a managed PostgreSQL such as Supabase: no superuser-only statements, no `pg_partman`, roles created with `IF NOT EXISTS` guards.
- Local rollback: forward-fix migration, or `npm run db:reset` (local data only).

---

## 6. Observability

| Signal | Now (local) | Deferred (hosted) |
|---|---|---|
| Logs | Pino pretty output in the terminal | Host log stream |
| Errors | Terminal logs and test failures | Sentry Developer |
| Uptime | — | UptimeRobot on `/api/v1/health` |
| Queues | Bull Board at `/admin/queues` (super admin + MFA) | same |
| Usage | Admin endpoint `GET /admin/system/usage`: DB size, storage bytes per bucket, Redis memory, queue depths, last cron runs | same, compared with free-plan limits |

---

## 7. Backups

**Now:** local data is disposable demo and test data; it is rebuilt with `npm run db:reset`. No backup job is needed. The source code is backed up by pushing to GitHub.

**Deferred (hosted prototype):** weekly encrypted `pg_dump` with a backup script written when hosting starts (`../FreeTierDeployment.md` §9); Redis rebuilt from `job_outbox`; restore drill monthly into a scratch database on the local PostgreSQL; runbooks in `docs/runbooks/` (db-restore.md, supabase-paused.md, render-down.md, free-limit-reached.md).

---

## 8. Checklists

### 8.1 Local milestone checklist (now)
- [ ] Local check run passed on the commit (`GitWorkflow.md` A4); local changelog updated
- [ ] Migrations reviewed (expand/contract safe; portable to managed PostgreSQL)
- [ ] `npm run db:reset` + seed works on a clean database
- [ ] Web and Android apps run against the local API for the milestone's flows
- [ ] Mobile minimum version (`MIN_APP_VERSION`, shown by `/sync/status` and `/sync/pull`; default 1.0.0) unchanged or intentionally bumped
- [ ] Docs synced to web and mobile repos (APIEndpoint, SyncProtocol, DomainModel, SharedPackage)
- [ ] Pushed to GitHub (`develop`), no secrets in the diff

### 8.2 Hosted prototype checklist (deferred)
- [ ] `deploy-prototype` succeeded; smoke tests passed
- [ ] Free-limit usage checked (`/admin/system/usage`): DB < 350 MB, storage < 700 MB
- [ ] Sentry clean for 30 min after deploy

---

## 9. Secrets

- **Now:** secrets live only on your machine: `.env` and the gitignored `keys/` folder (JWT keys, generated passwords). Both are listed in `.gitignore` and are never pushed. There are no GitHub secrets and no hosting secrets.
- Never in the repo, never in `NEXT_PUBLIC_*` or mobile `env/*.json` (except public values such as the API URL).
- Provider tokens created earlier for hosting (Render, Supabase, UptimeRobot) are not needed while hosting is deferred: revoke or rotate them, because they were shared in a chat.
- When hosting starts: Render environment, GitHub Actions secrets (migrations, deploy hook, cron tick) and a password manager, as in `../FreeTierDeployment.md` §5.

---

## 10. Production Topology (at launch — paid, deferred)

Kept as the target so code doesn't paint itself into a corner. Nothing here is set up now.

| Component | Spec (start) | Scale rule |
|---|---|---|
| api | 2 × (1 vCPU, 1 GB) | CPU > 60% or p95 > 400 ms → +1 |
| worker | 1–2 × (1 vCPU, 2 GB) with Chromium (`PDF_RENDERER=chromium`) | queue depth |
| scheduler | 1 small instance, or `PROCESS_ROLES` on one worker | fixed |
| PostgreSQL | Managed (e.g. Supabase Pro), daily backups + PITR 14 days | Vertical, then read replica (`DATABASE_REPLICA_URL`) |
| Redis | Paid tier with persistence | |
| Object storage | Supabase Storage paid tier or S3/R2 (`STORAGE_DRIVER=s3`) | |
| Monthly partitions | Add `pg_partman` partitioning for `daily_record*`, `audit_log`, `analytics_event`, `water_reading` when tables pass ~5 M rows | |
| Domains | `api.`, `app.`, `admin.` on a custom domain; TLS 1.2+ | |
| Region | Decided after legal review (Open Question 14) | |

Migration path and order of purchases: `../FreeTierDeployment.md` §11.
