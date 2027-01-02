# Changelog

All notable changes to the backend and `@khamarpro/shared`. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer. `@khamarpro/shared` releases are tagged `shared-vX.Y.Z` (docs/SharedPackage.md §4).

## [Unreleased]

### Added — B33 dealer workspace (3 Jan 2027)

- A dealer keeps a shop profile and staff, invites farmers by mobile number (SMS and consent request, also for numbers that sign up later) and sees what they share (FR-DLR-01, FR-DLR-02).
- One account per dealer and farm, read by both in the same words: goods on credit with the markup over the cash price, payments, buy-backs, discounts, adjustments. Lines are never changed, only reversed (FR-DLR-03, FR-DLR-04, BR-11, AC-16).
- The owner of the farm disputes a line; the dealer answers (FR-DLR-06).
- Sales with `channel: DEALER_BUYBACK` take off what the farm owes, and count once although both sides write them down (FR-SAL-13).
- Batches with `fundingType: DEALER_CREDIT` name their dealer (FR-BAT-14).
- Links and accounts in the offline sync of both sides; the queue `dealer-invites`.
- `@khamarpro/shared` 0.23.0: capabilities of dealers, enums, sync entities.
- Migration `20270102150000_dealer`.

### Added — B32 consents (2 Jan 2027)

- An owner decides which partner (dealer, programme, contract company) sees what: answer requests, choose scopes and farms, change them, revoke (FR-DLR-02, BR-10).
- A revoked consent ends the access with the next request and empties the partner's devices at the next sync (NFR-SEC-10, AC-17).
- `@RequiresScope` and `ConsentGuard` for the routes of partners, and the database views `consented_*`, which hold the shared columns only and never costs.
- The owner's consents in the offline sync.
- `@khamarpro/shared` 0.22.0: `GranteeType`, `shareableScopes`, `consentScopes`, sync entity `consent`.
- Migration `20270102090000_consents`.

### Added — B31 printed documents (1 Jan 2027)

- A4 pages to print, in Bangla or with `?lang=en` in English: sales memo (FR-SAL-05), payment receipt (FR-SAL-06), profit of a batch, cash book, and the incident summary for the livestock or fisheries office (FR-HLT-17).
- Every page is there as `.html`. The `.pdf` answers 501 unless `PDF_RENDERER=chromium`; then the server makes it with Chromium (`CHROMIUM_PATH`).
- `incidentPdfUrl` of a suspected disease names its summary.
- New packages: `handlebars`, `playwright-core` (without a browser) and the font `@fontsource/noto-sans-bengali` (OFL).
- `@khamarpro/shared` 0.21.0: `KG_PER_MAUND`.

### Added — B30 profit and cash book (1 Jan 2027)

- Profit of a batch with costs by category, cost per kg and per animal and break-even price, with or without the share of common costs (FR-FIN-03, AC-02).
- For a running batch: what it would earn at a given price per kg.
- What goods on credit cost more than in cash.
- A closed batch shows how its costs changed after closing.
- Cash book of a farm with opening and closing balance per day and account (FR-FIN-06).
- Batch KPIs: `breakEvenPricePerKg` is filled in.
- `@khamarpro/shared` 0.20.0: `projectedProfit`; `batchProfit` also gives the cost per animal.
- Migration `20270101150000_batch_closing_cost`.
- Fixed: a payment lists what it settled in the order it was settled, oldest debt first. The order was random since B28.

### Added — B29 expenses and suppliers (1 Jan 2027)

- Record expenses with 17 categories, for one batch or shared by the batches of a farm, shed or pond (FR-FIN-01). Shared costs follow DAYS, AREA or POP_DAYS, day by day; the owner chooses the rule per category (FR-FIN-02).
- The queue `expense-allocation` keeps the shares right after changes and every night. Generator fuel now counts in the cost of the batches (FR-DLY-13).
- Payments to suppliers, supplier ledger, credit age and overdue amounts (FR-FIN-04, FR-FIN-08).
- The owner can cancel a wrong purchase: stock, feed costs and debts are worked out again without it.
- Batch KPIs: `expenseCost` and `overheadCost`, both in `costToDate`.
- Expenses, payments to suppliers and cancelled purchases in the offline sync.
- Payments moved from the sales module to a module of their own.
- `@khamarpro/shared` 0.19.0: `SharedRule`, `defaultAllocationRule`, capabilities `purchase.cancel` and `allocation_rule.manage`.
- Migration `20270101090000_expenses`; it makes payments for what was already paid on purchases.

### Added — B28 sales and buyers (31 Dec 2026)

- Record sales with farm, buyer and settlement weight, deductions and money received (FR-SAL-01, -03, -04, -12); sold animals leave the batch, and a closed batch gets its FCR and EPEF from them (AC-01).
- A sale within an approved withdrawal period is refused unless the owner gives a reason; medicines without approved data need a confirmation (AC-06, AC-24). `POST /batches/{id}/sales/preflight` tells before.
- Buyers, payments that settle the oldest debts or chosen sales, advances, ledger and aging (FR-SAL-02, FR-SAL-06).
- Wrong sales and payments are cancelled with a reason and stay visible.
- Alert `WITHDRAWAL_CONFLICT` (FR-SAL-07). Alerts and power outages no longer count sold animals as alive.
- Buyers, sales and payments in the offline sync.
- `@khamarpro/shared` 0.18.0: `saleGross`, `dueAging`, payment enums, capabilities `sale.cancel`, `payment.manage`, `payment.cancel`. The text of `POPULATION_EXCEEDED` fits sales too.
- Migration `20261231230000_sales`.

### Fixed — members without any farm (31 Dec 2026)

- A member who was invited without a farm, or lost the last one, saw the batches and alerts of every farm of the tenant, also in the sync of a worker's phone. They now see none.

### Added — B27 notifications (31 Dec 2026)

- People are told about alerts by push, SMS and a list in the app, in their language (FR-NOT-01, FR-ALT-03). SMS alerts are off unless `SMS_ALERTS_ENABLED=true`.
- `POST /me/push-tokens`, `GET /notifications`, `POST /notifications/read`, `GET`/`PUT /notification-preferences`, `GET /sms-usage`.
- Preferences by channel and type, quiet hours, a monthly SMS quota (FR-NOT-02, FR-NOT-03).
- A critical alert nobody reacts to for 2 hours goes to the owner and the managers again (FR-ALT-05); `escalatedAt` in the alert.
- `PUSH_PROVIDER` (`fake`, `log`, `fcm`); Firebase over its HTTP v1 API.
- `@khamarpro/shared` 0.17.0: `smsSize`, `NotificationChannel`, `NotificationStatus`, capability `sms_usage.view`.
- Migration `20261231220000_notifications`.

### Added — B26 alert engine (31 Dec 2026)

- Alerts for too many deaths, feed off target, FCR drift, low weight, a missing daily entry, vaccinations due and overdue, a weighing due, a possible notifiable disease, low feed stock and lots that expire soon (FR-ALT-01). They come about 2 s after a change or from the morning and hourly checks, and end by themselves.
- Inbox: acknowledge, snooze, resolve with a note, tick a checklist; online and offline (FR-ALT-04, FR-ALT-12).
- Thresholds per tenant, farm and batch, over those of the template and the platform (FR-ALT-02, FR-ALT-13). The stock screen follows them.
- Warning `MORTALITY_HIGH` in the answer to a daily entry.
- `@khamarpro/shared` 0.16.0: `mortalitySpike`, alert capabilities, sync entity `alert`, alert types `SAMPLING_DUE` and `NOTIFIABLE_DISEASE`.
- Migration `20261231200000_alerts`: `alert`, `alert_threshold_override`, checklists and advice of the rules.

### Added — B25 diseases and symptoms (30 Dec 2026)

- Health records of the type `DISEASE`: symptoms from the catalog, severity, photos or short videos and a note (FR-HLT-09); online and offline. Vets can record them too; accountants do not see them.
- When the symptoms may point to a disease that must be reported, the answer has a warning and the upazila livestock or fisheries office (FR-HLT-17). Its phone number is empty until entered.
- Uploads with the purpose `SYMPTOM`.
- `@khamarpro/shared` 0.15.0: `SymptomSeverity`, `OfficeKind`, warning `NOTIFIABLE_SUSPECTED`.
- Migration `20261231140000_disease_logs`: four columns of `health_event`, table `government_office`.

### Added — B24 withdrawal periods (30 Dec 2026)

- Health records keep the withdrawal days known at that time, the last day of the period and whether an expert approved it (FR-HLT-07, FR-HLT-18). Unknown is shown as unknown, never as zero.
- `GET /batches/{batchId}/withdrawal-status?date=`: approved data blocks a sale; everything else asks for a vet.
- `withdrawalBlockedUntil` in the batch figures, also offline.
- Migration `20261231090000_withdrawal`: three columns of `health_event` and an index.

### Added — B23 schedules and health records (30 Dec 2026)

- Every new batch gets its vaccination, treatment, weighing and check tasks from the template. Task lists per batch and across farms: today, this week, overdue.
- Tasks are completed, moved or skipped with a reason. Putting off a vaccination moves the ones that follow.
- Health records for vaccinations, treatments and preventive medicine: product, lot, dose, route, day and who gave it. They take the goods out of the stock and charge the batch (`finance.healthCost`), and finish their task.
- A wrong record is cancelled, not edited: stock, cost and task go back.
- Offline: `health_event` and actions on `schedule_task`. `@khamarpro/shared` 0.14.0 with `HealthRoute`; `TaskStatus` has three values.
- Days of stock left count only what daily entries used.
- Migration `20261230230000_health`: `schedule_task`, `health_event`.

### Added — B22 queues and outbox (30 Dec 2026)

- Background jobs with BullMQ 6 on Memurai. A job is written to `job_outbox` in the transaction that needs it and deleted when it is done; what Redis loses is queued again. The API works without Redis.
- Worker and scheduler roles do their work now: 5 attempts per job, and every cron slot runs once (`cron_run`), also after a stop.
- `POST /internal/cron/tick` with `X-Cron-Secret` for an external timer.
- `kpi-refresh`: computes the stored figures of a changed batch once more.
- Nightly `cleanup` at 03:30: processed sync ops after 30 days, unfinished uploads after 24 hours, login codes and attempts after one day, old job rows.
- Migration `20261230210000_queues`: `job_outbox`, `cron_run`, access rules for the cleanup.

### Added — B21 consumption and costing (30 Dec 2026)

- Daily entries can name the feed (`feed[].itemId`): it is taken out of the stock, oldest lot first, and its cost is charged to the batch (FR-INV-03). An edit moves only the difference; an entry waiting for approval takes nothing.
- Costing by weighted average (default) or FIFO per tenant (FR-INV-08).
- More feed than there is in stock needs a reason (`negativeStockOverride`, BR-03). It gets its real cost when the goods arrive.
- `/inventory/adjustments`: spoilage, theft and corrected counts. Those of a manager wait for the owner (FR-INV-06).
- `/inventory/stock` says per feed how many days it lasts (FR-INV-04, AC-10); batch figures have `feedCost` and `feedDaysRemaining`, and `costToDate` includes the feed.
- Stock adjustments sync both ways.
- Migration `20261230180000_costing`: `stock_adjustment`; `daily_record_entry.negative_stock_reason`.
- `@khamarpro/shared` 0.13.0: sync entity `stock_adjustment`.

### Added — B20 inventory items and purchases (30 Dec 2026)

- `/suppliers`: add, edit and list suppliers. A batch can name the one it came from (`sourceSupplierId`, FR-BAT-01).
- `/inventory/items`: feed, medicine, vaccines and other goods with their unit, pack size and catalog product (FR-INV-01).
- `/inventory/purchases`: a bill fills the stock in one step. Transport and discount are shared by line value (landed cost), and the extra cost of buying on credit is shown (FR-INV-02, FR-INV-13). A purchase is never changed.
- `/inventory/stock`: stock of a farm with its value and the days of feed left (FR-INV-04, AC-10). Also lots, movements and what expires soon.
- Suppliers, items and purchases sync both ways; lots, movements and stock go to the phones.
- Migration `20261230150000_inventory`: seven tables; `batch.source_supplier_id`.
- `@khamarpro/shared` 0.12.0: `toStockUnit`, `PACK_UNITS`, sync entities of the inventory.

### Added — B19 growth sampling (30 Dec 2026)

- `POST` and `GET /batches/{batchId}/samples`: weigh some animals, all together or one by one (FR-SMP-01). Average weight, uniformity (CV), deviation from the template curve and biomass are computed. A sample is never changed; when a day is weighed again the later one counts.
- `GET /batches/{batchId}/growth-curve`: the weights against the template (FR-SMP-02).
- The batch figures get weight, biomass and FCR from the newest sample, and new: `latestSampleDate`, `dailyGainG` and, for fish, `sgr`. The FCR of fish counts the weight gained.
- Samples sync: phones add them offline and get those of the others.
- Migration `20261230090000_sampling`: `sample`; `daily_gain_g` and `latest_sample_date` on `batch_kpi`.
- `@khamarpro/shared` 0.11.0: `deviationPct`, sync entity `sample`.

### Changed — offline corrections (30 Dec 2026)

- A worker's correction made offline on the day of the entry is accepted when it arrives later. `clientEditedAt` (daily entries, power outages) and `clientCreatedAt` (causes of death) carry the time of the phone, believed for 14 days as with new entries.

### Added — B18 offline sync (29 Dec 2026)

- `POST /sync/push`: up to 500 outbox ops in order, each in its own transaction with its line in `sync_op_log`. An op sent twice is applied once (AC-03), and a rejected op does not stop the others. Farms, units, batches, daily entries, causes of death and power outages follow the same rules as in REST.
- Edits are merged field by field (FR-SYN-05): the last write wins, and a value of another device that it replaces is kept in `conflict_log`. Daily entries of several devices are added up (AC-04).
- `GET /sync/pull`: everything of the user's tenants, farms and units that changed after a token, in pages. Money needs `finance.view`. When the access changes the device starts again and is told what to delete (FR-SYN-04, NFR-SEC-10).
- `GET /sync/status`: server time, protocol, app and catalog version, and whether a stored token still works.
- `MIN_APP_VERSION` (default 1.0.0).
- Migration `20261229120000_sync`: `sync_op_log`, `conflict_log`, `revocation_marker`; `field_versions` on five tables; the change feed no longer skips rows that commit late.
- `@khamarpro/shared` 0.10.0: `sync/`, `PARENT_MISSING`, `TEMPORARY_UNAVAILABLE`.

### Added — B17 media uploads (29 Dec 2026)

- `/media/uploads`: photos, videos (30 s) and PDFs in chunks of 256 KB. An interrupted upload continues with the missing chunks (FR-SYN-06). The hash, the type by its first bytes and the size are checked; a refused file is `400 MEDIA_TYPE_NOT_ALLOWED` (NFR-SEC-09).
- Images are written anew without metadata, at most 4096 px, with a thumbnail. New dependency: `sharp`.
- `GET /media/{id}` and `…/thumb` redirect to a link that works for 5 minutes. Who sees the record sees its files.
- `photoMediaIds` on the causes of death (FR-DLY-02), also before the upload has ended.
- `StoragePort` with the local driver. `STORAGE_DRIVER=s3` stops the start until hosting begins.
- Migration `20261229090000_media`: `media`, `media_upload`, `mortality_detail.media_ids`.
- `@khamarpro/shared` 0.9.0: `MediaPurpose`, `MediaStatus`, `MEDIA_TYPE_NOT_ALLOWED`.

### Fixed — B17

- A request body over the limit answered 500; now it is 413 `VALIDATION_FAILED`.

### Added — B16 power outages (28 Dec 2026)

- `/farms/{farmId}/power-outages`: record a power cut with generator time, fuel and cost, also while it is still going on; list newest first. `GET …/summary` adds up a period.
- `PATCH /power-outages/{id}`: any member who records on the farm may end an ongoing outage; ended ones follow the rules of daily entries.
- Each outage names the batches that were on the farm and their share of the fuel cost by population-days (SRS §8.6). Money needs `finance.view`.
- Migration `20261228220000_power_outages`: `power_outage` with RLS.

### Fixed — B16

- `sameContent` took any two dates for equal. Nothing used it with dates before B16.

### Added — B15 daily records (28 Dec 2026)

- `POST /batches/{batchId}/daily-records`: deaths, culls, feed (kg, g, bags, scoops), water, climate, tasks and notes. Entries of one day are merged, and two devices flag the day (FR-SYN-05). More deaths than living birds is `422 POPULATION_EXCEEDED` (AC-05). The batch KPIs change with every entry.
- `GET /batches/{batchId}/daily-records` (merged days with their entries) and `GET …/prefill` (yesterday and the target for the age).
- `GET` and `PATCH /daily-records/{id}`: a worker corrects their own entry of today, owners and managers any day with a reason; every edit keeps the values before and after. `POST …/mortality-details` adds a cause.
- Late entries (BR-05): beyond `backdateWindowDays` (default 3) a reason is required, and the entry of a worker counts only after `POST /approvals/late-entries/{id}/approve`.
- Migration `20261228210000_daily_records`: `daily_record_entry`, `daily_record`, `mortality_detail`, `daily_record_revision`, `late_entry_approval` with RLS.
- `@khamarpro/shared` 0.8.0: `feedLineKg`, `lateEntry`, `DEFAULT_BACKDATE_WINDOW_DAYS`.

### Changed — B15

- `PATCH /batches/{batchId}`: `startDate` cannot move past the first recorded day.

### Added — B14 batches (28 Dec 2026)

- `/batches`: place a batch (copies the template in use, gives a code such as `BR-2612-01`, one batch per unit unless the unit allows more), list, detail and edit. Placement figures change only by an owner with a reason, and the old values are kept.
- `GET /batches/{batchId}/kpis`: population, mortality, feed, targets, FCR, EPEF and cost; unknown figures are null. Money needs `finance.view`.
- `POST /batches/{batchId}/close`: only when every bird or fish is accounted for (BR-02). `POST …/adjustments`: explained, append-only corrections of a closed batch by an owner (AC-13).
- `@FarmScope({ kind: 'batch' })`: a batch follows the access rules of its unit.
- Migration `20261228180000_batches`: `batch`, `stocking_line`, `batch_kpi`, `batch_adjustment` with RLS.
- `@khamarpro/shared` 0.7.0: `curveTargetAt`, `batchStageAt`, `placementCost`, capability `batch.correct_placement` (OWNER).

### Changed — B14

- The unit status `ACTIVE` can no longer be set or left through `POST /units/{unitId}/status`: placing a batch sets it, closing the last one moves the unit to `CLEANING`.

### Added — B13 catalog and seed (28 Dec 2026)

- `/catalog/*` (read only, any signed-in user): version, species with breeds, batch templates, symptoms, mortality causes, products, unit conversions and alert defaults. The catalog version is the `ETag`; `If-None-Match` answers 304.
- Migration `20261228120000_catalog`: nine catalog tables and `system_setting`. Everyone reads; only `SUPER_ADMIN` and `EXPERT_REVIEWER` write; every change moves `catalog_version`.
- `npm run db:seed` (local only, safe to run again): placeholder catalog. The broiler and Sonali templates are `DRAFT` and not expert-reviewed; no product has a withdrawal period yet. `db:reset` now seeds too.
- `@khamarpro/shared` 0.6.0: `SpeciesGroup`, `speciesGroupOf`, `TemplateStatus`, `ScheduleItemType`.

### Added — B12 farms and units (28 Dec 2026)

- `/farms` and `/farms/{farmId}`: create and delete by the owner, edit by the owner and managers; delete is soft, takes the units with it and is refused while a unit is active.
- `/farms/{farmId}/units`, `/units/{unitId}`: sheds, ponds and ghers with the area normalised to m² (`areaSqm`); bigha size from the tenant settings.
- `POST /units/{unitId}/status`: empty → preparing → active → cleaning → resting, with an append-only log and the end date of the last cycle.
- Client-generated ids create once (`409 DUPLICATE_CLIENT_ID` for other content); edits need `If-Match` or `version` (`409 VERSION_CONFLICT`).
- Unit-level access: `403 FORBIDDEN_FARM` for an unassigned unit in a farm the member sees, 404 otherwise.
- Invitations accept `unitIds`; invitations and access grants check that the farms exist.
- Migration `20261228000000_farms`: `farm`, `unit`, `unit_status_log` with RLS, and foreign keys from `farm_access`. It stops if `farm_access` holds ids of farms that do not exist.
- `@khamarpro/shared` 0.5.0: `areaToSqm`, `DEFAULT_BIGHA_DECIMALS`, capability `farm.create` (OWNER).

### Added — B11 users, invitations, lockout, recovery (27 Dec 2026)

- `/me`: profile and display preferences, `/me/tenants` (memberships and consultant grants with farm scope), `/me/permissions`, `/me/devices` with revoke.
- Team: `GET /users` (members and pending invitations), invitations by SMS link (7 days, 20 a day per tenant), accept while signed in or `POST /invitations/{token}/signup` for a new number, deactivate/reactivate without deleting history, revoke a member's device.
- Account lockout: 5 failed logins in a row (wrong OTP or recovery code) → `423 ACCOUNT_LOCKED` for 15 minutes; reset on success.
- Owner-issued recovery codes: `POST /users/{userId}/recovery-codes` and `POST /auth/recovery-code/redeem` (8 characters, 10 minutes, single use, 10 attempts per IP per 15 min). `VoiceOtpPort` with a fake adapter only (provider at launch).
- Consultant access grants: `/access-grants` (VET, chosen farms, up to 90 days, revocable); `X-Tenant-Id` accepts an active grant.
- Migration `20261227000000_users_access`: `access_grant`, `recovery_code`, `login_attempt` with RLS, and the B11 policies on the tenancy tables.
- `@khamarpro/shared` 0.4.0: capability `user.view` (OWNER, MANAGER).
- Request logs replace token path segments (`inv_…`) in the URL.

### Added — B10 request context, guards and RBAC (27 Dec 2026)

- Every route needs a Bearer access token unless it is `@Public()` (auth, health). Expired → `401 TOKEN_EXPIRED`; a token whose session ended (user deactivated, device revoked, refresh family revoked) is refused at once.
- `X-Tenant-Id` builds the `RequestContext` from the caller's active membership (`403 FORBIDDEN_ROLE` otherwise; `400` when a tenant route lacks it); the context also runs in AsyncLocalStorage.
- `@khamarpro/shared` 0.3.0: capability names and the farm-role matrix (`capabilitiesFor`), shared with web and Android.
- `@Capability(...)` + `RolesGuard`, `@FarmScope(...)` + `FarmScopeGuard` (unassigned farm → 404), `@RequireTenant()`, `@Ctx()`.
- `@FinanceField()`: money fields are removed from responses without `finance.view` (AC-12).
- Device binding: an `X-Device-Id` that differs from the token's device is `401`.

### Removed — prototype-only error codes (26 Dec 2026)

- `@khamarpro/shared` 0.2.0: `PROTOTYPE_TESTERS_ONLY`, `TESTER_CODE_LOCKED` and `SMS_DISABLED` left the error catalogue; they belong to the hosted prototype mode, which is deferred with hosting (APIEndpoint §2, Doc 1.6).
- `src/config/index.ts`, a re-export file nothing imported.

### Added — B09 OTP login and sessions (26 Dec 2026)

- `POST /api/v1/auth/otp/request`, `/auth/otp/verify`, `/auth/signup` and `/auth/refresh` (APIEndpoint §3.1–§3.4).
- `otp_request`, `device` and `refresh_token` tables with checks and RLS (migration `20261226000000_identity_sessions`).
- OTPs: 6 digits, HMAC-hashed with `OTP_PEPPER`, 300 s, 5 attempts; 60 s resend, 3 per number per 10 min, 10 per IP per hour (`429 RATE_LIMITED` with `retryAfterSec`).
- RS256 access tokens (`sub`, `sid`, `did`, no roles; 15 min) with `node:crypto`; opaque refresh tokens stored as SHA-256, rotated on every refresh, bound to the device; reuse revokes the family and the device's sessions (`REFRESH_REUSED`). Web gets the refresh token in the `kp_refresh` cookie.
- Signup creates the tenant, the user and the founder membership, and stores the accepted data-ownership version (`2026-12-01`).
- `SmsPort` with `fake` (local and tests) and `log` adapters; Bangladesh mobile normalisation and `@IsBdMobile()`.
- Production refuses to start without `JWT_PRIVATE_KEY` and `JWT_PUBLIC_KEY`; elsewhere the API boots without keys and the auth endpoints answer `503`.

### Fixed (26 Dec 2026)

- `PrismaService` connects with the validated `DATABASE_URL` from the app config instead of whatever the process environment holds.
- Integration-test fixtures are written as the superuser (FORCE RLS also binds `khamar_owner`); DDL still runs as `khamar_owner` so the default grants apply.

### Changed — local build, no hosting (26 Dec 2026)

- Removed Docker: `docker-compose.yml` and `docker/postgres-init.sql` are gone. The project runs on a native PostgreSQL 18 and Memurai (Redis-compatible). `npm run db:setup` creates the roles, the database and the extensions through `DATABASE_ADMIN_URL`.
- Integration tests use a throwaway database on the local PostgreSQL (`test/helpers/test-database.ts`) instead of Testcontainers; `testcontainers` and `@testcontainers/postgresql` were removed.
- Removed the hosted prototype: `APP_ENV` is `local`, `test` or `production`; `OTP_MODE`, the Supabase storage settings, `STORAGE_BUCKET_DOWNLOADS` and `RENDER_GIT_COMMIT` were dropped, and `/health` no longer reports `otpMode`.
- Removed every GitHub Actions workflow (CI, security, prototype deploy, backup, shared release) and `scripts/backup.sh`. The local check run (README) replaces CI.
- The full source (tests, docs, scripts, tooling configs) is now tracked in git.

### Added — Phase 0 (B01–B07, SH01–SH05)

- Repository skeleton: NestJS 11, strict TypeScript, ESLint, Prettier, husky, lint-staged, commitlint; docs mirrored from RequiredMDFiles.
- CI (`ci.yml`), security scans (`security.yml`), prototype deploy (`deploy-prototype.yml`), weekly encrypted backup (`backup.yml`), shared package release (`shared-release.yml`); PR and issue templates; CODEOWNERS.
- `@khamarpro/shared` 0.1.0: Decimal-based Money/Kg/Percent, Asia/Dhaka `LocalDate`, domain enums, error and warning catalogue (bn/en), every formula with test vectors TV-01…TV-08, Bangla/English number formatting.
- Config validated with zod at boot, including the forbidden prototype combinations.
- Pino JSON logging with request IDs and redaction of tokens, OTPs, passwords and mobile numbers.
- `GET /api/v1/health` and `/ready` (database `SELECT 1`, Redis `PING`, 503 `SERVICE_UNAVAILABLE` naming the failed checks).
- Global error filter (`{ error: { code, message, messageEn, details, requestId } }`), response envelope and validation pipe.
- `PROCESS_ROLES` bootstrap: api, worker and scheduler in one process.
- docker-compose (Postgres 17, Redis 7) with the local owner/app roles.
- Base migration: `sync_seq_global`, `trg_sync_bump`, `trg_deny_mutation`, `app_tenant()`/`app_user()`/`app_role()`, the `khamar_app` role and grants, Supabase `anon`/`authenticated` revokes.
- `TenantPrismaService` (transaction-local `set_config`), Testcontainers helpers, RLS test generator skeleton.
- Shared kernel in `src/shared`: re-exports from `@khamarpro/shared`, `Clock`, `DomainError`, UUID v7, cursor pagination.
