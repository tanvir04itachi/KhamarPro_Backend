# KhamarPro — Free-Tier Prototype Deployment

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.3 (26 Dec 2026) — no Docker; prototype mode (`APP_ENV=prototype`, `OTP_MODE`, tester codes, Supabase storage settings) removed from the code and kept here as the plan; backups use the native `pg_dump` (1.2, 26 Dec 2026: **deferred**: the project is built and run locally; no hosting is set up and GitHub only stores the source (1.1, 21 Dec 2026: backend checks and backup run locally; Render build command installs dev dependencies; 1.0, 12 Dec 2026) |
| Status | **Deferred — not in use.** Kept as the hosting plan for when the owner decides to deploy. Do not create hosting accounts, secrets or deploy workflows from this document until then. |
| Applies to | Backend, web portal, mobile app (when hosting starts) |
| Rule | **The prototype must not need any paid service.** Every hosted piece runs on a free plan. Do not add a dependency that needs a credit card or a paid plan without changing this document first. |
| Hosting | Vercel (web) · Render (API + Redis) · Supabase (PostgreSQL + file storage) · Firebase (push + test distribution) |
| Canonical copy | `khamarpro-backend/docs/FreeTierDeployment.md` (copied to web and mobile repos) |

Free-tier limits change. The numbers below were correct when written; check each provider's pricing page before relying on them.

> **Current delivery mode (since 26 Dec 2026): local build, no hosting.** The backend, the web portal and the Android app are built, run and tested on the developer's machine (`Backend/EnvironmentAndDeployment.md` §1, `Frontend/EnvironmentAndDeployment.md` §1, `MobileApp/BuildReleaseAndDistribution.md` §1). GitHub stores the full source code and runs no GitHub Actions. Nothing in §1, §2, §5, §7, §8, §9 or §11 is set up now.
>
> **What still applies while building locally:**
> - The **no-paid-services rule**: do not add a dependency that needs a paid plan or a credit card.
> - The **code switches** in §3 (`PROCESS_ROLES`, `CRON_MODE=in-process`, `PDF_RENDERER=client`, `STORAGE_DRIVER=local`, `PAYMENTS_MODE=fake`, `SMS_PROVIDER=fake`), so the same code can be hosted later without changes.
> - **Prototype mode is not in the code now.** `APP_ENV=prototype`, `OTP_MODE=tester-codes`, the tester codes (§6), `STORAGE_DRIVER=supabase` and its settings are added back, with their validation rules, when hosting starts. Locally the OTP comes from the fake SMS provider.
> - The **memory and size budgets** in §10 (512 MB RAM, small Redis, small payloads) still guide the code, so hosting on a free plan stays possible.
> - "The prototype" in the build plans means the app running on the local stack until hosting starts.

---

## 1. Target Setup

```
   Android app (Expo RN)                       Browser
          │                                       │
          │ HTTPS                                 │ HTTPS (same origin)
          │                                       ▼
          │                     ┌──────────────────────────────────┐
          │                     │ Vercel — Hobby (free)            │
          │                     │ Next.js web portal               │
          │                     │ <web>.vercel.app                 │
          │                     │ rewrite /api/* ──────────────┐   │
          │                     └──────────────────────────────┼───┘
          ▼                                                    ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │ Render — Free web service (512 MB RAM, Singapore)                 │
   │ <api>.onrender.com  — one Node process: api + worker + scheduler  │
   └──────┬──────────────────────┬──────────────────────┬──────────────┘
          │ Prisma (pooler)      │ BullMQ               │ Storage API
          ▼                      ▼                      ▼
   ┌──────────────────┐   ┌──────────────────┐   ┌──────────────────────┐
   │ Supabase — Free  │   │ Render Key Value │   │ Supabase Storage     │
   │ PostgreSQL       │   │ Free (25 MB,     │   │ (1 GB, private       │
   │ (500 MB, RLS)    │   │ no persistence)  │   │  buckets)            │
   └──────────────────┘   └──────────────────┘   └──────────────────────┘

   Outbound (free): Firebase Cloud Messaging · Open-Meteo weather · bKash / SSLCommerz sandboxes
   Watchers (free): UptimeRobot pings /health every 5 min · GitHub Actions (backend: build check, migrations, deploy, hourly cron tick; web/mobile: CI) · owner's machine (backend checks, weekly backup)
   Errors (free): Sentry Developer plan
```

---

## 2. Services and Free Plans

| Need | Service (plan) | Free allowance (approx.) | Limits that affect us |
|---|---|---|---|
| Web portal | **Vercel Hobby** | 100 GB bandwidth/month, preview deploy per PR | Non-commercial use only; repo must be under a **personal** GitHub account (Hobby can't deploy private repos owned by a GitHub organization); `*.vercel.app` domain |
| API, worker, scheduler | **Render Free web service** | 512 MB RAM, 0.1 CPU, 750 instance-hours/month | Sleeps after 15 min without requests (wake-up takes ~30–60 s); no pre-deploy command; no background-worker or cron service types on free; no persistent disk |
| Queue / cache | **Render Key Value Free** | 25 MB | No persistence — contents are lost on restart; reachable only from Render services |
| Database | **Supabase Free** | 500 MB database, 2 active projects | Project pauses after 7 days without activity; no restorable backups; direct DB host is IPv6-only → use the pooler host |
| File storage | **Supabase Storage (Free)** | 1 GB storage, 50 MB per file | Shares the 5 GB/month egress allowance with the database |
| Push notifications | **Firebase Cloud Messaging (Spark)** | Free, no message limit | — |
| Test app distribution | **Firebase App Distribution (Spark)** | Free | Testers get an email invite |
| Error tracking | **Sentry Developer** | 1 user, ~5,000 errors/month | One seat only |
| Uptime + keep-awake | **UptimeRobot Free** | 50 monitors, 5-min interval | — |
| Code, CI | **GitHub Free** | Unlimited private repos; 2,000 Actions minutes/month and 500 MB artifact storage for private repos | Public repos get unlimited minutes |
| Weather | **Open-Meteo** | Free, no API key | Free only for **non-commercial** use |
| Payments (testing only) | **bKash sandbox**, **SSLCommerz sandbox**, built-in `fake` provider | Free | No real money moves; Nagad disabled (sandbox needs merchant onboarding) |

Not used in the prototype (they cost money): SMS gateways, voice OTP, Google Play developer account ($25), custom domain, managed Redis with persistence, Kubernetes/ECS, Terraform-managed cloud, Grafana/Prometheus hosting.

---

## 3. What Changes from the Production Design

The architecture docs describe the full production system. The prototype runs the same code with these switches.

| Area | Production design | Prototype (free) | Switch |
|---|---|---|---|
| Processes | Separate `api`, `worker`, `scheduler` | One Render process runs all three | `PROCESS_ROLES=api,worker,scheduler` |
| Scheduler | Cron in a dedicated process | In-process timer every 60 s + GitHub Actions hourly tick to `/internal/cron/tick`; each run is recorded in `cron_run` so missed slots are caught up | `CRON_MODE=in-process` |
| Database | Managed PostgreSQL, PITR, read replica, PgBouncer | Supabase Free via Supavisor pooler; no replica | `DATABASE_REPLICA_URL` unset → reports use primary |
| Partitioning | Monthly partitions with `pg_partman` | Plain tables (data is small); partitioning is a later migration | — |
| Redis | Managed, AOF persistence | Render Key Value Free (no persistence). Safe because jobs are re-driven from the Postgres `job_outbox` | — |
| File storage | S3 / R2 | Supabase Storage, private bucket `media` | `STORAGE_DRIVER=supabase` (`local` in dev, `s3` later) |
| PDFs | Headless Chromium in the worker | **No server-side PDF.** Document endpoints serve print-ready HTML; web prints it, mobile converts it with `expo-print` | `PDF_RENDERER=client` |
| Login OTP | SMS (and voice fallback) | **No SMS.** Testers log in with per-person tester codes managed in the admin console (§6); OTP for other numbers is only written to the log | `OTP_MODE=tester-codes`, `SMS_PROVIDER=log` |
| Alerts | Push + SMS + in-app | Push + in-app only | `SMS_ALERTS_ENABLED=false` |
| Inbound SMS (R1.0) | `DAM`, daily drafts | Disabled | feature flag `inbound_sms` off |
| Payments | Live bKash / Nagad / SSLCommerz | Sandboxes + `fake` provider with "simulate success" | `PAYMENTS_MODE=sandbox` |
| Email | Transactional email | Logged only | `EMAIL_PROVIDER=log` |
| Observability | OTel, Prometheus, Grafana, alerting | Render logs + Sentry + UptimeRobot | `OTEL_ENABLED=false` |
| Web hosting | Custom domains `app.`, `admin.` | `<web>.vercel.app`; admin at `/admin`; trace page at `/t/<code>` | `ADMIN_HOST` unset |
| Web → API | Cross-origin to `api.` subdomain | Same origin: Vercel rewrites `/api/*` to Render, so the refresh cookie is first-party | `API_ORIGIN=https://<api>.onrender.com` |
| Mobile distribution | Google Play tracks | Firebase App Distribution (team) + signed APK download link (pilot) | — |
| Platform boundary | Android APK / Google Play only | iOS builds and App Store distribution are outside SRS v1.0 | — |

---

## 4. Requirements Relaxed During the Prototype

The prototype is for demos and testing with a small group. These SRS requirements are **not met** on free tiers and must be met before a real launch.

| Requirement | Prototype reality |
|---|---|
| NFR-AVL-01 (99.5% availability) | Best effort; Render free may restart the service at any time |
| NFR-AVL-03/04 (daily backups, PITR 14 days, RPO 15 min, RTO 4 h) | Weekly self-made encrypted dump only (§9) |
| NFR-PRF-01 (p95 ≤ 500 ms) | Met while warm; the first request after sleep can take up to ~60 s |
| FR-USR-01 / FR-USR-08 (SMS OTP, voice OTP) | Tester codes instead (§6) |
| FR-NOT-* SMS channels, FR-NOT-07 inbound SMS | Disabled |
| FR-BIL-* live payments | Sandbox only — **do not take real money on the prototype** |
| Data protection / hosting region (SRS §6.6) | Singapore region; no legal review done — **use test data or volunteers who agreed in writing** |
| Commercial use | Vercel Hobby and Open-Meteo free are non-commercial; move to paid plans before charging customers |

---

## 5. One-Time Setup (deferred)

Not done now. When hosting starts, do these in order. Use the same region everywhere: **Singapore** (closest region all three providers offer).

### 5.1 Accounts
1. GitHub: create the three repos under your **personal** account (`<you>/khamarpro-backend`, `<you>/khamarpro-web`, `<you>/khamarpro-mobile`). The shared package lives in the backend repo (`packages/shared`); create a fine-grained read-only token for the backend repo as `SHARED_REPO_TOKEN` in the web repo, the mobile repo and Vercel (`SharedPackage.md` §3).
2. Sign up (free, no card) at Supabase, Render, Vercel, Firebase, Sentry, UptimeRobot.

### 5.2 Supabase (database + storage)
1. New project `khamarpro-proto`, region **Southeast Asia (Singapore)**, strong DB password (store in your password manager).
2. **Turn off the Data API** (Project Settings → Data API). The app talks to Postgres directly; nothing should be reachable with the public `anon` key.
3. Copy two connection strings from *Connect*:
   - **Session pooler** (port 5432) for migrations → `DATABASE_MIGRATION_URL` (user `postgres.<project-ref>`).
   - **Transaction pooler** (port 6543) for the app → `DATABASE_URL`, but with user `khamar_app.<project-ref>` and `?pgbouncer=true&connection_limit=5`.
4. Run the first migration from your machine or GitHub Actions (`npm run db:migrate`). It creates the `khamar_app` role (NOBYPASSRLS), extensions, tables, RLS, and revokes all grants from `anon` and `authenticated`.
5. In the SQL editor, set the app role password once (never in a migration):
   `ALTER ROLE khamar_app WITH PASSWORD '<generated>';`
6. Storage → create **private** buckets `media` and `exports`, and a **public** bucket `downloads` (APK only).
7. Copy the project URL and the **service-role key** → backend env only (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). Never put the service-role key in the web or mobile app.

### 5.3 Render (API + Key Value)
1. New **Key Value** instance, plan Free, region Singapore, name `khamarpro-kv`. Copy its **internal** URL → `REDIS_URL`.
2. New **Web Service** from `khamarpro-backend`, plan Free, region Singapore, runtime Node:
   - Build: `npm ci --include=dev && npm run build:shared && npx prisma generate && npm run build` (Render sets `NODE_ENV=production`; without `--include=dev` the build tools are skipped)
   - Start: `node --max-old-space-size=400 dist/main.js`
   - Health check path: `/api/v1/health`
   - Auto-deploy: **off** (deploys come from GitHub Actions after migrations, §7)
   - Environment: every variable in `Backend/EnvironmentAndDeployment.md` §2 (`APP_ENV=prototype`).
3. Settings → Deploy Hook → copy URL → GitHub secret `RENDER_DEPLOY_HOOK`.

### 5.4 Vercel (web)
1. Import `khamarpro-web`, framework Next.js, **Production Branch = `develop`**.
2. Function region: Singapore (`sin1`).
3. Env vars: `NEXT_PUBLIC_APP_ENV=prototype`, `API_ORIGIN=https://<api>.onrender.com`, `NEXT_PUBLIC_APK_URL`, Sentry DSN.
4. `next.config.ts` rewrite:
   ```ts
   async rewrites() {
     return [{ source: '/api/:path*', destination: `${process.env.API_ORIGIN}/api/:path*` }];
   }
   ```

### 5.5 Firebase
1. One project `khamarpro-proto` (Spark plan). Add two Android apps: `com.khamarpro.app.dev` and `com.khamarpro.app`.
2. Download each `google-services.json` into its flavor folder (the `prod` one is a CI secret).
3. Project settings → Service accounts → generate key → backend env `FCM_SERVICE_ACCOUNT_JSON`.
4. App Distribution → create tester groups `team` and `pilot`.

### 5.6 Watchers
1. UptimeRobot: HTTP monitor `https://<api>.onrender.com/api/v1/health` every 5 min. This also keeps the Render service and the Supabase project awake (`/health` runs `SELECT 1`).
2. GitHub Actions secrets in `khamarpro-backend`: `DATABASE_MIGRATION_URL`, `RENDER_DEPLOY_HOOK`, `API_BASE_URL`, `CRON_SECRET`. The backup public key stays on your machine (§9).

---

## 6. Login Without SMS (Tester Codes)

- With `OTP_MODE=tester-codes`, `POST /auth/otp/request` sends nothing. For a mobile number registered as a tester, `POST /auth/otp/verify` accepts that tester's personal 6-digit code.
- A super admin manages testers in the web console at `/admin/prototype-testers` (`GET/POST/DELETE /api/v1/admin/prototype-testers`). Each tester has a mobile number, a code (stored as an argon2 hash, shown once), an expiry (default 30 days) and a note.
- The admin gives the code to the tester by phone. Codes are per person — never share one code across testers, never reuse a code.
- Non-tester numbers get `403 PROTOTYPE_TESTERS_ONLY` (Bangla message: "এই পরীক্ষামূলক সংস্করণ শুধু আমন্ত্রিত ব্যবহারকারীদের জন্য").
- Owner-issued recovery codes (M-117) still work and cost nothing.
- Local development keeps `SMS_PROVIDER=fake` + `OTP_DEV_FIXED=true` (code `123456`). `OTP_DEV_FIXED` is refused at boot when `APP_ENV` is `prototype` or `production`.

---

## 7. Deploy Flow (deferred)

Now: every change is checked locally (`Backend/GitWorkflow.md` A4) and pushed to GitHub for storage only; nothing deploys. The table below applies once hosting starts.

| Event | Backend | Web | Mobile |
|---|---|---|---|
| Pull request | Local check run before opening the PR (`Backend/GitWorkflow.md` A4); nothing runs on GitHub | CI + Vercel preview (MSW mocks) | CI (tests, debug APK) |
| Merge to `develop` | Actions: build check → `prisma migrate deploy` (session pooler) → call `RENDER_DEPLOY_HOOK` → wait for `/health` → smoke test | Vercel deploys `develop` to `<web>.vercel.app` | Build `prod` APK → App Distribution group `team` |
| Tag `vX.Y.Z` on `main` | GitHub Release only | GitHub Release only | Signed APK → App Distribution `pilot` + upload to Supabase `downloads/khamarpro-latest.apk` + GitHub Release |

There is one hosted environment, `prototype`. It tracks `develop`. A separate paid staging/production pair is added at launch (§11).

Migrations always run **before** the new code starts; code must work with both the old and new schema during the deploy (expand/contract, `Backend/DatabaseSchema.md` §22).

---

## 8. Sleep, Wake-Up and Scheduled Jobs

| Topic | How it is handled |
|---|---|
| Render sleeps after 15 min idle | UptimeRobot pings `/health` every 5 min. One always-on service uses ~744 of the 750 free hours, so **only one free web service may be kept awake** in the Render workspace. |
| Cold start anyway (restart, redeploy) | Mobile: the sync engine calls `/health` with a 60 s timeout before a sync run and shows "সার্ভার চালু হচ্ছে…" ("Server is starting…"); normal backoff covers the rest. Web: TanStack Query retries 502/503/504 three times with backoff and shows the same message. |
| Cron jobs | In-process `CronRunner.tick()` every 60 s while awake. GitHub Actions `cron-tick.yml` calls `POST /api/v1/internal/cron/tick` (header `X-Cron-Secret`) every hour as a safety net. Each job slot is written to `cron_run (job, slot)` with a unique key, so a slot runs once even if both fire, and missed slots after downtime are caught up. |
| Redis wiped on restart | On boot: re-register repeatable jobs, then the outbox relay re-enqueues every `job_outbox` row not marked done. Rate-limit counters reset (acceptable). Idempotency keys live in Postgres, not Redis. |
| Supabase pause after 7 idle days | Prevented by the `/health` ping (`SELECT 1`). If it still pauses, restore it from the Supabase dashboard (data is kept). |

---

## 9. Backups (deferred)

Now: local data is demo data rebuilt with `npm run db:reset`; no backup runs. When hosting starts: the free plan gives no restorable backups. Once a week (Sunday), the owner runs a local backup script (written when hosting starts) on their machine (PostgreSQL 18 client tools and `age` installed; `DATABASE_MIGRATION_URL` and `BACKUP_AGE_PUBLIC_KEY` set from the gitignored `keys/` folder):
1. `pg_dump --format=custom` through the session pooler, with the native PostgreSQL client tools of the same or a newer major version.
2. Encrypt with `age` using `BACKUP_AGE_PUBLIC_KEY` (private key kept offline by the owner). Nothing unencrypted touches the disk.
3. Keep the last 4 encrypted files off GitHub (for example an external disk or a personal cloud drive), and delete older ones.

```bash
pg_dump --format=custom "$DATABASE_MIGRATION_URL" | age -r "$BACKUP_AGE_PUBLIC_KEY" > "khamarpro-$(date +%F).dump.age"
```

Restore test once a month into a scratch database on the local PostgreSQL: `age -d … | pg_restore --no-owner -d khamarpro_restore`, then run `npm run test:rls`.

Media files are not backed up in the prototype.

---

## 10. Staying Inside the Free Limits

| Resource | Budget | How |
|---|---|---|
| DB size 500 MB | Alert at 350 MB | Admin dashboard shows DB size; `cleanup` job deletes `sync_op_log` > 30 d, idempotency keys > 24 h, `analytics_event` > 90 d, `cron_run` > 30 d, `notification` > 90 d |
| Storage 1 GB | Alert at 700 MB | Photos ≤ 1600 px, JPEG q≈70 (~200–400 KB); videos disabled in prototype; `exports/` deleted after 7 days; max 50 photos per batch |
| Egress 5 GB/month | — | Thumbnails in lists; signed URLs cached by clients |
| Redis 25 MB | — | `removeOnComplete: 100`, `removeOnFail: 500`; no large payloads in jobs (IDs only) |
| RAM 512 MB | Heap cap 400 MB | Worker concurrency 2 per queue; no Chromium; stream XLSX/CSV |
| Actions 2,000 min/month (private) | ~1,500 planned | Cache npm and Gradle; backend tests run locally, so the backend uses Actions only for build check, deploy and cron tick; mobile Maestro emulator tests manual (`workflow_dispatch`) instead of nightly; or make repos public |
| Sentry 5k errors | — | Sample `tracesSampleRate: 0`; ignore network-offline errors on mobile |
| Vercel image optimisation | — | `images.unoptimized: true` for Supabase media; static icons only through `next/image` |

---

## 11. Moving to Production (paid) Later (deferred)

Buy in this order, as real users and money arrive:

1. **SMS gateway** (OTP + critical alerts) → `OTP_MODE=sms`, `SMS_PROVIDER=sslwireless`.
2. **Supabase Pro** (backups, no pausing, 8 GB) or another managed Postgres → enable PITR.
3. **Render paid instance** (no sleep, more RAM) → split `worker` into a Background Worker service, enable Chromium PDFs (`PDF_RENDERER=chromium`).
4. **Custom domain** → `app.`, `admin.`, `api.` hostnames; web can stay on the same-origin rewrite.
5. **Google Play account** → Play internal/closed/production tracks; keep the same signing key (`MobileApp/BuildReleaseAndDistribution.md` §4).
6. **Live payment accounts** → `PAYMENTS_MODE=live`.
7. **Vercel Pro** (commercial use) or self-host the web container.
8. Paid weather plan if Open-Meteo commercial terms apply.

The production sections in `Backend/EnvironmentAndDeployment.md` §10 describe the full target.
