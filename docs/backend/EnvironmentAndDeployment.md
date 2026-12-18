# KhamarPro Backend — Environment and Deployment

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.1 (12 Dec 2026) — free-tier prototype |
| Source | SRS §2.4, §6.2, NFR-MNT-02/03, §10.2 |
| Environments | `local`, `test` (CI), `prototype` (Render + Supabase, free). `staging` / `production` are added at launch (§10). |
| Read first | `../FreeTierDeployment.md` — services, limits, and the no-paid-services rule |

---

## 1. Local Development

### 1.1 Prerequisites
Node 22 (`.nvmrc`, includes npm 10), Docker Desktop (free for personal use and small businesses), `openssl` (JWT keys).

### 1.2 First run
```bash
git clone git@github.com:<you>/khamarpro-backend.git
cd khamarpro-backend
npm install
cp .env.example .env
./scripts/gen-jwt-keys.sh                # writes keys/jwt-private.pem, keys/jwt-public.pem (gitignored)
docker compose up -d postgres redis
npm run db:migrate                       # prisma migrate deploy (as the DB owner role)
npm run db:seed                          # catalog + placeholder plans + dev demo tenant + prototype tester
npm run start:dev                        # api + worker + scheduler in one process on http://localhost:3000
```
Swagger UI: `http://localhost:3000/docs` (local and prototype only).
Dev login: OTP is printed in the log when `SMS_PROVIDER=fake`; with `OTP_DEV_FIXED=true` (local only) the code is always `123456`.

To run the processes separately (as production will): `PROCESS_ROLES=api npm run start:dev` and `PROCESS_ROLES=worker,scheduler npm run start:dev` in two terminals.

### 1.3 docker-compose services

| Service | Image | Port | Notes |
|---|---|---|---|
| postgres | `postgres:<same major as Supabase project>-alpine` (e.g. `postgres:17-alpine`) + init script creating `khamar_owner` and extensions | 5432 | Keep the major version equal to Supabase's |
| redis | `redis:7-alpine` (or `valkey/valkey:8-alpine`) | 6379 | Render Key Value is Valkey/Redis-compatible |

Files are stored on disk under `./.storage/` (`STORAGE_DRIVER=local`); no MinIO needed. Email is logged (`EMAIL_PROVIDER=log`).

### 1.4 package.json scripts

| Script | Command |
|---|---|
| `start:dev` | `nest start --watch` (roles from `PROCESS_ROLES`, default all) |
| `build` | `nest build` |
| `start:prod` | `node --max-old-space-size=400 dist/main.js` |
| `lint` / `format` | ESLint / Prettier |
| `typecheck` | `tsc --noEmit` |
| `test:unit` / `test:int` / `test:e2e` / `test:rls` | Jest projects |
| `db:migrate` | `prisma migrate deploy` |
| `db:migrate:dev` | `prisma migrate dev` |
| `db:seed` | `tsx prisma/seed/index.ts` |
| `db:reset` | drop + migrate + seed (local only; refuses unless `APP_ENV=local`) |
| `openapi:export` | `tsx scripts/export-openapi.ts` |

---

## 2. Environment Variables

Validated at boot by `src/config/env.schema.ts`; the process exits with a clear message on missing/invalid values or forbidden combinations (e.g. `OTP_DEV_FIXED=true` outside `local`).

| Variable | Local | Prototype (Render) | Notes |
|---|---|---|---|
| `NODE_ENV` | `development` | `production` | |
| `APP_ENV` | `local` | `prototype` | Later: `staging`, `production` |
| `PORT` | `3000` | set by Render | |
| `PROCESS_ROLES` | `api,worker,scheduler` | `api,worker,scheduler` | Split at launch |
| `CRON_MODE` | `in-process` | `in-process` | Plus external tick (§5) |
| `CRON_SECRET` | any | secret | Header `X-Cron-Secret` for `/internal/cron/tick` |
| `PUBLIC_API_URL` | `http://localhost:3000` | `https://<api>.onrender.com` | |
| `WEB_APP_URL` | `http://localhost:3001` | `https://<web>.vercel.app` | Links in notifications |
| `CORS_ORIGINS` | `http://localhost:3001` | `https://<web>.vercel.app` | Browser traffic normally arrives same-origin through the Vercel rewrite; CORS only for direct calls |
| `TRUST_PROXY` | `false` | `true` | Read client IP from `X-Forwarded-For` (Render, Vercel) |
| `DATABASE_URL` | `postgresql://khamar_app:…@localhost:5432/khamarpro` | `postgresql://khamar_app.<ref>:…@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5` | App role (NOBYPASSRLS), transaction pooler |
| `DATABASE_MIGRATION_URL` | `postgresql://khamar_owner:…@localhost:5432/khamarpro` | `postgresql://postgres.<ref>:…@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres` | Session pooler; Prisma `directUrl`; migrations only (GitHub Actions, not Render) |
| `DATABASE_REPLICA_URL` | — | — | Unset → reports use the primary |
| `REDIS_URL` | `redis://localhost:6379/0` | Render Key Value internal URL | |
| `STORAGE_DRIVER` | `local` | `supabase` | `s3` later |
| `STORAGE_LOCAL_DIR` | `./.storage` | — | |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | — | from Supabase | **Server only.** Storage access |
| `STORAGE_BUCKET_MEDIA` / `STORAGE_BUCKET_EXPORTS` / `STORAGE_BUCKET_DOWNLOADS` | `media` / `exports` / `downloads` | same | |
| `JWT_PRIVATE_KEY` / `JWT_PUBLIC_KEY` | from `keys/` | Render secret env (PEM, `\n` escaped) | RS256 |
| `JWT_KID` | `local` | `2026-12` | |
| `ACCESS_TOKEN_TTL_SEC` | `900` | `900` | NFR-SEC-03 |
| `REFRESH_TOKEN_TTL_DAYS` | `30` | `30` | |
| `OTP_MODE` | `sms` | `tester-codes` | `../FreeTierDeployment.md` §6 |
| `OTP_TTL_SEC` | `300` | `300` | NFR-SEC-01 |
| `OTP_PEPPER` | any | secret | |
| `OTP_DEV_FIXED` | `true` | `false` (enforced) | |
| `SMS_PROVIDER` | `fake` | `log` | `sslwireless` \| `alphasms` later |
| `SMS_ALERTS_ENABLED` | `false` | `false` | |
| `SMS_API_KEY` / `SMS_SENDER_ID` | — | — | Launch only (masked sender, BTRC) |
| `VOICE_OTP_PROVIDER` | — | — | Launch only (FR-USR-08) |
| `EMAIL_PROVIDER` | `log` | `log` | |
| `FCM_PROJECT_ID` / `FCM_SERVICE_ACCOUNT_JSON` | optional | Firebase `khamarpro-proto` | Free |
| `PAYMENTS_MODE` | `fake` | `sandbox` | `live` at launch |
| `BKASH_APP_KEY` / `BKASH_APP_SECRET` / `BKASH_USERNAME` / `BKASH_PASSWORD` / `BKASH_BASE_URL` | — | bKash sandbox | Optional; `fake` used if unset |
| `SSLCZ_STORE_ID` / `SSLCZ_STORE_PASSWORD` / `SSLCZ_SANDBOX` | — | sandbox store, `true` | Optional |
| `NAGAD_*` | — | — | Launch only |
| `WEATHER_PROVIDER` | `openmeteo` | `openmeteo` | No key; non-commercial terms |
| `PDF_RENDERER` | `client` | `client` | `chromium` at launch (§4) |
| `SENTRY_DSN` | — | Sentry Developer project | |
| `OTEL_ENABLED` | `false` | `false` | |
| `LOG_LEVEL` | `debug` | `info` | |
| `EXPOSE_OPENAPI` | `true` | `true` | Web/mobile type generation; `false` in production |
| `ADMIN_IP_ALLOWLIST` | — | — | Not usable behind the Vercel proxy; admin relies on MFA |
| `COMPANY_BIN` / `COMPANY_VAT_PCT` | placeholder | placeholder | FR-BIL-06 |
| `TZ` | `UTC` | `UTC` | Always UTC on servers |

---

## 3. Environments

| Env | Purpose | Hosting | Data | Integrations | Deploy trigger |
|---|---|---|---|---|---|
| local | Development | Your machine + Docker | Seed + demo | Fakes | — |
| test (CI) | Automated tests | GitHub Actions runner + Testcontainers | Ephemeral | Fakes | Every PR |
| prototype | Demos, tester pilots, web/mobile integration | Render Free + Supabase Free (Singapore) | Test data and consenting volunteers only | FCM, Open-Meteo, payment sandboxes; no SMS | Merge to `develop` |

---

## 4. Render Service (prototype)

| Setting | Value |
|---|---|
| Type / plan | Web Service, **Free**, region Singapore |
| Runtime | Node (no Docker needed) |
| Build command | `npm ci && npm run build:shared && npx prisma generate && npm run build` (the shared package is built first from `packages/shared`) |
| Start command | `npm run start:prod` |
| Health check path | `/api/v1/health` (returns 200 after `SELECT 1` on the DB and a Redis `PING`) |
| Auto-deploy | Off — GitHub Actions runs migrations, then calls the deploy hook |
| Instance count | 1 (free) |

`GET /api/v1/health` is public, cheap and unauthenticated; it is also what UptimeRobot pings every 5 min to keep the service and the Supabase project awake.

**PDFs.** With `PDF_RENDERER=client`, every document endpoint (`/sales/{id}/memo.pdf`, invoices, reports with `format: PDF`, etc.) is also served as `.html` — a print-ready A4 page with the Noto Sans Bengali web font. The `.pdf` path returns `501 PDF_RENDERER_DISABLED`. Web prints the HTML; mobile converts it on the device (`expo-print`). Headless Chromium does not fit in 512 MB with the API running.

The production Docker images (`docker/Dockerfile`, `docker/Dockerfile.worker` with Chromium) stay in the repo for launch; they are not built in the prototype pipeline.

---

## 5. CI/CD Pipelines (GitHub Actions)

| Workflow | Trigger | Steps |
|---|---|---|
| `ci.yml` | PR to `develop`/`main`, push | Lint, typecheck, unit, integration (Testcontainers), e2e, RLS suite, OpenAPI diff, docs check |
| `security.yml` | PR + weekly | `npm audit --omit=dev`, CodeQL (free for public repos; skip if private and unavailable), gitleaks |
| `deploy-prototype.yml` | push to `develop` | `npm ci` → `npx prisma migrate deploy` with `DATABASE_MIGRATION_URL` → `curl -X POST $RENDER_DEPLOY_HOOK` → poll `/api/v1/health` until the new `version` (git SHA) appears (max 10 min) → smoke tests (`/health`, tester-code login with the CI tester, create + delete a batch in the CI tenant) |
| `cron-tick.yml` | `schedule: '7 * * * *'` (hourly) + manual | `curl -X POST -H "X-Cron-Secret: $CRON_SECRET" $API_BASE_URL/api/v1/internal/cron/tick` |
| `backup.yml` | `schedule: '0 21 * * 6'` (Sun 03:00 Dhaka) + manual | `pg_dump` → `age` encrypt → artifact (30 days) — see `../FreeTierDeployment.md` §9 |
| `release.yml` | tag `v*.*.*` on `main` | GitHub Release with changelog (no separate deployment in the prototype phase) |
| `shared-release.yml` | manual (`workflow_dispatch`) | Test + build `packages/shared` → push tag `shared-vX.Y.Z` holding only the built package, for web and mobile to install (`../SharedPackage.md` §4) |

### Migration safety
- Migrations run in Actions **before** the deploy hook; Render never runs migrations.
- Expand/contract: new columns nullable/defaulted; code handles both shapes; contract in a later release.
- Long index builds use `CREATE INDEX CONCURRENTLY` in a separate non-transactional migration.
- Migrations must stay compatible with Supabase: no superuser-only statements, no `pg_partman`, roles created with `IF NOT EXISTS` guards.

### Rollback
- App: Render dashboard → previous deploy → "Rollback" (code only).
- DB: forward-fix migration. For data corruption, restore the latest weekly dump into a fresh Supabase project and switch `DATABASE_URL` (data since the dump is lost — accepted for the prototype).

---

## 6. Observability (free)

| Signal | Tool |
|---|---|
| Logs | Pino JSON → Render log stream (short retention; search in dashboard) |
| Errors | Sentry Developer (release = git SHA) |
| Uptime | UptimeRobot on `/api/v1/health` (email alert on down) |
| Queues | Bull Board at `/admin/queues` (super admin + MFA) |
| Usage vs free limits | Admin endpoint `GET /admin/system/usage`: DB size, storage bytes per bucket, Redis memory, queue depths, last cron runs |

---

## 7. Backups and DR (prototype)

| Item | Policy |
|---|---|
| Postgres | Weekly encrypted `pg_dump` in GitHub Actions (30-day artifact retention) |
| Redis | Not backed up; reconstructed from `job_outbox` |
| Supabase Storage | Not backed up |
| Restore drill | Monthly into local Docker; record time taken |
| Runbooks | `docs/runbooks/` — db-restore.md, supabase-paused.md, render-down.md, free-limit-reached.md |

NFR-AVL-01/03/04 are knowingly not met in the prototype (`../FreeTierDeployment.md` §4).

---

## 8. Prototype Release Checklist

- [ ] CI green on the commit; changelog updated
- [ ] Migrations reviewed (expand/contract safe; Supabase-compatible)
- [ ] `deploy-prototype` succeeded; smoke tests passed
- [ ] Mobile minimum version (`/sync/status.minAppVersion`) unchanged or intentionally bumped
- [ ] Free-limit usage checked (`/admin/system/usage`): DB < 350 MB, storage < 700 MB
- [ ] Sentry clean for 30 min after deploy
- [ ] Docs synced to web and mobile repos (APIEndpoint, SyncProtocol, DomainModel, FreeTierDeployment)

---

## 9. Secrets

- Stored in Render environment (API), GitHub Actions secrets (CI/migrations/backups), and your password manager (originals).
- Never in the repo, never in `NEXT_PUBLIC_*` or mobile `env/*.json` (except public values such as the API URL and Sentry DSN).
- The Supabase service-role key and DB passwords are server-only. Rotate them if they ever appear in a log, screenshot or commit.

---

## 10. Production Topology (at launch — paid)

Kept as the target so code doesn't paint itself into a corner. Nothing here is set up during the prototype.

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
