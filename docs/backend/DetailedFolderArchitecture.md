# KhamarPro Backend — Detailed Folder Architecture

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.28 (3 Jan 2027) — §7 `dealer/` and `dealer-accounts/` as built in B33 (1.27 (2 Jan 2027) — §7 `consents/` and `consent.guard.ts` as built in B32 (1.26 (1 Jan 2027) — §6 `pdf/` and the `documents/` folders of the modules as built in B31 (1.25 (1 Jan 2027) — §7 `finance/` with profit and cash book as built in B30 (1.24 (1 Jan 2027) — §7 `payments/` and `finance/` as built in B29 (1.23 (31 Dec 2026) — §7 `sales/` as built in B28 (1.22 (31 Dec 2026) — §6 `push/` and §7 `notifications/` as built in B27 (1.21 (31 Dec 2026) — §7 `alerts/` and `alert-thresholds/` as built in B26 (1.20 (30 Dec 2026) — §7 diseases in `health/` (B25) (1.19 (30 Dec 2026) — §7 withdrawal in `health/` (B24) (1.18 (30 Dec 2026) — §7 `health/` as built in B23 (1.17 (30 Dec 2026) — §5 `queue/` and `cron/`, §8 `src/jobs/` as built in B22 (1.16 (30 Dec 2026) — costing and adjustments in `modules/inventory/` as built in B21 (1.15 (30 Dec 2026) — `modules/inventory/` as built in B20; suppliers are a module of their own (1.14 (30 Dec 2026) — `modules/sampling/` as built in B19; `record-date.ts` in the batches module (1.13 (29 Dec 2026) — `modules/sync/` and the `sync/` folders of farms, batches and daily records as built in B18; `validate-dto.ts` (1.12 (29 Dec 2026) — `infrastructure/storage/` and `modules/media/` as built in B17 (1.11 (28 Dec 2026) — power outages in `modules/daily-records/`; `batch-presence.ts` in the batches module (B16) (1.10 (28 Dec 2026) — `modules/daily-records/` and the batches public API as built in B15; `common/auth/assert-place.ts` (1.9 (28 Dec 2026) — batches module as built in B14 (1.8 (28 Dec 2026) — `prisma/seed/` and `modules/catalog/` as built in B13 (1.7 (28 Dec 2026) — as built in B12: `modules/farms/`, `common/auth/farm-scope.port.ts`, `common/http/`, `common/validation/` (1.6 (27 Dec 2026) — as built in B11: `modules/tenancy/`, `integrations/voice-otp/` (port + fake), `common/pipes/id-param.pipe.ts` (1.5 (27 Dec 2026) — §3 `src/common/` as built in B10: `auth/`, `context/`, `finance/`, `tenant.decorator.ts`, `tenant-context.guard.ts` (1.4 (26 Dec 2026) — no Docker: `docker/`, `docker-compose*.yml` and `scripts/backup.sh` removed; `scripts/db-setup.ts` and `test/helpers/test-database.ts` added; prototype tester codes deferred with hosting; the docs mirrored to GitHub name no local tool files and no coding assistants (1.3, 26 Dec 2026: local build, no hosting: the full source is on GitHub; only secrets, build output and machine-local tool files stay local; hosting files marked deferred (`GitWorkflow.md` A0) (1.2, 21 Dec 2026: deploy-only repo; 1.1, 12 Dec 2026: includes `packages/shared`)))))))))))))))))))))))))) |
| Repo | `khamarpro-backend` |
| Related | `KhamarProBackendArchitecture.md`, `CodingStandards.md` |

---

## 1. Repository Root

Everything in the tree is pushed to GitHub (full source, `GitWorkflow.md` A0) except the paths marked **[never pushed]** (secrets, build output, local data, machine-local tool files) and **[deferred]** (hosting files, added only when hosting starts). `.github/workflows/` stays empty: GitHub runs no workflows.

```
khamarpro-backend/
├── .github/
│   ├── workflows/                     # empty: no CI, no deploy (A0)
│   │   ├── deploy-prototype.yml       # [deferred] on push to develop: build check → migrate (Supabase) → Render deploy hook → smoke
│   │   ├── cron-tick.yml              # [deferred] hourly POST /internal/cron/tick (wakes Render, catch-up)
│   │   └── deploy-production.yml      # [deferred] at launch
│   ├── PULL_REQUEST_TEMPLATE.md
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md
│   │   └── feature_request.md
│   └── CODEOWNERS
├── docs/
│   ├── README.md                      # copied from RequiredMDFiles/README.md
│   ├── ProductRequirementsDocument.md
│   ├── APIEndpoint.md                 # CANONICAL copy
│   ├── DomainModelAndBusinessRules.md # CANONICAL copy
│   ├── SyncProtocol.md                # CANONICAL copy
│   ├── LocalizationGuide.md
│   ├── FreeTierDeployment.md          # CANONICAL copy (deferred hosting plan)
│   ├── backend/                       # all files from RequiredMDFiles/Backend/
│   └── adr/
│       ├── 0001-modular-monolith.md
│       └── …
├── prisma/
│   ├── schema.prisma                  # single schema file (or prisma/schema/*.prisma with prismaSchemaFolder)
│   ├── migrations/
│   │   ├── 20261215000000_init_tenancy/
│   │   │   └── migration.sql
│   │   └── …                          # each migration also contains RLS + triggers for its tables
│   ├── sql/
│   │   ├── functions/                 # reusable SQL: sync_seq trigger fn, set_updated_at, deny_update
│   │   ├── policies/                  # RLS policy templates (documentation; applied inside migrations)
│   │   └── partitions/                # pg_partman setup (launch only; not applied locally or in the prototype)
│   └── seed/
│       ├── index.ts                   # entry: npm run db:seed (local only)
│       ├── catalog.ts                 # seedCatalog(): upserts the files below (B13)
│       ├── catalog/                   # species, breeds, templates (DRAFT placeholders), symptoms, units
│       │   ├── species.json
│       │   ├── breeds.json
│       │   ├── templates.broiler.json
│       │   ├── templates.sonali.json
│       │   ├── products.json
│       │   ├── symptoms.json
│       │   ├── mortality-causes.json
│       │   ├── unit-conversions.json
│       │   ├── alert-rule-defaults.json
│       │   └── heat-thresholds.json       # later, with the heat-stress step
│       ├── plans.json                 # placeholder plans (prices TBD after pilot)
│       └── dev/                       # demo tenants, farms, batches (never runs in production)
├── packages/
│   └── shared/                        # @khamarpro/shared — npm workspace used by backend, web and mobile (../SharedPackage.md §2)
├── src/
│   ├── main.ts                        # bootstrap; starts the roles listed in PROCESS_ROLES (api, worker, scheduler)
│   ├── worker.ts                      # worker role (BullMQ processors) — imported by main.ts or run alone at launch
│   ├── scheduler.ts                   # scheduler role: CronRunner timer → enqueue only
│   ├── app.module.ts
│   ├── worker.module.ts
│   ├── config/                        # §2
│   ├── common/                        # §3 Nest cross-cutting (guards, interceptors, filters)
│   ├── shared/                        # §4 framework-free kernel (re-exports @khamarpro/shared + backend-only helpers)
│   ├── infrastructure/                # §5 Prisma, Redis, queues, storage, telemetry
│   ├── integrations/                  # §6 ports + adapters (SMS, push, payments, weather, PDF)
│   ├── modules/                       # §7 feature modules
│   └── jobs/                          # §8 queue names and cron definitions
├── test/
│   ├── fixtures/                      # API/seed fixtures (TV-01…TV-08 live in @khamarpro/shared, not here)
│   ├── factories/                     # test data builders (tenantFactory, batchFactory…)
│   ├── helpers/
│   │   ├── test-database.ts           # throwaway database on the local PostgreSQL per suite
│   │   ├── app.ts                     # create Nest app for e2e
│   │   └── auth.ts                    # issue tokens for roles
│   ├── integration/                   # repository + RLS tests
│   └── e2e/                           # HTTP tests per module (*.e2e-spec.ts)
├── scripts/
│   ├── gen-jwt-keys.sh
│   ├── db-setup.ts                    # npm run db:setup: roles, database, extensions on the native PostgreSQL
│   ├── db-reset.ts                    # npm run db:reset (local hosts only)
│   ├── create-partitions.ts           # launch only
│   ├── boot-check.sh                  # local check run: boots the build and checks /health, 404 envelope, bad env
│   ├── export-openapi.ts              # writes openapi.json for web/mobile client generation
│   └── check-docs-endpoints.ts        # local check run: every controller route appears in docs/APIEndpoint.md
├── render.yaml                        # [deferred] optional Render Blueprint (free web service + free Key Value, Singapore)
├── .storage/                          # [never pushed] file storage (STORAGE_DRIVER=local)
├── .env.example
├── .env                               # [never pushed] local settings and secrets
├── keys/                              # [never pushed] JWT keys and generated passwords
├── eslint.config.mjs
├── .prettierrc
├── .editorconfig
├── .nvmrc                             # 22
├── commitlint.config.cjs
├── .husky/                            # pre-commit (lint-staged), commit-msg (commitlint)
├── jest.config.ts                     # projects: unit, integration, e2e; maps @khamarpro/shared → packages/shared/src
├── nest-cli.json
├── package.json                       # NestJS app + "workspaces": ["packages/*"]; build:shared runs before build/test/typecheck
├── package-lock.json                  # one lockfile for the app and packages/shared
├── tsconfig.json
├── tsconfig.build.json
├── CHANGELOG.md
└── README.md                          # what the repo is and how to run it locally
```

---

## 2. `src/config/`

```
config/
├── env.schema.ts                  # Zod schema; process exits on invalid env
├── configuration.ts               # typed config object
├── config.module.ts
└── feature-flags.service.ts       # reads feature_flag table (cached 60 s)
```

---

## 3. `src/common/` — Nest cross-cutting

```
common/
├── decorators/
│   ├── public.decorator.ts            # @Public()
│   ├── capability.decorator.ts        # @Capability('batch.close')
│   ├── tenant.decorator.ts            # @RequireTenant(): X-Tenant-Id without a capability
│   ├── feature.decorator.ts           # @Feature('profit_report') → entitlement
│   ├── farm-scope.decorator.ts        # @FarmScope({ param: 'batchId', kind: 'batch' })
│   ├── idempotent.decorator.ts        # @Idempotent()
│   └── current-context.decorator.ts   # @Ctx() RequestContext
├── auth/
│   ├── auth.port.ts                   # AuthPort (token + membership), provided by the identity module
│   ├── request.ts                     # AuthedRequest { principal, ctx }
│   ├── assert-place.ts                # farm and unit access check, shared by the guard and services (B15)
│   ├── batch-scope.port.ts            # BatchScopePort (batch → farm, unit), provided by the batches module (B14)
│   ├── farm-scope.port.ts             # FarmScopePort (unit → farm), provided by the farms module (B12)
│   └── index.ts                       # what feature modules import
├── finance/
│   └── finance-field.ts               # @FinanceField() + stripFinanceFields (AC-12)
├── guards/
│   ├── jwt-auth.guard.ts
│   ├── tenant-context.guard.ts        # builds RequestContext (guards run before interceptors)
│   ├── roles.guard.ts
│   ├── farm-scope.guard.ts
│   ├── consent.guard.ts               # @RequiresScope: a partner reads a farm that shares (B32)
│   ├── entitlement.guard.ts
│   ├── admin-mfa.guard.ts
│   └── webhook-signature.guard.ts
├── http/
│   ├── envelope.ts                    # Envelope: data + meta
│   └── if-match.ts                    # expectedVersion(): If-Match or body version (B12)
├── interceptors/
│   ├── tenant-context.interceptor.ts  # runs the handler with RequestContext in AsyncLocalStorage
│   ├── idempotency.interceptor.ts
│   ├── audit.interceptor.ts
│   ├── response-envelope.interceptor.ts
│   └── timeout.interceptor.ts
├── filters/
│   └── all-exceptions.filter.ts       # → { error: { code, message, messageEn, details, requestId } }
├── middleware/
│   └── request-id.middleware.ts
├── pipes/
│   ├── id-param.pipe.ts               # path ids: not a UUID → 404 (B11)
│   ├── parse-decimal.pipe.ts
│   └── parse-local-date.pipe.ts
├── dto/
│   ├── pagination.dto.ts              # limit, cursor
│   ├── date-range.dto.ts
│   └── money.dto.ts                   # @IsDecimalString({ scale: 2 })
├── validation/
│   ├── is-decimal-string.ts           # decimal strings with scale and range (B12)
│   ├── is-bd-mobile.ts                # +8801[3-9]XXXXXXXX
│   ├── is-local-date.ts               # YYYY-MM-DD (B12)
│   └── is-optional-not-null.ts        # may be left out, but not null (B12)
├── context/
│   ├── request-context.ts             # { userId, sessionId, deviceId, tenantId, tenantType, role, capabilities, farmAccess, lang }
│   └── context.storage.ts             # AsyncLocalStorage
└── i18n/
    ├── bn.json
    ├── en.json
    └── i18n.service.ts
```

---

## 4. `src/shared/` — framework-free kernel (no Nest, no Prisma imports)

```
shared/
├── calculations.ts                    # re-export from @khamarpro/shared/calculations — NO formulas in this repo
│                                      # (poultry, fish, layer, uniformity, profit, dealer credit, THI, allocation,
│                                      #  costing, withdrawal, feed days; TV-01…TV-08 tested in packages/shared)
├── money.ts                           # re-export Money, Kg, Percent, Decimal config from @khamarpro/shared
├── units/
│   └── convert.ts
├── time/
│   ├── clock.ts                       # interface + SystemClock + FixedClock (tests)
│   └── dhaka-date.ts                  # re-exports LocalDate/Dhaka helpers from @khamarpro/shared
├── ids/
│   └── uuid7.ts
├── errors/
│   ├── domain-error.ts                # class DomainError { code, details, httpStatus }
│   └── error-codes.ts                 # re-export of @khamarpro/shared error codes (matches APIEndpoint §2)
├── events/
│   ├── domain-event.ts
│   └── event-names.ts
└── types/
    ├── enums.ts                       # mirrors DomainModelAndBusinessRules §2
    └── brand.ts                       # branded ID types (BatchId, FarmId…)
```

---

## 5. `src/infrastructure/`

```
infrastructure/
├── prisma/
│   ├── prisma.module.ts
│   ├── prisma.service.ts              # base client (khamar_app role)
│   ├── tenant-prisma.service.ts       # runs callback inside txn after set_config(app.*)
│   ├── read-db.service.ts             # ReadDb: replica at launch, primary when DATABASE_REPLICA_URL unset
│   └── prisma-errors.ts               # map P2002 → DUPLICATE etc.
├── redis/
│   ├── redis.module.ts
│   └── redis.service.ts
├── queue/                             # B22
│   ├── queue.module.ts                # global: outbox, worker, scheduler, cleanup
│   ├── outbox.service.ts              # enqueue(tx, …): the only way to start a job
│   ├── outbox.repository.ts           # job_outbox
│   ├── job-registry.service.ts        # modules register the processor of their queue
│   ├── worker-runner.service.ts       # worker role: relay, recheck against Redis, BullMQ workers
│   └── cleanup.service.ts             # the `cleanup` job; modules register a task for their tables
├── storage/
│   ├── storage.port.ts                # put, get, delete, signedUrl; size(bucket) comes with the usage page
│   ├── storage.module.ts              # picks driver from STORAGE_DRIVER
│   ├── supabase.storage.ts            # hosted prototype, deferred (@supabase/storage-js, service-role key)
│   ├── local.storage.ts               # dev/test: ./.storage + HMAC-signed URLs served by the api
│   ├── storage.controller.ts          # serves the signed links of the local driver
│   └── s3.storage.ts                  # [deferred] with hosting; STORAGE_DRIVER=s3 stops the start until then
├── cache/
│   └── cache.service.ts               # typed get/set with TTL, tag invalidation
├── cron/
│   ├── cron-runner.service.ts         # tick(): due slots → insert cron_run → enqueue
│   ├── cron-run.repository.ts
│   └── cron.controller.ts             # POST /internal/cron/tick (X-Cron-Secret)
├── telemetry/
│   ├── otel.ts                        # only when OTEL_ENABLED=true (launch)
│   ├── metrics.ts
│   └── sentry.ts
└── health/
    ├── health.controller.ts           # /health (SELECT 1 + Redis PING; later pinged by an uptime monitor), /ready
    └── usage.controller.ts            # /admin/system/usage: DB size, storage, Redis, queues, cron
```

---

## 6. `src/integrations/` — ports and adapters

```
integrations/
├── sms/
│   ├── sms.port.ts                    # send(to, text, { unicode, masking, priority }) → { providerId }
│   ├── sslwireless.adapter.ts
│   ├── alphasms.adapter.ts
│   ├── fake.adapter.ts                # stores messages in memory / logs (dev, tests)
│   ├── log.adapter.ts                 # prototype: logs a masked summary, sends nothing
│   └── sms.module.ts                  # picks adapter from SMS_PROVIDER env
├── voice-otp/
│   ├── voice-otp.port.ts              # call(to, code, language) → { providerId } (B11: interface only)
│   └── fake.adapter.ts                # records calls; the provider adapter arrives at launch
├── push/
│   ├── push.port.ts
│   ├── fcm.adapter.ts                 # HTTP v1 API, without the Admin SDK (B27)
│   ├── log.adapter.ts
│   ├── fake.adapter.ts
│   └── push.module.ts                 # picks adapter from PUSH_PROVIDER env
├── payments/
│   ├── payment.port.ts                # createCheckout, verify, refund, parseWebhook
│   ├── bkash/
│   │   ├── bkash.adapter.ts
│   │   └── bkash.types.ts
│   ├── nagad/
│   ├── sslcommerz/
│   └── fake/
├── weather/
│   ├── weather.port.ts                # forecast(lat, lng, hours) → hourly temp, rh, rain, cloud
│   ├── openmeteo.adapter.ts
│   └── fake.adapter.ts
├── pdf/
│   ├── pdf.port.ts                    # B31: toPdf(html); null when PDF_RENDERER=client
│   ├── print-document.ts              # PrintDocument: what a module hands over
│   ├── html.renderer.ts               # Handlebars → one complete A4 page, font inside
│   ├── chromium.adapter.ts            # PDF_RENDERER=chromium
│   ├── documents.service.ts           # answers the .html and .pdf endpoints
│   ├── document.request.ts            # format pipe, ?lang=, OpenAPI
│   ├── pdf.module.ts
│   └── templates/document.hbs         # one layout for all; the texts are in modules/*/documents/
└── email/
```

---

## 7. `src/modules/` — feature modules

Every module follows the same internal layout. Example — `batches` (rows marked *later* come with the step that needs them):

```
modules/batches/
├── index.ts                           # PUBLIC API: BatchesModule, BatchLedgerService, dailyPopulations, batchScopeOf, inBatchScope
├── batches.module.ts
├── controllers/
│   ├── batches.controller.ts          # /batches, /batches/:id, /close, /adjustments
│   └── stocking-lines.controller.ts   # R1.0
├── dto/
│   ├── batch.dto.ts                   # create, update, list query
│   ├── close-batch.dto.ts             # close, adjustments
│   ├── batch.response.ts
│   └── batch-kpi.response.ts
├── services/
│   ├── batches.service.ts             # create, list, get, update (txn boundaries here)
│   ├── batch-closing.service.ts       # close, adjust
│   ├── batch-kpi.service.ts           # refresh(batchId) → batch_kpi
│   ├── batch-ledger.service.ts        # lock, assertRecordable, settle: how other modules write against a batch (B15)
│   └── batch-directory.service.ts     # BATCH_SCOPE_PORT: batch → farm, unit (template copy: catalog BatchTemplatesService)
├── domain/
│   ├── batch.rules.ts                 # closing, corrections, grace days
│   ├── batch-presence.ts              # dailyPopulations: living units per day, for costs by population-days (B16); populationOn (B19)
│   ├── record-date.ts                 # which day an entry belongs to and may be written for: back-date window, phone time (B19, from daily-records)
│   ├── batch-scope.ts                 # which batches a member may list (B15)
│   ├── batch-kpis.ts                  # computeKpis: pure, on the shared formulas
│   └── batch-code.ts                  # BR-YYMM-NN
├── repositories/
│   ├── batches.repository.ts
│   └── batch-kpi.repository.ts        # batch_kpi, batch_adjustment
├── sync/                               # B18
│   └── batch.sync-handler.ts          # registers handler and feeds (batch, batch_kpi) with SyncRegistryService; calls BatchesService
├── events/                             # later
│   ├── batch-created.event.ts
│   └── batch-closed.event.ts
├── processors/                         # processors owned by this module, registered with JobRegistry
│   └── kpi-refresh.processor.ts
└── __tests__/
    └── batches.rules.spec.ts          # database and HTTP tests: test/integration, test/e2e
```

Full module list:

```
modules/
├── identity/          # auth controllers, otp, tokens, devices, recovery codes, lockout; AccountsService for tenancy ([deferred] prototype tester codes, with hosting)
├── tenancy/           # tenant, me, users, invitations, access grants, permissions (B11: me, team, invitations, grants)
├── consents/          # B32: requests, consents, revoke, ConsentAccessService (guard), sync feed; later support access
├── farms/             # farms, units, status, preparations, biosecurity, leases, ownership, unit links (B12: farms, units, status)
├── catalog/           # species, breeds, templates (+versions), symptoms, products, units, defaults (read API; B13)
├── batches/
├── daily-records/     # B15: entries, merged day (DayService), causes, edits, prefill, late approvals; B16: power outages; B17: photos of deaths
├── sampling/          # B19: samples, growth curve, sync handler
├── water/             # R1.0
├── eggs/              # R1.0
├── inventory/         # B20: items, purchases, lots, movements, stock, sync handler; B21: domain/costing.ts, adjustments, feed for daily-records (index.ts); later transfers, feed mixes
├── suppliers/         # B20: suppliers; B29: ledger and aging; apart from finance because batches and inventory need them
├── health/            # B23–B25: schedules, tasks, health records, withdrawal, diseases (HealthRecordsModule); later consultations (R1.0), hints (R1.0)
├── payments/          # B29 (from sales): payments of buyers and suppliers, settlement, dues; used by sales, inventory and suppliers
├── sales/             # B28: sales, preflight, buyers, buyer ledger and aging; B31: documents/ (memo); later price notes
├── finance/           # B29: expenses, allocation rules, shares; B30: batch profit, cash book; B31: documents/ (both on paper); later workers, loans
├── contracts/         # R1.0 settlement; R1.0 portal controllers under contract-portal/
├── dealer/            # B33: shop, staff, links, accounts, buy-back (used by sales), disputes, sync; later portfolio, seats, collections, broadcasts
├── dealer-accounts/   # B33: the same accounts for the farm, disputes; later payments, cost of credit (B34)
├── programmes/        # R1.0 programmes, enrolments, agents, visits, dashboard
├── prices/            # price reports, aggregation, moderation
├── weather-risk/      # weather snapshots, heat risk, loss events, readiness
├── alert-thresholds/  # B26: what applies per tenant, farm and batch; apart from alerts because inventory and daily-records use it too
├── alerts/            # B26: domain/evaluators.ts (one per type), engine, raiser, inbox, sync handler, processor `alert-eval`, escalation (B27)
├── notifications/     # B27: domain/ (policy, quiet hours, templates), dispatch, delivery, list, preferences, SMS usage; push tokens are in identity/; later inbound SMS parser
├── reports/           # report registry, runners/, jobs, exports, printables
│   └── runners/       # one file per report code
├── traceability/      # R1.0 trace codes, public trace, compliance register (R1.0)
├── billing/           # plans, subscriptions, entitlements, checkout, webhooks, invoices, partner codes
├── sync/              # B18: push, pull, status; SyncRegistryService: modules register how their entity is written and read; field merge, op log, conflict log. Handlers: farms/sync, batches/sync, daily-records/sync, sampling/sync, suppliers/sync, inventory/sync
├── media/             # B17: resumable upload, checks, thumbnails, links; MediaDirectoryService: modules register who sees the files of a purpose
├── imports/           # R1.0 xlsx import + opening balances (MVP)
├── audit/             # audit writer, viewer
├── support/           # tickets, help content, support sessions, surveys
├── analytics/         # event ingest (no money values), funnels, churn flags
├── admin/             # /admin/* controllers delegating to modules' admin services; MFA
└── public/            # /public/trace, /public/prices
```

---

## 8. `src/jobs/`

```
jobs/
├── queue-names.ts                     # queues that exist, the ids their jobs carry, concurrency
└── crons.ts                           # CronRunner definitions (cron expr → queue, maxLateness)
```

---

## 9. Naming Conventions

| Item | Convention | Example |
|---|---|---|
| Folders, files | kebab-case | `daily-records/`, `batch-kpi.service.ts` |
| Classes | PascalCase + suffix | `BatchesService`, `CreateBatchDto`, `MortalitySpikeEvaluator` |
| DTO files | `<verb>-<noun>.dto.ts`, responses `<noun>.response.ts` | `create-sale.dto.ts` |
| Tests | unit `*.spec.ts`; integration `*.int-spec.ts`; e2e `*.e2e-spec.ts` | |
| DB tables / columns | snake_case, singular tables | `daily_record.record_date` |
| Prisma models | PascalCase, `@@map("snake_case")` | `model DailyRecord { … @@map("daily_record") }` |
| Enums (DB + TS) | UPPER_SNAKE_CASE values | `BatchStatus.ACTIVE` |
| Queue names | kebab-case | `alert-eval` |
| Events | `<entity>.<past-tense>` | `daily_record.saved` |
| Capabilities | `<resource>.<action>` | `sale.create`, `finance.view` |
| Env vars | UPPER_SNAKE_CASE | `DATABASE_URL` |

---

## 10. Where Does New Code Go? (decision table)

| I need to… | Put it in |
|---|---|
| Add a formula | `packages/shared/src/calculations/<area>.ts` + test vector in `packages/shared/test/fixtures` (`../SharedPackage.md`); the backend sees it at once; do a local shared release (`../SharedPackage.md` §4) and bump web/mobile |
| Add an endpoint for an existing resource | `modules/<module>/controllers` + DTO + service method |
| Add a new resource in an existing module | New controller/service/repository files in that module |
| Call another module | Import its `index.ts` service; never its repository |
| Add a background task | Processor in owning module's `processors/`; queue name in `jobs/queue-names.ts`; enqueue via outbox |
| Add an external provider | `integrations/<kind>/<provider>.adapter.ts` implementing the port |
| Add a PDF | `integrations/pdf/templates/<name>.hbs` + runner in `reports` or owning module |
| Add a table | `prisma/schema.prisma` + migration with RLS + sync trigger + `DatabaseSchema.md` |
| Make an entity sync | `modules/<owner>/sync/<entity>.sync-handler.ts` registering with `SyncRegistryService`; name in `packages/shared/src/sync/protocol.ts`; `track_fields` trigger if it is edited; `SyncProtocol.md` §14 |
| Add an error code | `shared/errors/error-codes.ts` + `common/i18n/{bn,en}.json` + `APIEndpoint.md §2` |
| Add an admin screen API | `modules/<owner>/controllers/admin-*.controller.ts` mounted under `/admin` via `admin` module |

### SRS v1.0 module folders

Add `modules/farm-activities`, `livestock`, `reproduction`, `goats`, `sheep`, `grazing`, `dairy`, `wool`, `procurement`, `workforce`, `assets`, `accounting`, `subscriptions`, and `platform-admin`. Goat/sheep folders contain species policy and orchestration only; common identity, health, inventory, sales, finance, audit and sync remain shared. Platform support context belongs in access-control infrastructure and never bypasses tenant repositories globally.
