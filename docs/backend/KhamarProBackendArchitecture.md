# KhamarPro — Backend Architecture

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.8 (2 Jan 2027) — §5 `ConsentGuard`; no event for a revoked consent (B32) (1.7 (1 Jan 2027) — the PDF row: where the browser runs (B31) (1.6 (30 Dec 2026) — §6 the schedule is made in the transaction of the batch (B23) (1.5 (30 Dec 2026) — BullMQ 6; §6.2 the outbox as built in B22 (1.4 (27 Dec 2026) — §5: the tenant context is built by a guard (Nest runs guards before interceptors); the interceptor only puts it into AsyncLocalStorage (B10) (1.3 (26 Dec 2026) — no Docker: native PostgreSQL 18 and Memurai; tester-code login deferred with the hosted prototype (1.2, 26 Dec 2026: local build, no hosting: stack rows give the local setup first; hosting, CI/CD and IaC deferred (`GitWorkflow.md` A0); 1.1, 21 Dec 2026: Actions for deployment only; 1.0, SRS-aligned baseline, 15 Dec 2026)))))) |
| Repo | `khamarpro-backend` |
| Source | SRS v1.0 §5, §6, §7 and §10, including the consolidated ERP and SaaS scope |
| Related | `DatabaseSchema.md`, `SecurityAndAccessControl.md`, `BackgroundJobsAndIntegrations.md`, `../APIEndpoint.md`, `../SyncProtocol.md` |

---

> **Current delivery mode (since 26 Dec 2026): local build, no hosting.** Everything in this document runs on the developer's machine: native PostgreSQL 18 and Memurai (Redis-compatible) as Windows services, no Docker, files on disk (`STORAGE_DRIVER=local`), all three process roles in one local process. GitHub only stores the source and runs no workflows. Where this document names Render, Supabase, Vercel, UptimeRobot or GitHub Actions, that is the **deferred** hosting plan (`../FreeTierDeployment.md`); keep the code compatible with it, but do not set it up.

## 1. Architecture Style

**Modular monolith** in NestJS. One codebase has three roles. Locally, and later in the free-tier prototype on Render, all three run in **one process** (`PROCESS_ROLES=api,worker,scheduler`, see `../FreeTierDeployment.md`); at launch they split into separate services with no code change:

| Process | Entry point | Responsibility | Scales by |
|---|---|---|---|
| `api` | `src/main.ts` | HTTP REST API, sync, webhooks | Request rate (stateless, horizontal) |
| `worker` | `src/worker.ts` | BullMQ consumers: alerts, notifications, schedules, reports/PDF, weather, prices, billing renewals, analytics | Queue depth |
| `scheduler` (1 replica) | `src/scheduler.ts` | Cron producers (enqueue jobs only; no work). Prototype: in-process timer + hourly external tick, slots recorded in `cron_run` | Single leader |

Why a modular monolith and not microservices: small team, one database with RLS, strong transactional rules across batches/stock/money (e.g. a daily record consumes stock and updates population in one transaction). Module boundaries are enforced in code (§4) so a module can be extracted later (Price Service and Analytics are the likely first candidates).

---

## 2. Technology Stack

| Concern | Choice | Notes |
|---|---|---|
| Runtime | Node.js 22 LTS | |
| Language | TypeScript 5.x, `strict: true` | |
| Framework | NestJS 11 | Modules, DI, guards, interceptors, Swagger |
| Package manager | npm 10 (bundled with Node 22) | |
| Database | PostgreSQL 18, native on the developer's machine now; **Supabase Free** when hosting starts (same major version) | RLS, NUMERIC; accessed through the Supavisor pooler. Partitioning deferred to launch |
| ORM | Prisma 6 | Schema + typed client; raw SQL migrations for RLS policies, partitions, triggers |
| Decimal | `decimal.js` (Prisma `Decimal`) | No JS `number` for money/weight |
| Cache / queue | Memurai (Redis 7 compatible, native Windows service) now (**Render Key Value Free**, 25 MB, no persistence, when hosted) + BullMQ 6 | Queues, rate-limit store, short-lived caches. Nothing that can't be rebuilt from Postgres |
| Object storage | `StoragePort` with drivers `local` (now: dev/test, disk), `supabase` (hosted prototype, **Supabase Storage Free**), `s3` (later) | Private buckets, short-lived signed URLs |
| Validation | `class-validator` + `class-transformer` | DTOs; Swagger plugin generates OpenAPI |
| Auth | `@nestjs/jwt`, `argon2` | JWT RS256 access (15 min) + opaque rotating refresh |
| Rate limit | `@nestjs/throttler` + Redis storage | Per-route policies (APIEndpoint §35) |
| Logging | `pino` via `nestjs-pino` | JSON logs, request ID, PII redaction |
| Tracing / metrics | Now: terminal logs + `/admin/system/usage`. Hosted prototype: Render logs + UptimeRobot. Launch: OpenTelemetry → Prometheus + Grafana | `OTEL_ENABLED=false` in prototype |
| Errors | Sentry (free Developer plan) | |
| PDF | Prototype: print-ready HTML (Handlebars + Noto Sans Bengali web font), converted to PDF by the client (`PDF_RENDERER=client`). Launch: Playwright Chromium (`PDF_RENDERER=chromium`), in the API for single documents and in the worker for report jobs (B31) | Chromium doesn't fit in 512 MB |
| Excel / CSV | `exceljs`, `fast-csv` | |
| Push | Firebase Admin SDK (FCM) | |
| SMS | Provider adapter (SSL Wireless / Alpha SMS / BulkSMSBD) — **off while local** (`SMS_PROVIDER=fake`, OTP printed in the log); tester-code login belongs to the deferred hosted prototype | Interface + one adapter per provider |
| Payments | bKash Tokenized Checkout, Nagad, SSLCommerz adapters + `fake` adapter | Prototype: sandboxes / fake only (`PAYMENTS_MODE=sandbox`) |
| Weather | Provider adapter; prototype uses Open-Meteo (free, no key, non-commercial) | |
| Testing | Jest, Supertest, throwaway databases on the local PostgreSQL, local Memurai | |
| Hosting | **None now:** the app runs on the developer's machine (`EnvironmentAndDeployment.md` §1). Deferred: **Render Free** web service (Node runtime, Singapore) for the prototype; paid instances or any container host at launch | No Docker now; the launch container images (NFR-MNT-03) are written at launch |
| CI/CD | **None on GitHub.** GitHub stores the source only. Lint, tests, security scans and builds are the local check run on the developer's machine (`GitWorkflow.md` A0, A4). Deferred: GitHub Actions build check, migrations, deploy hook, hourly cron tick | |
| IaC | None (hosting deferred; dashboard setup documented in `../FreeTierDeployment.md` §5); Terraform optional at launch | |

---

## 3. High-Level Component Diagram

Logical view (target). Locally there is no load balancer; in the hosted prototype the load balancer is Render's edge, the api/worker/scheduler boxes are one process, there is no read replica, and "S3 storage" is Supabase Storage — deployment view in `../FreeTierDeployment.md` §1.

```
                  Mobile app (RN)    Next.js portal        SMS / Payment providers
                       │                   │                      │ (webhooks)
                       └──── HTTPS/JSON ───┴──────────┬───────────┘
                                                      ▼
                                       ┌──────────────────────────┐
                                       │ Load balancer / Nginx     │  TLS 1.2+, gzip/br,
                                       │ (API gateway role)        │  body limits, WAF rules
                                       └────────────┬─────────────┘
                                                    ▼
┌──────────────────────────────────────── api process (N replicas) ─────────────────────────────────────┐
│ Global: RequestId → Logger → Auth(JWT) → TenantContext → Throttler → Entitlement → Validation → Audit │
│                                                                                                       │
│  identity      tenancy      farms        batches      daily-records   sampling    water    eggs       │
│  inventory     health       sales        finance      contracts       alerts      reports             │
│  dealer        programmes   consents     prices       weather/risk    traceability billing            │
│  sync          media        notifications imports     audit           support/analytics  admin        │
│                                                                                                       │
│  Shared kernel: calculations (pure), i18n, money/decimal, units, clock, events (in-process bus)       │
└──────────┬─────────────────────────────┬────────────────────────────────┬────────────────────────────┘
           │ Prisma (RLS session vars)    │ BullMQ producers / cache        │ presigned URLs
           ▼                              ▼                                 ▼
   ┌───────────────┐              ┌───────────────┐                 ┌───────────────┐
   │ PostgreSQL    │◀── read ─────│    Redis      │                 │  S3 storage   │
   │ primary       │   replica    └───────┬───────┘                 └───────────────┘
   │ + read replica│                      │ queues
   └───────────────┘                      ▼
                         ┌─────────────── worker process (M replicas) ───────────────┐
                         │ alert-eval │ notify-push │ notify-sms │ schedule-gen       │
                         │ reports-pdf│ weather-fetch│ heat-risk │ price-aggregate    │
                         │ billing-renewal │ analytics-ingest │ churn-flags │ exports │
                         └───────────────────────────────────────────────────────────┘
                                         ▲
                         scheduler (1 replica, cron → enqueue)
```

---

## 4. Module Design

### 4.1 Layering inside every module

```
controller  →  application service  →  domain (pure)  →  repository (Prisma)
   (HTTP)        (use cases, txn)       (rules, calc)       (data access)
```

| Layer | May depend on | Must not |
|---|---|---|
| Controller | Service, DTOs | Prisma, other modules' internals |
| Service | Own repository, domain, other modules' **public service interfaces**, event bus | Other modules' repositories or tables |
| Domain | `@khamarpro/shared` (via `src/shared`), value objects | NestJS, Prisma, I/O |
| Repository | Prisma client (tenant-scoped) | Business rules |

Each module exposes `index.ts` with only its public service(s), DTO types, and events. An ESLint rule (`eslint-plugin-boundaries`) blocks deep imports across modules.

### 4.2 Module catalogue

| Module | Owns tables | Key responsibilities | SRS |
|---|---|---|---|
| `identity` | user, device, refresh_token, otp_request, recovery_code | OTP, password, tokens, devices, lockout | 4.2, NFR-SEC-01/03 |
| `tenancy` | tenant, membership, farm_access, invitation, access_grant | Tenants, roles, assignments, invites | 4.1, §3 |
| `consents` | consent, consent_request | Cross-tenant scopes, revocation | BR-10, NFR-SEC-10 |
| `farms` | farm, unit, unit_status_log, preparation, biosecurity_log, lease, ownership, unit_link | Farm/unit setup | 4.3 |
| `catalog` | species, breed, batch_template(+versions), symptom, mortality_cause, product, restricted_substance, unit_conversion, water_range, feed_table, alert_rule_default, heat_threshold | Expert-maintained reference data | FR-AUD-04 |
| `batches` | batch, stocking_line, batch_phase, batch_kpi (materialised), batch_transfer | Lifecycle, KPIs, template snapshot | 4.4 |
| `daily-records` | daily_record, daily_record_entry, mortality_detail, power_outage, late_entry_approval | Daily entry, merge, approvals | 4.5 |
| `sampling` | sample | Weights, CV, growth curve | 4.9 |
| `water` | water_reading, pond_treatment | Water quality | 4.8 (R1.0) |
| `eggs` | egg_record, egg_movement, layer_event | Layer production | 4.10 (R1.0) |
| `inventory` | inventory_item, stock_lot, stock_movement, purchase, purchase_line, stock_adjustment, stock_transfer, feed_mix | Stock, costing (FIFO/WAVG) | 4.6 |
| `health` | schedule_task, health_event, consultation, consultation_message, prescription | Schedules, treatments, withdrawal | 4.7 |
| `sales` | sale, sale_deduction, buyer, payment, payment_allocation, market_price_note | Sales, buyers, receipts | 4.11 |
| `finance` | expense, supplier, allocation_rule, budget, loan, loan_installment, worker, worker_txn, capital_txn, insurance_policy | Ledgers, profit, allocation | 4.12 |
| `contracts` | contract, contract_version, input_receipt, delivery, settlement, settlement_line, settlement_dispute | Contract farming | 4.13 |
| `dealer` | dealer_profile, dealer_link, dealer_ledger_entry, dealer_ledger_line, ledger_dispute, sponsored_seat, dealer_broadcast | Dealer workspace | 4.22 |
| `programmes` | programme, programme_enrolment, agent_assignment, agent_visit | NGO/agent mode | 4.23 (R1.0) |
| `prices` | price_report, market_price (aggregate), price_source | Price aggregation, BR-14 | FR-ADV-06/07 |
| `weather-risk` | weather_snapshot, heat_risk, loss_event, readiness_checklist | Heat stress, weather, losses | 4.25 |
| `alerts` | alert, alert_threshold_override, alert_checklist_state | Rule engine, inbox | 4.14 |
| `notifications` | notification, notification_pref, push_token, sms_message, sms_usage | Push/SMS/in-app dispatch | 4.18 |
| `reports` | report_job, export_file | Reports, PDFs, exports | 4.15 |
| `traceability` | trace_code | Trace codes, compliance | 4.24 (R1.0) |
| `billing` | plan, subscription, batch_charge, payment_txn, invoice, partner_code, partner_commission | Plans, entitlements, gateways | 4.19 |
| `sync` | sync_op_log, conflict_log (+ `sync_seq` on all syncable tables) | Push/pull | 4.17 |
| `media` | media, media_upload | Resumable uploads | FR-SYN-06 |
| `imports` | import_job, import_row_error | Excel/CSV import | 4.21 |
| `audit` | audit_log (partitioned) | Immutable audit | 4.20 |
| `support` | support_ticket, support_session, survey, survey_response | Help, tickets | 4.26 |
| `analytics` | analytics_event (separate schema) | Product analytics | FR-OPS-03 |
| `admin` | — (uses other modules' admin services) | Super-admin endpoints, MFA | Part D |

### 4.3 Shared kernel (`src/shared`)

Formulas, money, dates, enums, error codes and sync schemas come from the **`@khamarpro/shared`** package, which lives in this repo at `packages/shared` (npm workspace — `../SharedPackage.md`). Web and mobile install it from `shared-vX.Y.Z` tags of this repo, so offline KPIs on the phone use the exact same code. `src/shared` re-exports them and adds backend-only helpers.

| Folder | Contents |
|---|---|
| `calculations.ts` | Re-export of `@khamarpro/shared/calculations`: FCR, EPEF, SGR, HDP, CV, THI, credit markup, allocation, costing (tested against the `DomainModelAndBusinessRules.md` vectors in `packages/shared`) |
| `money.ts` | Re-export of `Money`/`Kg` (decimal.js, half-up) and formatters from `@khamarpro/shared` |
| `units/` | Unit conversion service (loads `unit_conversion` catalog) |
| `clock/` | `Clock` interface (injectable, for tests); Asia/Dhaka date helpers |
| `events/` | Typed in-process event bus + outbox for jobs (§6) |
| `i18n/` | Message catalog (bn/en), error code → message |
| `errors/` | `DomainError` with `code`, HTTP mapping |
| `pagination/` | Cursor encode/decode |

---

## 5. Request Pipeline

| Order | Component | Purpose |
|---|---|---|
| 1 | `RequestIdMiddleware` | Assign/propagate `X-Request-Id` |
| 2 | `nestjs-pino` | Structured logging with redaction (`mobile`, `otp`, tokens) |
| 3 | `JwtAuthGuard` | Verify RS256 JWT; skip for `@Public()` |
| 4 | `TenantContextGuard` (+ `TenantContextInterceptor`) | Read `X-Tenant-Id`, verify membership or access grant, build `RequestContext { userId, sessionId, deviceId, tenantId, tenantType, role, capabilities, farmAccess, lang }`. A guard, because Nest runs every guard before any interceptor and `RolesGuard` needs the context; the interceptor then runs the handler with it in `AsyncLocalStorage` |
| 5 | `ThrottlerGuard` | Per-route limits |
| 6 | `RolesGuard` + `@Capability('batch.close')` | RBAC (SecurityAndAccessControl §3) |
| 7 | `FarmScopeGuard`, then `ConsentGuard` + `@RequiresScope` (B32) | Verifies `farmId`/`unitId`/`batchId` in route is assigned; on routes for partners, that the farm tenant shares the scope |
| 8 | `EntitlementGuard` + `@Feature('profit_report')` | Plan limits / feature locks → 402; read-only subscription → 423 |
| 9 | `ValidationPipe` (whitelist, forbidNonWhitelisted, transform) | DTO validation |
| 10 | `IdempotencyInterceptor` | For `POST` with `Idempotency-Key`: replay stored response |
| 11 | Controller → Service (Prisma txn with RLS vars) | |
| 12 | `AuditInterceptor` | Writes audit rows for mutating calls (before/after captured in service) |
| 13 | `ResponseEnvelopeInterceptor` | `{ data, meta, warnings }` |
| 14 | `AllExceptionsFilter` | Error envelope (APIEndpoint §2) |

### 5.1 Tenant isolation (defence in depth)

1. **Application:** every repository method takes `RequestContext`; queries always include `tenant_id`.
2. **Database (RLS):** every tenant-owned table has `tenant_id` and an RLS policy. The Prisma client is wrapped so that each request runs inside a transaction that first executes:
   ```sql
   SELECT set_config('app.tenant_id', $1, true),
          set_config('app.user_id',   $2, true),
          set_config('app.role',      $3, true);
   ```
   Policies check `tenant_id = current_setting('app.tenant_id')::uuid` (and consent for cross-tenant reads, see `SecurityAndAccessControl.md` §5).
3. **DB role:** the app connects as `khamar_app` which is **not** the table owner and has `NOBYPASSRLS`. Migrations run as `khamar_owner`. Workers that must cross tenants (alert evaluation per tenant) set the tenant per job.

---

## 6. Events and Jobs

### 6.1 In-process domain events

Services publish typed events after commit (`DomainEvents.publishAfterCommit`):

| Event | Published by | Handled by |
|---|---|---|
| `batch.created` | batches | health (generate schedule; since B23 in the same transaction, through `BatchLifecycleService`), billing (per-batch charge), alerts (init) |
| `daily_record.saved` | daily-records | alerts (mortality, feed, heat), batches (KPI refresh) |
| `sample.saved` | sampling | alerts (weight lag), batches (KPI) |
| `health_event.saved` | health | sales (withdrawal cache). The stock is used in the same transaction (B23), not by this event |
| `sale.saved` | sales | batches (population/KPI), dealer (buy-back offset), prices (anonymised report if opted in) |
| `purchase.saved` | inventory | dealer (credit supply), alerts (low stock reset) |
| `consent.revoked` | consents | Not an event (B32): the revocation marker for the sync is written in the same transaction, and there is no cache |
| `batch.closed` | batches | reports (batch report), support (survey), analytics |

### 6.2 Transactional outbox

To avoid "DB committed but job not enqueued", jobs are written to `job_outbox` in the same transaction and a relay (in the worker) moves them to BullMQ. Jobs are idempotent (NFR-AVL-05) using a deterministic `jobId` (e.g. `alert-eval:${batchId}:${date}`). As built in B22 a row is deleted only when its job is done, so nothing is lost when Redis comes back empty (`BackgroundJobsAndIntegrations.md` §1.1).

Queues and schedules: `BackgroundJobsAndIntegrations.md`.

---

## 7. Data Architecture Summary

- One PostgreSQL database, shared schema, `tenant_id` everywhere + RLS (SRS §10.5).
- `daily_record`, `daily_record_entry`, `audit_log`, `analytics_event`, `water_reading` are plain tables in the prototype; they become **range-partitioned by month** (`pg_partman`) at launch when volume needs it. Keep `record_date`/`ts` in their indexes so the switch is a migration, not a redesign.
- Soft delete (`deleted_at`) for farms, batches, financial records; append-only tables for stock movements, dealer ledger, audit.
- Every syncable table has `id UUID` (client-generated v7 allowed), `version INT`, `sync_seq BIGINT` (global sequence via trigger), `created_at`, `updated_at`, `deleted_at`, `created_by`, `source`.
- `batch_kpi` is a table refreshed by the KPI service after each relevant event (not a Postgres materialized view, so it can be refreshed per batch).
- Read replica (launch only) serves reports, dashboards, and pull bootstrap; with `DATABASE_REPLICA_URL` unset the primary is used.

Full schema: `DatabaseSchema.md`.

---

## 8. Sync Service

Implements `../SyncProtocol.md`.

```
SyncController.push(dto)
  └─ for op in ops (sequential):
       ├─ if sync_op_log has op.opId → DUPLICATE (return cached result)
       ├─ handler = registry.get(op.entity)              // one handler per entity
       ├─ txn(RLS ctx = op.tenantId after access check):
       │     ├─ handler.authorize(ctx, op)               // role, farm, consent, closed batch
       │     ├─ handler.apply(op) → APPLIED | MERGED | CONFLICT_FLAGGED
       │     │     (reuses the same application service as the REST endpoint)
       │     └─ insert sync_op_log(opId, result)
       └─ catch DomainError → REJECTED(code)
SyncController.pull(since, limit)
  └─ ChangeFeedService: for each syncable entity, rows where sync_seq > since AND in scope,
     merged & ordered by sync_seq, limit; plus revokedScopes since token
```

Rule: **REST endpoints and sync handlers share the same application services**, so business rules exist once.

---

## 9. Calculations and KPIs

- `@khamarpro/shared/calculations` (re-exported by `src/shared/calculations.ts`) holds the pure functions with the formulas in `../DomainModelAndBusinessRules.md` §5.
- `BatchKpiService.refresh(batchId)` recomputes population, mortality %, cumulative feed, FCR, EPEF/SGR, feed days, cost to date, projected profit and writes `batch_kpi`. Triggered by events; debounced per batch (1 job per batch per 10 s).
- Profit (`FinanceService.batchProfit`) is computed on request from ledgers (direct + allocated) and cached in Redis for 60 s keyed by batch + `sync_seq` high-water mark.

---

## 10. Alert Engine

- Rules are data (`alert_rule_default` + overrides) → evaluated by `AlertEvaluator` with pluggable evaluators per `type`.
- Triggers: event-driven (`daily_record.saved`, `sample.saved`, `water_reading.saved`, `sale.attempted`) and scheduled (missing entry at cutoff, vaccination due, stock, expiry, heat forecast, renewals, credit due).
- Dedupe: unique open alert per `(tenant_id, type, batch_id|farm_id, dedupe_bucket)`.
- Delivery: `alert.created` → notifications module decides channels by severity, preferences, quiet hours (critical bypasses), SMS quota.
- Escalation job: critical unacknowledged after 2 h → owner/manager.
- AC-08: critical alert delivered within 2 minutes of sync → alert-eval queue has highest priority and a p95 SLO of 30 s.

---

## 11. External Integrations (adapters)

All integrations implement an interface in `src/integrations/<kind>/<kind>.port.ts` with one adapter per provider and a `fake` adapter for tests/local:

| Port | Adapters | Used by |
|---|---|---|
| `SmsPort` | `sslwireless`, `alphasms` (launch), `log` (prototype), `fake` (tests) | identity (OTP), notifications |
| `VoiceOtpPort` | provider TBD, `fake` | identity |
| `PushPort` | `fcm`, `fake` | notifications |
| `PaymentPort` | `bkash`, `nagad`, `sslcommerz`, `fake` | billing |
| `WeatherPort` | `openmeteo`, `fake` | weather-risk |
| `StoragePort` | `supabase` (prototype), `local` (dev/test), `s3` (later) | media, reports |
| `PdfRenderer` | `html` (prototype, `PDF_RENDERER=client`), `playwright` (launch) | reports, sales, finance |
| `EmailPort` | `log` (prototype), `smtp` (launch), `fake` | reports |

Retry with exponential backoff, circuit breaker (`opossum`), and per-provider timeouts (5 s default).

---

## 12. Non-Functional Design

| NFR | Design response |
|---|---|
| p95 ≤ 500 ms (NFR-PRF-01) | Indexes on `(tenant_id, batch_id, record_date)`; KPI table instead of on-the-fly aggregation; Redis caches for catalogs/prices; read replica for reports |
| 100k active batches, 50k DAU (NFR-PRF-05) | Stateless api; partitioned hot tables (launch); connection pooling (Supavisor/PgBouncer, transaction mode) — not reachable on free tiers, which target a pilot of a few hundred users |
| Reports ≤ 5 s (NFR-PRF-04) | Async jobs for PDF/XLSX; JSON reports from replica |
| 99.5% availability; RPO 15 min; RTO 4 h | Launch: managed Postgres with PITR, daily snapshots, quarterly restore drill. Prototype: waived — weekly encrypted dump (`../FreeTierDeployment.md` §4, §9) |
| Idempotent jobs (NFR-AVL-05) | Deterministic job IDs; `sent_notification` unique keys |
| Observability | Request ID across api → queue → worker; RED metrics per route; queue depth/latency dashboards; Sentry releases |
| Security | See `SecurityAndAccessControl.md` |

---

## 13. Configuration

12-factor; all config from environment, validated at boot with a Zod schema (`src/config/env.schema.ts`). Feature flags in `feature_flag` table (cached) for staged rollouts (e.g. `voice_otp`, `fish_module`). Full variable list: `EnvironmentAndDeployment.md`.

---

## 14. Architecture Decision Records (ADR)

Stored in `docs/adr/NNNN-title.md`. Initial ADRs:

| ADR | Decision |
|---|---|
| 0001 | Modular monolith in NestJS; roles api / worker / scheduler, one process in the prototype |
| 0002 | PostgreSQL RLS + application tenant filter (defence in depth) |
| 0003 | Prisma ORM with raw SQL migrations for RLS/partitions/triggers |
| 0004 | Client-generated UUID v7 IDs for idempotent offline sync |
| 0005 | Global `sync_seq` change feed instead of CDC |
| 0006 | Money/weight as NUMERIC and decimal strings in JSON |
| 0007 | Transactional outbox for jobs |
| 0008 | Expert-owned catalog data, versioned, copied into batch at creation |
| 0009 | Documents as print-ready HTML; PDF by client in prototype, headless Chromium in worker at launch |
| 0010 | Consent-scoped cross-tenant access enforced in RLS |
| 0011 | Free-tier prototype hosting: Vercel Hobby + Render Free + Supabase Free; no paid services until launch (hosting itself deferred since 26 Dec 2026, ADR 0012) |
| 0012 | Local build, no hosting: complete the project on the developer's machine; GitHub stores the full source and runs no workflows; hosting (0011) starts only when the owner decides |

---

## 15. SRS v1.0 Module Expansion

The modular monolith remains one deployment/codebase and one PostgreSQL database. Add modules behind public application interfaces; do not introduce per-species services or ledgers.

| Module | Responsibility |
|---|---|
| `farm-activities` | Species/purpose enablement, unit/pasture configuration and entitlements |
| `livestock` | Permanent cattle/goat/sheep identity, breed, identifier, group/flock, movement, weight, pedigree, valuation and lifecycle |
| `reproduction` | Heat, service/AI, pregnancy, birth/multiple offspring, newborn care, weaning and analytics using species profiles |
| `goats` / `sheep` | Species-specific terminology, validation and dashboards only; shared data/services remain in livestock/reproduction |
| `grazing` | Pasture, rotation, intake basis and group/animal grazing records |
| `dairy` | Shared cattle/goat/sheep lactation and milk services for enabled activities |
| `wool` | Optional shearing, wool lots/movements/quality/sales |
| `procurement` | Requests, orders, receipts, invoices, returns and supplier performance |
| `workforce` | Employees, attendance, tasks, payroll/advances and cost dimensions |
| `assets` | Asset register, assignment, maintenance, depreciation and disposal |
| `accounting` | Chart, periods, balanced/idempotent journals, subledgers, allocation and statements |
| `subscriptions` | Versioned plans, billing, verification, grace/expiry and effective entitlements |
| `platform-admin` | Tenant lifecycle, catalogues, announcements, health/jobs/backups and scoped support grants; no implicit tenant-data access |

### 15.1 Transaction boundaries

Birth plus offspring/population/valuation/tasks, goods receipt plus stock/animal/asset/payable source, sale plus product/animal/receivable/COGS, payroll plus allocation/journal, and mortality plus lifecycle/loss are atomic. External messages/jobs use the transactional outbox. Stable source keys make retries idempotent.

### 15.2 Dependency direction

Species extensions depend on common livestock and shared services. Inventory, accounting, audit, sync, reports and notification never depend on a species UI module. `platform-admin` may manage metadata and grants but cannot call tenant repositories without a validated tenant-approved support context.

### 15.3 New ADRs required

- ADR 0012: common livestock identity with cattle compatibility migration.
- ADR 0013: balanced journal/posting-source architecture.
- ADR 0014: generalized farm product lot/movement ledger.
- ADR 0015: server-authoritative entitlement and payment-verification model.
- ADR 0016: tenant-approved platform support access without global data bypass.
