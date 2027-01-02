# KhamarPro Backend — Background Jobs and Integrations

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.10 (3 Jan 2027) — §1.1 the queue `dealer-invites` (B33) (1.9 (1 Jan 2027) — §8 documents as built in B31 (1.8 (1 Jan 2027) — §1, §2 and §3 the queue `expense-allocation` (B29) (1.7 (31 Dec 2026) — §3 the job `SALE_BLOCKED` (B28) (1.6 (31 Dec 2026) — §4.1 notifications and escalation as built in B27 (1.5 (31 Dec 2026) — §1.1, §2 and §3 the alert checks as built in B26 (1.4 (30 Dec 2026) — §1.1 and §2 queues, outbox, worker, scheduler and `cleanup` as built in B22 (1.3 (29 Dec 2026) — `media-process` is done inside `complete` since B17; `cleanup` also removes the chunks of abandoned uploads (1.2 (26 Dec 2026) — no Docker: Redis is the local Memurai (1.1, 26 Dec 2026: local build, no hosting: the free-tier settings apply to the local process; the external cron tick is deferred; 1.0, 12 Dec 2026))))))))) |
| Source | SRS §4.14, 4.18, 4.19, 4.25, FR-ADV-04/06, §10.1, §10.4, §10.6, NFR-AVL-05 |
| Related | `KhamarProBackendArchitecture.md` §6, §10, §11 |

---

## 1. Queues

All queues use BullMQ on Redis. Defaults: `attempts: 5`, exponential backoff starting at 10 s, `removeOnComplete: 1000`, `removeOnFail: 5000`. Every job has a **deterministic `jobId`** so duplicates are dropped (NFR-AVL-05).

**Free-tier settings (used now on the local stack, and later on the hosted prototype)** — see `../FreeTierDeployment.md` §3:
- Workers run inside the single local process (later the single Render process; `PROCESS_ROLES` includes `worker`). Concurrency is capped at **2 per queue** (the numbers below are launch values).
- Treat Redis as small and non-persistent (the local Memurai now; Render Key Value Free, 25 MB, when hosted). Use `removeOnComplete: 100`, `removeOnFail: 500`; job payloads carry IDs only. After a restart the outbox relay re-enqueues every unsent `job_outbox` row, so no work is lost.
- `notify-sms` is disabled (`SMS_ALERTS_ENABLED=false`); `report`/`pdf` produce HTML or XLSX/CSV only (`PDF_RENDERER=client`); `partition-maintenance` is not registered.

| Queue | Producer | Job ID pattern | Concurrency / worker | Priority | SLO |
|---|---|---|---|---|---|
| `outbox-relay` | DB `job_outbox` | — | 1 | — | ≤ 2 s lag |
| `alert-eval` | `daily_record.saved`, `sample.saved`, `water_reading.saved`, crons | `alert:{type}:{batchId\|farmId}:{bucket}` | 20 | 1 (highest) | p95 ≤ 30 s (AC-08: ≤ 2 min end-to-end) |
| `notify-push` | alerts, reminders, digests | `push:{notificationId}` | 50 | 1–5 by severity | ≤ 30 s |
| `notify-sms` | alerts, OTP*, reminders, digests | `sms:{notificationId}` | 20 (provider TPS-limited) | 1–5 | Critical ≤ 60 s |
| `kpi-refresh` | daily/sample/sale/health events | `kpi:{batchId}` (debounced 10 s) | 20 | 3 | ≤ 30 s |
| `expense-allocation` (B29) | batch figures or power outage changed, cron | `expense:batch:{batchId}` (debounced 10 s), `expense:outage:{id}` | 1 | 3 | ≤ 1 min |
| `schedule-gen` | `batch.created`, template accept | `sched:{batchId}:{templateVersion}` | 5 | 3 | ≤ 1 min |
| `report` / `pdf` / `export` | user requests | `report:{jobId}` | 4 (Chromium memory); prototype 1 | 4 | ≤ 5 s JSON, ≤ 60 s PDF |
| `weather-fetch` | cron | `wx:{gridCell}:{hourBucket}` | 5 | 3 | — |
| `heat-risk` | after weather fetch | `heat:{farmId}:{date}` | 10 | 2 | Alert ≥ 12 h before peak (AC-19) |
| `price-aggregate` | price report saved, cron | `price:{district}:{product}:{date}` | 5 | 3 | ≤ 5 min |
| `billing-renewal` | cron | `renew:{subscriptionId}:{dueDate}:{offset}` | 5 | 4 | — |
| `analytics-ingest` | `/analytics/events` | batch | 5 | 5 | — |
| `churn-flags` | cron | `churn:{date}` | 1 | 5 | — |
| `media-process` (not needed so far: B17 checks and converts inside `complete`) | upload complete | `media:{mediaId}` | 5 | 4 | — |
| `partition-maintenance` (launch only) | cron | `partman:{date}` | 1 | 5 | — |
| `cleanup` | cron | `cleanup:{kind}:{date}` | 1 | 5 | — |

\* OTP SMS are sent **synchronously** from the auth request with a 5 s timeout and queued only on retry, so users aren't waiting on queue latency.

### 1.1 As built (B22)
- **These queues exist:** `kpi-refresh`, `cleanup`, `alert-eval` (B26, §3), `notify-alert`, `notify-push` and `notify-sms` (B27, §4.1). Since B29 also `expense-allocation`, since B33 `dealer-invites`: a farm signed up, so the dealers that invited its number before ask it now. Every other queue is added to `src/jobs/queue-names.ts` by the step that needs it.
- **`OutboxService.enqueue(tx, queue, payload, { jobId, delayMs })` is the only way to start a job.** It writes a `job_outbox` row in the transaction of the caller and never touches Redis, so the API works without Redis.
- **`jobId` names the work** (table above) and is unique among the *unsent* jobs of a queue: a second request adds nothing until the first is sent. The time stays that of the first request (debounce). The id of the job in BullMQ is the id of the row, because BullMQ drops a repeated id for as long as it remembers the finished job.
- **The relay** (`WorkerRunner`, worker role) looks for due jobs every second (instead of LISTEN/NOTIFY, which Prisma does not have) and marks a row as sent only once Redis has the job. Several workers do not get in each other's way (`SKIP LOCKED`).
- **The row is deleted when the job is done.** After every reconnect and once a minute, sent rows are compared with Redis; what Redis has lost is queued again. A job can therefore run twice: **processors must be idempotent.**
- **Failures:** 5 attempts, exponential from 10 s. After the last one the row stays with `failed_at` and the name or code of the error (never its text) for 30 days.
- **A processor** is registered by its module (`JobRegistry`, in `processors/`). A job of one tenant runs in that tenant (`tenantJobDb`); only the relay, the scheduler and `cleanup` use the role `SYSTEM`.
- **`kpi-refresh`** is requested with every change of the figures of a batch, 10 s later at most once. The write itself already stores the figures; the job computes them again and writes only what differs, so devices do not get the same row twice.
- **Shutdown:** running jobs may finish for 10 s; the rest is taken up after the restart.

---

## 2. Scheduled Jobs (scheduler role, Asia/Dhaka)

`CronRunner` owns the table below. Each job has a cron expression; `tick()` computes the latest slot that is due, inserts `cron_run (job, slot)` (unique), and enqueues the job only if the insert succeeded. This makes the schedule safe to trigger from several places:
- **In-process timer** every 60 s while the scheduler role is running (now: the local process; later: the Render process).
- **External tick** `POST /api/v1/internal/cron/tick` (header `X-Cron-Secret`). The endpoint is built now and can be called by hand; the hourly GitHub Actions `cron-tick.yml` that calls it is deferred until hosting.
- **Catch-up:** if the service was down, the next tick runs each missed job once for its latest missed slot (not once per missed slot). Jobs with a time-of-day promise (`MISSING_ENTRY` at 20:00, digest at 21:00) skip a slot that is more than 3 h late rather than notify at night.

| Cron (Dhaka) | Job | Purpose | SRS |
|---|---|---|---|
| none: a delayed job per critical alert (B27) | `alert-eval: ESCALATE` | Critical unacknowledged > 2 h → escalate | FR-ALT-05 |
| `0 */3 * * *` | `weather-fetch` | 72 h forecasts per grid cell with active farms | FR-ADV-04 |
| `30 */3 * * *` | `heat-risk` | Compute forecast THI per farm → alerts | FR-RSK-01 |
| `0 7 * * *` | `alert-eval: VACCINATION_DUE / OVERDUE / SAMPLING_DUE` | Due within 2 days / today / overdue | FR-HLT-03, FR-SMP-07 |
| `0 8 * * *` | `alert-eval: LOW_STOCK, EXPIRY` | | FR-INV-05 |
| `0 9 * * *` | `alert-eval: DEALER_CREDIT_DUE, PAYMENT_DUE, RENEWALS` | | §8.7 |
| `0 20 * * *` (tenant-configurable cutoff) | `alert-eval: MISSING_ENTRY` | No daily record today | FR-DLY-06 |
| `0 21 * * *` | Daily owner digest (push / SMS-only users) | | FR-ALT-06, FR-NOT-06 |
| `0 9 * * 5` | Weekly summary | | FR-ALT-06 |
| `*/10 * * * *` | `price-aggregate` | Recompute today's market prices | FR-ADV-06 |
| `0 10 * * *` | `alert-eval: PRICE_MOVE` | > 10% vs 7-day avg | §8.7 |
| `0 10 * * *` | `billing-renewal` | Reminders at 7/3/1 days; grace → read-only | FR-BIL-03 |
| `0 2 * * *` | `churn-flags` | No record 3 days on active batch; no new batch 21 days after close | FR-OPS-06 |
| `0 2 * * 1` | Weekly churn-risk list to dealers/agents/support | | §16.5 |
| `0 3 * * *` | `partition-maintenance` (launch only) | pg_partman | §6.6 |
| `30 3 * * *` | `cleanup` | Expire `sync_op_log` > 30 d, idempotency keys > 24 h, abandoned uploads (`media_upload.expires_at`) with their chunks, OTP > 1 d, `cron_run` > 30 d; prototype also `analytics_event` > 90 d, `notification` > 90 d, `exports/` files > 7 d (free-limit budget) | |
| `0 4 * * *` | `expense-allocation` | B29. Shares of costs whose period runs or ended in the last 7 days, one transaction per farm | FR-FIN-02 |
| `0 5 1 * *` | SMS usage rollover | | FR-NOT-03 |

**As built (B22).** Definitions are in `src/jobs/crons.ts`; each step adds its own. `cleanup` (B22) and the three alert checks (B26, §3) exist so far. The slot and the outbox row are written in one transaction. `cron_run.status` is `ENQUEUED`, then `DONE` or `FAILED`; a slot that came too late is `SKIPPED`. `cleanup` runs the tasks the modules registered with `CleanupService`; one failing task does not stop the others, and the job is then tried again. It deletes ops > 30 d, unfinished uploads 24 h after their last request, OTPs and recovery attempts > 1 d, failed jobs > 30 d and `cron_run` > 30 d, but never the latest slot of a job (a monthly job would run again). Notifications > 90 d since B27. Idempotency keys, events and exports join with their tables. The relay is a loop of the worker, not a cron job.

At launch the scheduler runs as a single replica; the `cron_run` unique key (not a Redis lock) prevents double-firing, so it survives Redis restarts. Jobs are idempotent anyway.

---

## 3. Alert Pipeline

```
event / cron
   │
   ▼
alert-eval job { type, tenantId, batchId|farmId, triggerRef }
   │  load effective thresholds (batch → farm → tenant → template → platform)
   │  run evaluator(type) → Signal | null
   ▼
AlertService.raise(signal)
   │  dedupe_key = type + scope + bucket ; upsert open alert
   │  attach checklist / suggestions / disclaimer (from catalog)
   ▼
alert.created → NotificationRouter
   │  recipients: users with farm access & role relevant to type
   │  channels: prefs ∩ severity policy ; quiet hours (critical bypass) ; SMS quota
   ▼
notify-push / notify-sms jobs (one per recipient-channel, idempotency_key = alertId+userId+channel)
```

**Severity → channel policy (default):**

| Severity | Push | SMS | In-app |
|---|---|---|---|
| CRITICAL | ✔ | ✔ (even in quiet hours) — prototype: ✖ | ✔ |
| WARNING | ✔ | Only if user has no push token in 7 days or is SMS-only | ✔ |
| INFO | ✔ (respect quiet hours) | ✖ (digest only) | ✔ |

**A refused sale (B28)** saves a job `alert-eval: SALE_BLOCKED` in a transaction of its own (`TenantPrismaService.runApart`), because that of the sale is rolled back. The job reads the withdrawal period again before it raises `WITHDRAWAL_CONFLICT`.

**As built (B26), up to the alert itself; notifications: §4.1.**
- **After a change:** a job per batch (`alert:batch:{batchId}`) or per farm stock (`alert:stock:{farmId}:{itemId}`), 2 s later at most once. It checks all types of the batch or farm, from what is saved then. The row of a waiting job is a lock until the transaction ends, so a job is named only by something the transaction has locked already.
- **Scheduled:** `alerts-batches` 07:00, `alerts-stock` 08:00, `alerts-missing-entry` every full hour (the cutoff differs per tenant, farm and batch; at most 3 h late). A scheduled job first makes one job per tenant.
- **Reminders** (due, overdue, weighing, expiry) are raised only by the morning checks; a change can end them at once.
- **One check at a time** per batch or farm (advisory lock), and the index `alert_dedupe` as the last guard. Repeating a check writes nothing.

**Auto-resolve:** evaluators can resolve alerts when the condition clears (e.g. water back in range, stock replenished).

---

## 4. Notifications

| Channel | Implementation | Notes |
|---|---|---|
| Push | Firebase, data + notification payload, `android.priority=high` for critical, collapse key per alert | Invalid tokens removed on `registration-token-not-registered` |
| SMS | `SmsPort` adapter; masked sender `KhamarPro`; UCS-2 for Bangla | Track segments for quota; DLR webhook updates status. **Prototype: `SMS_PROVIDER=log`** — messages are written to the log, nothing is sent |
| In-app | `notification` rows; `GET /notifications` (B27: not in the sync; the alerts are) | |
| WhatsApp (R1.0) | Approved BSP provider adapter, template messages only | FR-NOT-05 |
| Email | Reports/invoices for accountants | Prototype: `EMAIL_PROVIDER=log` |

Templates: `S-01` admin-managed SMS templates (`sms_template` table: key, lang, body, segment_count, version). Rendered with ICU messageformat; numerals per recipient preference.

### 4.1 As built (B27)
- **Flow:** a new alert puts a `notify-alert` job into its own transaction. That job finds out who is told and writes one `notification` per person and channel, each with a `notify-push` or `notify-sms` job. Doing it twice changes nothing.
- **Who:** members and consultants with a live grant who may work on alerts (`alert.handle`), see the place and may read that type. So accountants and contract officers are not told, only find it in the list of alerts. A vet hears of critical alerts only.
- **Push:** when the person wants it and is signed in on a device with a token.
- **SMS:** only with `SMS_ALERTS_ENABLED=true` and when the person wants it. For critical alerts always; for warnings and a vaccination that is due only when no device with push was used in the last 7 days. Vaccinations are an exception to the table above, because FR-HLT-03 asks for reminders by SMS.
- **In the app:** always, at once.
- **Quiet hours** hold back everything but critical alerts until they are over. Before sending, the job looks again: `SKIPPED` with `ALERT_OVER` (resolved, or acknowledged when not critical), `NO_ACCESS`, `NOT_WANTED`, `NO_DEVICE`, `SMS_OFF` or `QUOTA`.
- **Quota:** the parts of an SMS are taken from the month before sending and given back when it never goes out. Over the quota only the SMS is left out.
- **Failures:** 5 tries, then `FAILED` with a code. A push counts as sent when one device got it. A token Firebase no longer knows is forgotten. If the process dies between sending and saving, a message goes out twice.
- **Escalation:** each critical alert, and each snooze of one, puts a job 2 hours ahead. It tells OWNER and MANAGER once, unless somebody has acknowledged or resolved the alert.
- **Firebase** is called over its HTTP v1 API without the Admin SDK (`PUSH_PROVIDER=fcm`). It was tested against a stand-in only; a real project and key are still needed.
- **Texts** are in the code (`LocalizationGuide.md` §8) until admins can edit them (B44).

**Inbound SMS (R1.0, S-02, S-06, S-08; disabled in the prototype — feature flag `inbound_sms`):**

| Pattern | Action |
|---|---|
| `DAM` / `দাম` | Reply with district prices (BR-14) |
| `<int> <decimal>` e.g. `3 2.5` | Create daily-record **draft** for the sender's single active batch (or ask which) → owner confirms in app (FR-NOT-07) |
| `NA` / `না` reply to agent-entry SMS | Mark agent entry disputed (S-08) |
| `STOP` | Opt out of promotional/dealer broadcasts |

---

## 5. Weather and Heat Stress

1. Group active farms into ~0.1° grid cells to limit provider calls.
2. Fetch hourly temperature, RH, precipitation, cloud cover for 72 h; store `weather_snapshot` per farm (copy from cell).
3. Compute THI per hour with the configured formula (`heat_threshold.formula_id`), find max and time.
4. Resolve band by species and batch age; if band ≥ ALERT and an active poultry batch exists → `HEAT_STRESS` alert with checklist (fans, water, feeding time, stocking, generator readiness).
5. Deliver at least 12 h before forecast peak (AC-19): the 3-hourly fetch + 30 min compute satisfies this for 72 h forecasts.
6. Recorded shed temperature/humidity in daily records also trigger evaluation (measured heat).
7. Low-oxygen risk for ponds (R1.0, FR-WTR-07): cloudy + warm + calm forecasts + high stocking density.
8. Extreme weather (R1.0): ingest official warnings feed per district where available; manual admin entry otherwise.

Provider adapter must tolerate outages: keep last snapshot; mark weather card "updated X hours ago".

Prototype provider: Open-Meteo (free, no API key; non-commercial terms — switch to a paid plan or another provider before charging customers). Grid-cell batching keeps calls far below its daily limit.

---

## 6. Market Prices (FR-ADV-06/07, BR-14)

```
price_report (farmer sale opt-in, farmer note, dealer report, public source, admin)
   │ validate (unit normalisation to per kg / per 100 eggs / per piece)
   │ outlier check: |price − rolling median| > 3 × MAD → status OUTLIER (held for SA-16 moderation)
   ▼
price-aggregate (district, product, date)
   │ independent reports = distinct reporter tenants
   │ publish if count ≥ 3 OR has verified dealer/public source
   │ median, min, max, trend vs 7-day avg
   ▼
market_price → GET /prices, sync pull (7 days, user's districts), SMS "DAM"
```

Farmer sales contribute only if the tenant opted in; contribution stores no tenant identity in `market_price`.

---

## 7. Billing

| Flow | Steps |
|---|---|
| Checkout | `POST /billing/checkout` → create `billing_payment(PENDING)` → provider adapter returns redirect URL (bKash/Nagad/SSLCommerz) or bank instructions. Prototype (`PAYMENTS_MODE=sandbox`): bKash/SSLCommerz sandboxes if configured, otherwise the `fake` adapter's page with "Simulate success / failure"; Nagad hidden |
| Callback | Webhook → verify with provider API → mark PAID → activate subscription / batch charge → issue VAT invoice (PDF job) → partner commission row |
| Per-batch | `batch.created` → `batch_charge(PENDING_PAYMENT)` unless sponsored seat or active monthly plan covers it; batch usable during a configurable grace (e.g. 3 days) then write-locked (read allowed) |
| Renewal | Reminders 7/3/1 days with one-tap SMS payment link; on expiry → `GRACE` (7 days) → `READ_ONLY` (423 on writes); never delete data |
| Dealer collection | Dealer records cash collected → creates `billing_payment(method=DEALER_COLLECTED)` → dealer settles with KhamarPro monthly |
| Sponsored seats | Dealer/programme buys N seats → assigns to linked farmer tenants → entitlement service treats as active plan |

**Entitlement service** (`billing/entitlements.service.ts`) answers `can(tenantId, feature)` and `limit(tenantId, key)` from plan + seats + overrides; cached 60 s; invalidated on payment.

---

## 8. Reports and PDFs

- Report runners registered by code (`reports/runners/<code>.runner.ts`) with `filtersSchema`, `requiredCapability`, `requiredFeature`, `run(filters, ctx) → rows`.
- JSON format runs inline (on the read replica at launch, on the primary in the prototype) when estimated rows < 5,000; otherwise `202` + job.
- Documents: runner output → Handlebars template → **HTML** (A4 print CSS, Noto Sans Bengali `@font-face`, footer "Generated by KhamarPro on …").
  - `PDF_RENDERER=client` (prototype): the HTML is the deliverable. Endpoints ending in `.pdf` have an `.html` twin; `.pdf` returns `501 PDF_RENDERER_DISABLED`; `format: PDF` report jobs store `.html`. Web prints it (browser "Save as PDF"); mobile converts it with `expo-print` (`printToFileAsync`).
  - `PDF_RENDERER=chromium` (launch): Playwright `page.pdf()` on the same HTML.
  - **As built (B31):** one template, `integrations/pdf/templates/document.hbs`; each module describes its page as a `PrintDocument` in its `documents/` folder, and `DocumentsService` sends it. The font is inside the page as a data URI, because the phone turns the page into a PDF without knowing its address. Single documents (memo, receipt, profit, cash book, incident) are made when they are asked for, so their PDF comes from the API process, not from a job; report jobs (B40) use the worker. The browser is `playwright-core` with the one at `CHROMIUM_PATH`; scripts and network are off.
- XLSX via `exceljs` (streaming writer); CSV via `fast-csv`.
- Output stored via `StoragePort` (`./.storage/exports` locally, Supabase bucket `exports` when hosted; deleted after 7 days by `cleanup`); `report_job.media_id` → signed URL.
- Launch only: one Chromium browser per worker, new context per job, 60 s timeout, max 4 concurrent.

---

## 9. Integration Adapter Contract

```ts
// src/integrations/sms/sms.port.ts
export interface SmsPort {
  send(msg: { to: string; text: string; unicode: boolean; priority: 'otp' | 'critical' | 'normal'; ref: string })
    : Promise<{ providerMessageId: string; segments: number }>;
  parseDeliveryReport(body: unknown): { providerMessageId: string; status: 'DELIVERED' | 'FAILED'; at: Date };
}
export const SMS_PORT = Symbol('SMS_PORT');
```

Rules for every adapter:
1. Timeouts (5 s default), retries only for idempotent calls.
2. Circuit breaker; when open, jobs are delayed, not dropped.
3. Map provider errors to `IntegrationError { provider, code, retryable }`.
4. Log request/response metadata, never secrets or full mobiles.
5. A `fake` adapter that records calls for tests and local dev (`SMS_PROVIDER=fake` prints to console), and a `log` adapter for the prototype that logs a masked summary and sends nothing.
6. Contract test per adapter against the provider sandbox, run nightly (not on every PR).

---

## 10. Observability for Jobs

The thresholds below are launch alerting rules. In the prototype there is no metrics stack: `GET /admin/system/usage` shows queue depths, failed jobs, last `cron_run` per job, outbox lag, DB and storage size; failures go to Sentry.

| Metric | Alert threshold |
|---|---|
| `queue_waiting{queue}` | alert-eval > 500 for 5 min |
| `job_duration_seconds{queue}` p95 | alert-eval > 30 s |
| `job_failed_total{queue}` rate | > 5% over 15 min |
| `sms_delivery_failure_ratio` | > 10% over 1 h |
| `outbox_lag_seconds` | > 30 s |
| `weather_fetch_age_hours` | > 6 h |
| `price_publish_age_minutes` | > 60 min during 06:00–20:00 |

Bull Board UI mounted at `/admin/queues` (super admin + MFA) in prototype, staging and production.

## 11. SRS v1.0 Added Jobs and Integration Rules

- Species-aware reproduction reminders: heat/service/check, expected calving/kidding/lambing, postpartum, newborn and weaning.
- Grazing/pasture rotation, shearing/wool, feed/weight, payroll, loan, asset-maintenance and subscription reminders with duplicate suppression.
- Accounting posting/reconciliation and entitlement-expiry jobs use stable time-slot/source keys and transactional outbox records.
- Payment callbacks verify signatures and never activate a subscription from an unverified or fake production result.
- Platform health/job/backup views redact tenant payloads. Queue UI access does not grant tenant-data access; exceptional inspection requires a support grant and audit.
