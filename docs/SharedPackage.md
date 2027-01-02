# KhamarPro — Shared TypeScript Package (`@khamarpro/shared`)

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.3.22 (3 Jan 2027) — capabilities of dealers, `DealerLinkStatus`, `DealerProduct`, `RepaymentTerm`, `DisputeResolution` and the sync entities `dealer_link`, `dealer_ledger_entry` in 0.23.0 (B33) (1.3.21 (2 Jan 2027) — `GranteeType`, `shareableScopes`, `consentScopes` and the sync entity `consent` in 0.22.0 (B32) (1.3.20 (1 Jan 2027) — `KG_PER_MAUND` exported in 0.21.0 (B31) (1.3.19 (1 Jan 2027) — `projectedProfit` and the cost per animal in `batchProfit` in 0.20.0 (B30) (1.3.18 (1 Jan 2027) — `SharedRule`, `defaultAllocationRule`, `purchase.cancel`, `allocation_rule.manage` and the sync entity `expense` in 0.19.0 (B29) (1.3.17 (31 Dec 2026) — `saleGross`, `dueAging`, the payment enums, sale and payment capabilities and three sync entities in 0.18.0 (B28) (1.3.16 (31 Dec 2026) — `smsSize`, `NotificationChannel`, `NotificationStatus` and the capability `sms_usage.view` in 0.17.0 (B27) (1.3.15 (31 Dec 2026) — `mortalitySpike`, the alert types `SAMPLING_DUE` and `NOTIFIABLE_DISEASE`, the alert capabilities and the sync entity `alert` in 0.16.0 (B26) (1.3.14 (30 Dec 2026) — `SymptomSeverity`, `OfficeKind` and the warning `NOTIFIABLE_SUSPECTED` in 0.15.0 (B25) (1.3.13 (30 Dec 2026) — `HealthRoute`, the three values of `TaskStatus`, merge class `STATE` and the sync entities `health_event` and `schedule_task` in 0.14.0 (B23) (1.3.12 (30 Dec 2026) — the sync entity `stock_adjustment` in 0.13.0 (B21) (1.3.11 (30 Dec 2026) — `toStockUnit`, `PACK_UNITS` and the sync entities of the inventory in 0.12.0 (B20) (1.3.10 (30 Dec 2026) — `deviationPct` and the sync entity `sample` in 0.11.0 (B19) (1.3.9 (29 Dec 2026) — `sync/` and the error codes `PARENT_MISSING` and `TEMPORARY_UNAVAILABLE` in 0.10.0 (B18); the Zod schemas of SH07 are still open (1.3.8 (29 Dec 2026) — `MediaPurpose`, `MediaStatus` and the error code `MEDIA_TYPE_NOT_ALLOWED` in 0.9.0 (B17) (1.3.7 (28 Dec 2026) — `feedLineKg`, `lateEntry` and `DEFAULT_BACKDATE_WINDOW_DAYS` in 0.8.0 (B15) (1.3.6 (28 Dec 2026) — `curveTargetAt`, `batchStageAt`, `placementCost` and the `batch.correct_placement` capability in 0.7.0 (B14) (1.3.5 (28 Dec 2026) — `SpeciesGroup`, `speciesGroupOf`, `TemplateStatus` and `ScheduleItemType` in 0.6.0 (B13) (1.3.4 (28 Dec 2026) — `areaToSqm`, `DEFAULT_BIGHA_DECIMALS` and the `farm.create` capability in 0.5.0 (B12) (1.3.3 (27 Dec 2026) — `user.view` capability (team list, OWNER and MANAGER) in 0.4.0 (B11) (1.3.2 (27 Dec 2026) — `entitlements/` holds the capability names and farm-role matrix (B10) (1.3.1 (26 Dec 2026) — wording: §6 title (1.3, 26 Dec 2026: local build, no hosting: the whole package (tests and README included) is on GitHub; checks and the release run locally; no CI or Vercel token needed (`Backend/GitWorkflow.md` A0) (1.2, 21 Dec 2026: package source only on GitHub; 1.1, 12 Dec 2026: lives inside the backend repo))))))))))))))))))))))) |
| Location | `khamarpro-backend/packages/shared/` (npm workspace) — **no separate repository** |
| Used by | `khamarpro-backend` (NestJS, through the workspace link), `khamarpro-web` (Next.js) and `khamarpro-mobile` (React Native / Expo), through a git tag |
| Why | The whole system is TypeScript. Formulas, money/date handling, enums, error codes, formatters and sync payload schemas are written **once** and imported everywhere, instead of being re-implemented per app. |
| Source of rules | `DomainModelAndBusinessRules.md`, `SyncProtocol.md`, `LocalizationGuide.md`, `APIEndpoint.md` §2 |

---

## 1. What Goes In (and What Doesn't)

| In the package | Not in the package |
|---|---|
| Pure calculations: FCR, EPEF, livability, SGR, HDP, CV/uniformity, THI, feed days, withdrawal dates, dealer credit markup, expense allocation, FIFO/WAVG costing maths | Anything that touches a database, network, file system or UI |
| Value objects: `Money`, `Kg`, `Percent` (decimal.js), `LocalDate` (Asia/Dhaka business dates) | NestJS decorators, class-validator DTOs (backend-only, stay in `src/`) |
| Enums (DomainModel §2), alert types, roles/capability names | React / React Native components |
| Error codes with Bangla + English messages (APIEndpoint §2) | Secrets, environment config |
| Formatters: `formatMoney` (lakh/crore, ৳), `formatNumber`, `formatKg`, `toBnDigits`, `parseLocalizedDecimal` (accepts ০–৯) | Translations of UI strings (each app keeps its own `messages/*.json`, same key names) |
| Zod schemas for sync payloads and shared form rules (e.g. daily entry, sale, purchase) | Generated OpenAPI types (each client generates them from the backend's `openapi.json`) |
| Sync constants: entity names, op types, merge classes (SyncProtocol §3/§6) | |
| Design tokens as TS constants (colours, spacing, radius, sizes) — web keeps `tokens.css` in step | |
| Activity/entitlement helper: `isFeatureEnabled({ permissions, activities, entitlements }, feature)` | |
| **The test vectors** TV-01…TV-08 (single copy) | |

Runtime rules (the package runs on Node 22, browsers and Hermes on Android):
- Dependencies: `decimal.js`, `zod` only.
- No `Buffer`, `fs`, `crypto`, `process`, DOM APIs, or `Intl` features Hermes lacks. Lakh grouping and Bangla digits are implemented by hand (not `Intl.NumberFormat('en-IN')`), so output is identical everywhere.
- Every function is pure and deterministic; time comes in as a parameter (no `Date.now()` inside).
- The package **never imports from the backend's `src/`** (ESLint `no-restricted-imports`); the backend imports it only as `@khamarpro/shared`, never by relative path.

---

## 2. Layout Inside the Backend Repo

```
khamarpro-backend/
├── package.json                       # the NestJS app + "workspaces": ["packages/*"]
│                                      # dependency "@khamarpro/shared": "*" (linked from packages/shared)
│                                      # scripts: "build:shared", and prebuild/pretest/pretypecheck run it
├── package-lock.json                  # one lockfile for app + package
├── src/                               # NestJS app; src/shared re-exports the package + backend-only helpers
├── packages/
│   └── shared/
│       ├── src/
│       │   ├── index.ts               # public API (explicit named exports only)
│       │   ├── money/                 # Money, Kg, Percent, roundHalfUp, sum
│       │   ├── dates/                 # LocalDate, dhakaToday(nowUtc), addDays, daysBetween
│       │   ├── enums/                 # Species, BatchStatus, Severity, AlertType, Role, MergeClass …
│       │   ├── errors/                # ErrorCode, messages.bn.ts, messages.en.ts
│       │   ├── calculations/
│       │   │   ├── poultry.ts         # population, mortality %, livability, FCR, EPEF
│       │   │   ├── fish.ts            # biomass, SGR, pond FCR
│       │   │   ├── layer.ts           # HDP, egg mass
│       │   │   ├── uniformity.ts      # CV %
│       │   │   ├── heat-stress.ts     # THI by formula id, band resolution
│       │   │   ├── feed-days.ts
│       │   │   ├── withdrawal.ts
│       │   │   ├── profit.ts          # FULL / DIRECT modes, cost per kg
│       │   │   ├── dealer-credit.ts   # markup vs cash price
│       │   │   ├── allocation.ts      # DAYS, AREA, POP_DAYS
│       │   │   ├── area.ts            # areaToSqm: decimal, bigha, acre, hectare, ft², m² (B12)
│       │   │   ├── batch.ts           # curveTargetAt, batchStageAt, placementCost (B14), deviationPct (B19)
│       │   │   ├── daily.ts           # feedLineKg, lateEntry (B15)
│       │   │   ├── units.ts           # toStockUnit: bags, vials and small units in the unit of the stock (B20)
│       │   │   └── costing.ts         # FIFO / WAVG consumption maths
│       │   ├── format/                # formatMoney, formatNumber, formatKg, toBnDigits, parseLocalizedDecimal
│       │   ├── schemas/               # zod: daily-record, sale, purchase, health-event, sync-op …
│       │   ├── sync/                  # protocol.ts: limits, entity names, op types, result statuses, merge classes, isRetryableRejection (B18)
│       │   ├── tokens/                # colors, highContrast, space, radius, size
│       │   └── entitlements/          # capabilities.ts: capability names + farm-role matrix (B10, user.view B11, farm.create B12); plan and farm-activity checks later
│       ├── test/
│       │   ├── fixtures/calculations/ # TV-01…TV-08 JSON — THE copy
│       │   └── vectors.test.ts        # runs every vector
│       ├── dist/                      # build output — gitignored on normal branches; only inside release tags (§4)
│       ├── package.json               # "name": "@khamarpro/shared", "private": true, exports map (CJS + ESM + types)
│       ├── tsconfig.json
│       ├── vitest.config.mts
│       ├── README.md                  # copied into each release tag
│       └── tsup.config.ts             # builds dist/index.cjs, dist/index.mjs, dist/index.d.ts (takes ~2 s)
```

Lint, typecheck, tests (≥ 95% coverage on calculations) and the build of the package are part of the backend's local check run (`Backend/GitWorkflow.md` A4); the release is the local procedure in §4.

How the backend uses it:
- `npm ci` at the repo root links `packages/shared` into `node_modules/@khamarpro/shared`.
- `npm run build:shared` (`npm run build -w @khamarpro/shared`) runs automatically before `build`, `test`, `typecheck` and `start:dev`, so `dist/` always exists locally (and later on the host).
- Backend Jest maps `@khamarpro/shared` to `packages/shared/src` (`moduleNameMapper`) so tests see source changes without a rebuild.
- The backend always runs the package code from the **same commit** — it never needs a version bump.

`"private": true` only blocks accidental `npm publish`; installing from git still works.

---

## 3. Installing It in Web and Mobile

Web and mobile install a **release tag** from the backend repo (no npm registry, free):

```jsonc
// package.json in khamarpro-web and khamarpro-mobile
"dependencies": {
  "@khamarpro/shared": "git+https://github.com/<you>/khamarpro-backend.git#shared-v1.0.0"
}
```

A `shared-v*` tag points to a small commit that holds **only** the package (with `dist/` already built) at its root — not the backend code — so npm installs it like any package and the client never downloads or builds the API.

### Access to the backend repo
The backend repo is normally **private**, so web and mobile need read access to install from it:

| Where | How |
|---|---|
| Your machine | Already works if `git clone` of the backend works (run `gh auth setup-git` once so npm's git uses your GitHub login) |
| GitHub Actions (web, mobile) — deferred, no workflows now | Secret `SHARED_REPO_TOKEN` = fine-grained personal access token, **only** repository `khamarpro-backend`, permission *Contents: Read-only*. Before `npm ci`: `git config --global url."https://x-access-token:${SHARED_REPO_TOKEN}@github.com/".insteadOf "https://github.com/"` |
| Vercel (web) — deferred | Same token as env var `SHARED_REPO_TOKEN`; Install Command: `git config --global url."https://x-access-token:${SHARED_REPO_TOKEN}@github.com/".insteadOf "https://github.com/" && npm ci` |
| Render (backend) — deferred | Nothing — the backend uses the workspace copy |

While everything is built locally, only the "Your machine" row applies and no token is created. When hosting starts: fine-grained tokens expire (maximum one year); put the expiry date in your calendar and rotate it in the web repo, the mobile repo and Vercel together. If the backend repo is public, the token is not needed at all.

Consumer notes:
- **Backend (NestJS, CommonJS):** resolves `dist/index.cjs` through the `exports` map.
- **Web (Next.js):** resolves the ESM build; no `transpilePackages` needed because `dist/` is pre-built.
- **Mobile (Expo / Metro):** resolves the ESM build; Metro's `unstable_enablePackageExports` is on by default in current Expo SDKs.

---

## 4. Versioning and Release

- Version lives in `packages/shared/package.json`. SemVer: breaking change to a function signature or schema = major; new export = minor; fix = patch. Use `0.x` while the MVP is being built and `1.0.0` at MVP (SH08).
- Tags are named **`shared-vX.Y.Z`** so they never clash with the backend's own `vX.Y.Z` app tags (a future `deploy-production.yml`, deferred until launch, would react only to `v*.*.*`).
- Release (only when web or mobile needs the change):
  1. Merge the PR that changes `packages/shared` and bumps its version to `develop`.
  2. On your machine, with `develop` pulled and the working copy clean, run from the backend root:
     - `npm ci`, then lint, typecheck, tests and build for `@khamarpro/shared`;
     - stop if tag `shared-vX.Y.Z` already exists;
     - copy `packages/shared` (`src/`, `dist/`, `package.json`, `README.md`; no `node_modules`) to a temp folder, make a single commit there "`@khamarpro/shared vX.Y.Z (from <backend sha>)`", tag it `shared-vX.Y.Z` and push **only the tag** to the backend repo.

     ```bash
     v=$(node -p "require('./packages/shared/package.json').version")
     git fetch --tags && ! git rev-parse -q --verify "refs/tags/shared-v$v" || { echo "shared-v$v exists"; exit 1; }
     npm ci && npm run lint && npm run typecheck -w @khamarpro/shared && npm run test:shared && npm run build:shared
     sha=$(git rev-parse --short HEAD); tmp=$(mktemp -d)
     cp -r packages/shared/src packages/shared/dist packages/shared/package.json packages/shared/README.md "$tmp"/
     git -C "$tmp" init -q && git -C "$tmp" add . && git -C "$tmp" commit -qm "@khamarpro/shared v$v (from $sha)"
     git -C "$tmp" tag "shared-v$v" && git -C "$tmp" push "$(git remote get-url origin)" "shared-v$v"
     ```
  3. Web and mobile bump in a PR titled `build(shared): bump to shared-vX.Y.Z`.
- **Formula changes** follow README rule 3: update `DomainModelAndBusinessRules.md` + the vector JSON + the code in one backend PR, release, then bump mobile in the same week. The server's authoritative values and the phone's offline values run the same code.
- Compatibility rule: the backend you run (now: local `develop`; later: the hosted prototype) may be ahead of the last shared release, never behind it. Before a mobile milestone build, its `shared-v` tag must equal the `packages/shared` version on the backend commit it is tested against.

---

## 5. Git Workflow (steps SH01–SH08, in the backend repo)

The SH steps are normal branches in **`khamarpro-backend`** (same conventions: Conventional Commits with scope `shared`, squash merge into `develop`). Do SH01–SH05 right after B02 (CI) — about one to two days — because B06/B07 and the first web and mobile steps need them. Release a `shared-v0.x.0` tag whenever a web or mobile step in the "Needed by" column is next.

| Step | Branch | Commits | Needed by |
|---|---|---|---|
| SH01 | `build/sh01-shared-workspace` | `build(shared): npm workspace packages/shared with typescript strict, tsup dual build, vitest` · `build(shared): root build:shared script run before build/test/typecheck; jest moduleNameMapper` · `ci(shared): lint, typecheck, test, build the package in ci.yml` · `ci(shared): shared-release workflow creating shared-v* tags` · `docs(shared): README with install instructions` | everything below |
| SH02 | `feature/sh02-money-dates` | `feat(shared): Money, Kg, Percent on decimal.js with half-up rounding` · `feat(shared): LocalDate and Dhaka helpers` · `test(shared): money and date edge cases` | B06, FE04, MB05 |
| SH03 | `feature/sh03-enums-errors` | `feat(shared): domain enums from DomainModel §2` · `feat(shared): error codes with bn/en messages` | B06, FE06, MB08 |
| SH04 | `feature/sh04-calculations` | `test(shared): add calculation fixtures TV-01..TV-08` · `feat(shared): poultry, fish, layer, uniformity` · `feat(shared): profit, dealer credit, allocation, costing, withdrawal, THI, feed days` | B07, MB06 |
| SH05 | `feature/sh05-format` | `feat(shared): lakh/crore money, numbers, kg, Bangla digits, localized decimal parsing` · `test(shared): bn/en, negatives, 0.5 rounding` | FE04, MB05 |
| SH06 | `feature/sh06-tokens-entitlements` | `feat(shared): colours, high-contrast, spacing, sizes` · `feat(shared): permission/activity/entitlement helper` | FE03, MB04 |
| SH07 | `feature/sh07-schemas` | `feat(shared): zod schemas for sync ops and daily record, sale, purchase, health event payloads` · `feat(shared): entity names, op types, merge classes` | B18, MB14, MB15 — the second commit is done (0.10.0, with B18). The Zod schemas come with the app: the server checks payloads with the DTOs of REST |
| SH08 | (on `develop`) | `chore(shared): release 1.0.0` + local shared release (§4) → tag `shared-v1.0.0` | MVP |

SH01 originally added the package checks to `ci.yml` and a `shared-release.yml` workflow. Both were removed on 21 Dec 2026 (`Backend/GitWorkflow.md` A0): the checks are part of the local check run and the release is the local procedure in §4. Since 26 Dec 2026 the package's tests, Vitest config and README are on GitHub again with the rest of the source; GitHub still runs no workflows.

Implementation milestones add calculations and schemas as backend/Web/Android dependencies are completed; every retained SRS v1.0 formula and contract must exist before general availability.

---

## 6. Rules for Working Here

- Pure TypeScript, strict mode, no `any`. Named exports only.
- Money and weights are `Decimal` / decimal strings, never `number`.
- Every new function: unit tests; every formula: a vector in `packages/shared/test/fixtures/calculations` matching `DomainModelAndBusinessRules.md` §7.
- Never import from the backend's `src/`, NestJS, Prisma or any Node-only API inside `packages/shared`.
- Do not add a dependency without asking (it ships inside the mobile APK and the web bundle).
- Must run unchanged on Node, browsers and Hermes.
- A change here affects web and mobile: say in the PR whether a shared release (§4) is needed.

---

## 7. SRS v1.0 Shared Contracts

Add additive enums and schemas for cattle/goat/sheep species, production purposes, independent animal statuses, group/flock types, reproduction/birth outcomes, newborn/weaning, grazing, wool, procurement, workforce, assets, accounting, subscription/entitlement and support access.

The package owns:

- species terminology maps and version-tolerant enum decoding;
- gestation-date estimates and TV-09–TV-20 calculation fixtures;
- litter, survival, weaning, ADG, feed-cost, wool-balance/profit and allocation formulas;
- journal balance/source-idempotency validation and entitlement-decision schemas;
- money, quantity, unit, local-date and rounding behavior shared by backend, Web and Android;
- stable Bangla/English error codes for livestock, accounting, entitlement and support-grant failures.

It does not own database access, NestJS services, React components, platform secrets, payment verification or policy decisions requiring server authorization. It must continue to run unchanged on Node, browsers and Hermes and has no iOS-specific surface.
