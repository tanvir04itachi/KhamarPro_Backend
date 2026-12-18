# KhamarPro Backend — Testing Strategy

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.0 (12 Dec 2026) |
| Source | SRS §13 (AC-01–AC-24), NFR-MNT-01/02, NFR-SEC-07, NFR-PRF-* |
| Tools | Jest, Supertest, Testcontainers (Postgres 16, Redis 7), k6, OWASP ZAP |

---

## 1. Test Pyramid

| Level | Location | Scope | Runs | Target count |
|---|---|---|---|---|
| Unit | `src/**/__tests__/*.spec.ts` | Pure domain + calculations + services with mocked repos | Every commit (pre-push) and CI | Many |
| Integration | `test/integration/**/*.int-spec.ts`, `src/**/*.int-spec.ts` | Repositories, RLS, triggers, migrations, queues — real Postgres/Redis via Testcontainers | CI on every PR | Medium |
| E2E (API) | `test/e2e/**/*.e2e-spec.ts` | HTTP through the full Nest app + real DB; fake integrations | CI on every PR | One happy path + key errors per endpoint |
| Contract | `test/contract/` | OpenAPI snapshot diff; adapter sandbox tests | PR (snapshot); weekly or manual (sandboxes, to save free CI minutes) | |
| Performance | `perf/k6/*.js` | Sync, daily entry, dashboard | Before release, against a local production-like stack — never against the free prototype | |
| Security | ZAP baseline + dependency/image scans | | Weekly + before release | |

---

## 2. Coverage Gates (NFR-MNT-01)

| Path | Line + branch coverage |
|---|---|
| `packages/shared/src/calculations/**` | ≥ 95% (Vitest, in the same `ci.yml`) |
| `modules/inventory/**/costing*`, `modules/finance/**/allocation*`, `modules/sync/**/merge*` | ≥ 90% |
| Whole repo | ≥ 80% |

Jest `coverageThreshold` enforces these; CI fails below threshold.

---

## 3. Acceptance Criteria → Tests (must exist before MVP release)

| AC | Test | Level |
|---|---|---|
| AC-01 | TV-01 in `packages/shared/test/vectors.test.ts`: FCR 1.50, livability 96.0%, EPEF 365.7; here `batch-kpi.service.spec.ts` checks the service feeds the shared functions correctly | Unit |
| AC-02 | TV-01: profit 35,800, cost/kg 116.35; plus `GET /batches/:id/profit` e2e with seeded data | Unit + E2E |
| AC-03 | `sync/push.e2e-spec.ts`: 20 records, interrupted after 12, retry all → exactly 20 rows | E2E |
| AC-04 | `sync/merge.int-spec.ts`: two devices 3 + 2 → aggregate 5, `conflict_flag=true` | Integration |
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
| AC-16 | TV-03 + `dealer/ledger.e2e-spec.ts`: both tenants see markup 7,500 (5.26%), balance 5,000 | Unit + E2E |
| AC-17 | `consents/revoke.e2e-spec.ts`: after revoke, dealer GET batches → 410/404 within cache TTL; ledger still visible to both | E2E |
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
// test/helpers/testcontainers.ts (sketch)
beforeAll(async () => {
  pg = await new PostgreSqlContainer('postgres:16-alpine').start();
  redis = await new GenericContainer('redis:7-alpine').withExposedPorts(6379).start();
  process.env.DATABASE_URL = pg.getConnectionUri();      // as khamar_owner for migrate
  await execa('npx', ['prisma', 'migrate', 'deploy']);
  process.env.DATABASE_URL = appRoleUrl(pg);             // switch to khamar_app (NOBYPASSRLS)
});
```

- One container set per Jest worker; each test file truncates its tables (`TRUNCATE … RESTART IDENTITY CASCADE`) or runs inside a rolled-back transaction where RLS context allows.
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

Run against a local Docker stack sized like the launch topology (or a temporary paid environment before launch). **Do not load-test the free prototype**: it would exhaust Render/Supabase free limits and may breach their terms. On the prototype, only run the single-device 3G scenario as a smoke check.

| Scenario | Load | Pass |
|---|---|---|
| Daily-record push storm (morning peak) | 5,000 devices × 3 ops in 10 min | p95 push < 800 ms; error < 0.5% |
| Sync bootstrap | 200 concurrent bootstraps, 1 farm, 6 months data | p95 < 5 s per page |
| 200-op push on 3G profile | single device, 750 kbps / 300 ms RTT | total < 20 s (NFR-PRF-03) |
| Dashboard | 500 rps | p95 < 500 ms (NFR-PRF-01) |
| Batch report 100 days | 20 concurrent | < 5 s (NFR-PRF-04) |
| Field agent pull (300 farms) | 50 agents | bootstrap complete < 3 min |

---

## 9. CI Order (`ci.yml`)

1. `npm ci`
2. `npm run lint` + `npm run format:check`
3. `npm run typecheck`
4. `npm run test:unit -- --coverage`
5. `npm run test:int` (Testcontainers; Docker-in-Docker service)
6. `npm run test:e2e`
7. `npm run openapi:export` + diff against committed `openapi.snapshot.json` (breaking change detector: `oasdiff breaking`)
8. `npm run docs:check-endpoints` (every route documented in `docs/APIEndpoint.md`)
9. Boot check: start the built app with `PROCESS_ROLES=api,worker,scheduler` and `--max-old-space-size=400`; fail if RSS after warm-up > 450 MB (Render Free has 512 MB)
10. Upload coverage

PRs cannot merge unless all pass.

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

CI must execute TV-01–TV-20, Prisma migration tests over representative existing data, RLS generation, permission/IDOR and tenant-leakage tests, integration/E2E, sync interruption/conflict tests, backup/restore, and targeted performance tests. No feature is complete with only unit tests or placeholder endpoints.
