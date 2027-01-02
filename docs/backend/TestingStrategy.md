# KhamarPro Backend — Testing Strategy

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.7 (3 Jan 2027) — AC-16 and AC-17 tests as built in B33 (1.6 (2 Jan 2027) — AC-17 tests as built in B32 (1.5 (30 Dec 2026) — §5 queue tests as built in B22 (1.4 (29 Dec 2026) — the AC-04 sync test as built in B18 (1.3 (26 Dec 2026) — no Docker: integration tests create a throwaway database on the developer's native PostgreSQL 18 instead of Testcontainers; Redis tests use the local Memurai (1.2, 26 Dec 2026: tests are tracked on GitHub again (full source) but run only on the developer's machine; no hosted environment to test against (`GitWorkflow.md` A0, A4); 1.1, 21 Dec 2026: tests local only; 1.0, 12 Dec 2026))))) |
| Source | SRS §13 (AC-01–AC-24), NFR-MNT-01/02, NFR-SEC-07, NFR-PRF-* |
| Tools | Jest, Supertest, the local PostgreSQL 18 and Memurai (no Docker), k6, OWASP ZAP |

---

## 1. Test Pyramid

Test files are part of the source and are pushed to GitHub, but GitHub runs nothing (`GitWorkflow.md` A0). "CI" in this file means the local check run (§9).

| Level | Location | Scope | Runs | Target count |
|---|---|---|---|---|
| Unit | `src/**/__tests__/*.spec.ts` | Pure domain + calculations + services with mocked repos | Every commit and the local check run | Many |
| Integration | `test/integration/**/*.int-spec.ts`, `src/**/*.int-spec.ts` | Repositories, RLS, triggers, migrations, queues — real PostgreSQL (a throwaway database per suite) and the local Memurai | Local check run before every PR | Medium |
| E2E (API) | `test/e2e/**/*.e2e-spec.ts` | HTTP through the full Nest app + real DB; fake integrations | Local check run before every PR | One happy path + key errors per endpoint |
| Contract | `test/contract/` | OpenAPI snapshot diff; adapter sandbox tests | Local check run (snapshot); weekly or manual (sandboxes) | |
| Performance | `perf/k6/*.js` | Sync, daily entry, dashboard | Before release, against a local production-like stack — never against the free prototype | |
| Security | ZAP baseline + dependency/image scans | | Weekly + before release | |

---

## 2. Coverage Gates (NFR-MNT-01)

| Path | Line + branch coverage |
|---|---|
| `packages/shared/src/calculations/**` | ≥ 95% (Vitest, `npm run test:shared`) |
| `modules/inventory/**/costing*`, `modules/finance/**/allocation*`, `modules/sync/**/merge*` | ≥ 90% |
| Whole repo | ≥ 80% |

Jest `coverageThreshold` and the Vitest thresholds enforce these; the local check run fails below threshold.

---

## 3. Acceptance Criteria → Tests (must exist before MVP release)

| AC | Test | Level |
|---|---|---|
| AC-01 | TV-01 in `packages/shared/test/vectors.test.ts`: FCR 1.50, livability 96.0%, EPEF 365.7; here `batch-kpi.service.spec.ts` checks the service feeds the shared functions correctly | Unit |
| AC-02 | TV-01: profit 35,800, cost/kg 116.35; plus `GET /batches/:id/profit` e2e with seeded data | Unit + E2E |
| AC-03 | `sync/push.e2e-spec.ts`: 20 records, interrupted after 12, retry all → exactly 20 rows | E2E |
| AC-04 | `sync/push.e2e-spec.ts`: two devices 3 + 2 → aggregate 5, `conflictFlag` true | E2E |
| AC-05 | `daily-records.e2e-spec.ts`: mortality > population → 422 `POPULATION_EXCEEDED` | E2E |
| AC-06 | `sales.e2e-spec.ts`: 7-day verified withdrawal, sale on day 5 → 422; owner override with reason → 201 + audit row | E2E |
| AC-07 | `health/schedule.int-spec.ts`: schedule from template; reminder jobs at D-1 and D (FixedClock) | Integration |
| AC-08 | `alerts/mortality-spike.int-spec.ts`: after push, alert + notify jobs enqueued; timed with fake clock and queue drain < 2 min budget | Integration |
| AC-09 | (R1.0) DO below min → alert with suggestions + disclaimer | Integration |
| AC-10 | TV-04 + `inventory/feed-days.int-spec.ts`: 2.8 days, LOW_STOCK alert | Unit + Integration |
| AC-11 | `rls/*.int-spec.ts` for every tenant table + e2e cross-tenant GET → 404 | Integration + E2E |
| AC-12 | `security/worker-finance.e2e-spec.ts`: finance endpoints 403; finance fields absent in batch KPIs | E2E |
| AC-13 | Closed batch: PATCH daily record → 410 `BATCH_CLOSED`; adjustment with reason → 201 + audit | E2E |
| AC-14 | Usability (mobile) — not backend; backend: wizard endpoints p95 < 500 ms | Perf |
| AC-15 | (R1.0) settlement within 1 BDT of reference fixture | Unit |
| AC-16 | TV-03 + `dealer/ledger.e2e-spec.ts`: both tenants see markup 7,500 (5.26%), balance 5,000, and the same lines; `rls/dealer.int-spec.ts`: nobody else reads them and nothing changes them (B33) | Unit + E2E + Integration |
| AC-17 | `consents.e2e-spec.ts`: after revoke, the dealer gets 410 with the next request and the devices a `CONSENT_REVOKED` marker (B32, on a test route); `rls/consents.int-spec.ts`: every view is closed. `dealer/links.e2e-spec.ts` and `dealer/ledger.e2e-spec.ts` (B33): 410 on the routes of the dealer, and the account that stays visible to both | E2E + Integration |
| AC-18 | (R1.0) polyculture partial harvest keeps batch open; biomass recomputed | Integration |
| AC-19 | `weather-risk/heat.int-spec.ts`: forecast DANGER at T+36 h → critical alert created ≥ 12 h before | Integration |
| AC-20 | `prices/aggregate.int-spec.ts`: 2 reports → not published; 3 → published; 1 verified dealer → published | Integration |
| AC-21 | Mobile-only (shared device); backend: tokens bound to device + user | E2E |
| AC-22 | `identity/recovery.e2e-spec.ts`: voice OTP + owner code paths issue tokens; sync bootstrap returns data | E2E |
| AC-23 | `billing/entitlements.e2e-spec.ts`: free tier → profit 402 `FEATURE_LOCKED`; daily record 201 | E2E |
| AC-24 | Unverified withdrawal product → sale allowed only with `withdrawalUnverifiedConfirmed`, warning + audit | E2E |

---

## 4. Test Data

- **Factories** (`test/factories`): `tenantFactory`, `userFactory({ role })`, `farmFactory`, `unitFactory`, `batchFactory({ species, startDate, initialQty })`, `dailyRecordFactory`, `purchaseFactory`, `dealerLinkFactory`. Factories insert through Prisma with the RLS context set.
- **Calculation vectors**: TV-01…TV-08 live only in `packages/shared/test/fixtures/calculations` (`../SharedPackage.md`); mobile installs the same code from a `shared-v` tag, so there are no copies to compare.
- **Clock**: inject `FixedClock` — never call `new Date()` in services.
- **IDs**: `uuid7()` with seeded generator in tests for stable snapshots.
- **Integrations**: fake adapters capture outbound SMS/push/payments for assertions.

---

## 5. Integration Test Infrastructure

```ts
// test/helpers/test-database.ts (summary)
beforeAll(async () => {
  db = await startTestDatabase();
  // 1. connects as the superuser in DATABASE_ADMIN_URL and runs CREATE DATABASE khamarpro_test_<pid>_<random>
  //    OWNER khamar_owner
  // 2. runs `prisma migrate deploy` on it as khamar_owner (DATABASE_MIGRATION_URL with the new database name)
  // 3. returns db.ownerUrl (khamar_owner, fixtures) and db.appUrl (khamar_app, NOBYPASSRLS)
});
afterAll(() => db.stop()); // DROP DATABASE … WITH (FORCE)
```

- Needs `npm run db:setup` once (roles `khamar_owner` and `khamar_app`) and `DATABASE_ADMIN_URL` in `.env`. The development database is never touched.
- One database per test file; each test truncates its tables (`TRUNCATE … RESTART IDENTITY CASCADE`) or runs inside a rolled-back transaction where RLS context allows.
- Queue and rate-limit tests use the local Memurai on a dedicated logical database (`redis://localhost:6379/15`). Every suite uses its own key prefix and deletes its keys, so suites may run side by side. Outages are tested through a small TCP proxy (`test/helpers/redis.ts`); the Memurai service is never stopped (B22).
- RLS tests **must** connect as `khamar_app`, the same role production uses. `FORCE ROW LEVEL SECURITY` also applies to the table owner, but testing with the app role catches missing `GRANT`s as well.

---

## 6. RLS Test Generator

`test/integration/rls/generated.int-spec.ts` reads every table with a `tenant_id` column from `information_schema` and for each:
1. Inserts a row as tenant A (using factory registry or minimal valid row map).
2. Sets context to tenant B: `SELECT count(*)` = 0; `UPDATE … SET updated_at=now()` affects 0; `DELETE` affects 0.
3. Asserts a policy exists in `pg_policies`.

A new table without a factory entry fails the test, forcing the author to add one.

---

## 7. E2E Conventions

```ts
describe('POST /api/v1/batches/:id/daily-records', () => {
  it('creates a record, consumes feed FIFO, and returns populationAfter', async () => { … });
  it('rejects mortality greater than population with 422 POPULATION_EXCEEDED', async () => { … });
  it('flags late entry beyond the back-date window and queues approval', async () => { … });
  it('is idempotent on the same client id', async () => { … });
  it('returns 404 for a batch in another tenant', async () => { … });
});
```

- Test names describe behaviour and expected result.
- Assert response envelope shape and error `code`, not message text.
- Use `auth.as('WORKER', { tenant, farms })` helper to get tokens.

---

## 8. Performance Tests (k6)

Run against a local production-like stack (built app on the native PostgreSQL and Memurai) sized like the launch topology (or a temporary paid environment before launch). There is no hosted environment now. When a free hosted prototype exists later, **do not load-test it**: it would exhaust Render/Supabase free limits and may breach their terms; only run the single-device 3G scenario there as a smoke check.

| Scenario | Load | Pass |
|---|---|---|
| Daily-record push storm (morning peak) | 5,000 devices × 3 ops in 10 min | p95 push < 800 ms; error < 0.5% |
| Sync bootstrap | 200 concurrent bootstraps, 1 farm, 6 months data | p95 < 5 s per page |
| 200-op push on 3G profile | single device, 750 kbps / 300 ms RTT | total < 20 s (NFR-PRF-03) |
| Dashboard | 500 rps | p95 < 500 ms (NFR-PRF-01) |
| Batch report 100 days | 20 concurrent | < 5 s (NFR-PRF-04) |
| Field agent pull (300 farms) | 50 agents | bootstrap complete < 3 min |

---

## 9. Local Check Run Order (`GitWorkflow.md` A4)

Runs on the developer's machine (native PostgreSQL 18 with `DATABASE_ADMIN_URL` set, and Memurai; no Docker). GitHub runs none of these and has no workflows.

1. `npm ci`
2. `npm run lint` + `npm run format:check`
3. `npm run typecheck`
4. `npm run test:shared` (Vitest, vectors and the calculations coverage gate)
5. `npm run test:unit -- --coverage`
6. `npm run test:int` (throwaway databases on the local PostgreSQL)
7. `npm run test:e2e`
8. `npm run openapi:export` + diff against the local `openapi.snapshot.json` (breaking change detector: `oasdiff breaking`)
9. `npm run docs:check-endpoints` (every route documented in `docs/APIEndpoint.md`)
10. `npm run build` + `npm run boot:check`: start the built app with `PROCESS_ROLES=api,worker,scheduler` and `--max-old-space-size=400`; fail if RSS after warm-up > 450 MB (keeps a later 512 MB free host possible)
11. `gitleaks git` and `npm audit --omit=dev`

Open a PR only when all pass, and say so in the PR description.

---

## 10. Definition of Done (backend feature)

- [ ] Unit tests for domain rules and calculations
- [ ] Integration test for repository queries and RLS (new tables)
- [ ] E2E for happy path + main business error + cross-tenant 404
- [ ] AC mapped in §3 table updated if applicable
- [ ] Coverage thresholds met
- [ ] OpenAPI updated; `APIEndpoint.md` updated
- [ ] Bangla + English messages for new error codes

---

## 11. SRS v1.0 Expanded Verification Matrix

| Area | Mandatory evidence |
|---|---|
| Common livestock | Permanent-ID migration, identifier reuse, group exclusivity, movement, ancestry-cycle and disposal tests |
| Reproduction/offspring | Cattle/goat/sheep gestation profiles, pregnancy overlap, multiple outcomes, live/still population, retry/idempotency and reversal tests |
| Goat/sheep | Breeding, litter/survival/weaning, growth/fattening, grazing and enabled dairy/wool workflows |
| Product inventory | Milk/egg/fish/wool/manure/compost lot and movement conservation; withdrawal and negative-stock controls |
| Procurement | Order/receipt/invoice/return variance, idempotent stock/payable/livestock/asset effects |
| Accounting | Balanced journal property tests, stable source keys, reversals, closed periods, internal transfers and statement reconciliation |
| Workforce/assets | Attendance/payroll/allocation residue, maintenance scheduling/cost, depreciation/disposal controls |
| Subscription | Verified activation, pending offline state, configurable limits, downgrade/grace and non-destructive expiry |
| Platform admin | Deny-by-default tenant access, scoped/expiring support grant, revocation, tenant-visible audit and redacted monitoring |
| Regression | Existing poultry, fish and cattle fixtures/migrations and AC-01–AC-45 remain valid; AC-46–AC-60 pass |

The local check run and the release test run must execute TV-01–TV-20, Prisma migration tests over representative existing data, RLS generation, permission/IDOR and tenant-leakage tests, integration/E2E, sync interruption/conflict tests, backup/restore, and targeted performance tests. No feature is complete with only unit tests or placeholder endpoints.
