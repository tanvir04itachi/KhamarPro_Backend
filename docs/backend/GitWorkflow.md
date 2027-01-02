# KhamarPro Backend — Git Workflow and Step-by-Step Push Plan

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.32 (3 Jan 2027) — B33 marked done, with the commits as made (1.31 (2 Jan 2027) — B32 marked done, with the commits as made (1.30 (1 Jan 2027) — B31 marked done, with the commits as made (1.29 (1 Jan 2027) — B30 marked done, with the commits as made; the sales memo moved to B31 (1.28 (1 Jan 2027) — B29 marked done, with the commits as made (1.27 (31 Dec 2026) — B28 marked done, with the commits as made (1.26 (31 Dec 2026) — B27 marked done, with the commits as made (1.25 (31 Dec 2026) — B26 marked done, with the commits as made; `WITHDRAWAL_CONFLICT` moved to B28 (1.24 (30 Dec 2026) — B25 marked done, with the commits as made and what B25 leaves out (1.23 (30 Dec 2026) — B24 marked done, with the commits as made and what B24 leaves out (1.22 (30 Dec 2026) — B23 marked done, with the commits as made and what B23 leaves out (1.21 (30 Dec 2026) — B22 marked done, with the commits as made and what B22 leaves out (1.20 (30 Dec 2026) — follow-ups decided by the owner: cancelling a purchase (B29), changed cost of a closed batch (B30), owner-only costing method (1.19 (30 Dec 2026) — B21 marked done, with the commits as made and what B21 leaves out (1.18 (30 Dec 2026) — B20 marked done, with the commits as made and what B20 leaves out (1.17 (30 Dec 2026) — B19 marked done, with the commits as made and what B19 leaves out (1.16 (30 Dec 2026) — B18 follow-up: corrections made offline (1.15 (29 Dec 2026) — B18 marked done, with the commits as made and what B18 leaves out (1.14 (29 Dec 2026) — B17 marked done, with the commits as made and what B17 leaves out (1.13 (28 Dec 2026) — B16 marked done, with the commits as made and what B16 leaves out (1.12 (28 Dec 2026) — B15 marked done, with the commits as made and what B15 leaves out (1.11 (28 Dec 2026) — B14 marked done, with the commits as made and what B14 leaves out (1.10 (28 Dec 2026) — B13 marked done, with the commits as made and what B13 leaves out (1.9 (28 Dec 2026) — B12 marked done, with the commits as made and what B12 leaves out (1.8 (27 Dec 2026) — B11 marked done with the commits as made (the planned recovery-code header was over 72 characters) and what B11 leaves out (1.7 (27 Dec 2026) — B10 marked done; two commit headers start with "add" (commitlint refuses a capital letter) (1.6 (26 Dec 2026) — B09 marked done, with the §3 auth endpoints it does not cover; two B09 commit headers shortened to the 72-character limit (1.5, 26 Dec 2026: no Docker: native PostgreSQL 18 + Memurai (B04), integration tests on throwaway local databases, tester codes deferred with hosting (B09, B37); the docs mirrored to GitHub name no local tool files and no coding assistants (1.4, 26 Dec 2026: local build, no hosting: GitHub stores the full source and runs no workflows; B05a and deploy workflows deferred (A0); 1.3, 21 Dec 2026: deployment files only on GitHub; 1.2, 18 Dec 2026: "On the farm" notes for every Part B phase; 1.1, 12 Dec 2026: free-tier prototype hosting)))))))))))))))))))))))))))) |
| Repo | `khamarpro-backend` |
| Companion files | `Frontend/GitWorkflow.md`, `MobileApp/GitWorkflow.md` (same conventions, different steps) |

This file has two parts:
- **Part A** — the rules: branches, commits, PRs, tags, and the exact commands.
- **Part B** — the build order: 62 small steps from an empty folder to Release 1.0 (B05a, the first hosted deploy, is deferred). Each step is one branch → one or more commits → local check run → one PR → merge → push to GitHub. Do them in order; each step leaves the repo working and green on the local stack.

---

# Part A — Rules

## A0. What Lives on GitHub (since 26 Dec 2026)

The project is built and run **locally**; GitHub only **stores** the code. Nothing is deployed and GitHub runs no workflows. This replaces the 21 Dec 2026 rule that kept only deployment files on GitHub.

| On GitHub (tracked: the full source) | Never pushed |
|---|---|
| `src/` with its `*.spec.ts` tests, `src/cli/`; `packages/shared` (source, tests, configs, README); `prisma/` (schema, migrations, seed); `test/` (integration, RLS, e2e, fixtures); `scripts/` (key generation, `db:setup`, `db:reset`, boot check); `docs/` (the RequiredMDFiles mirror, ADRs, runbooks); ESLint, Prettier, `.editorconfig`, husky, commitlint, Jest/Vitest configs; `.env.example`; `CHANGELOG.md`; `README.md`; PR and issue templates; `package.json`, `package-lock.json`, `nest-cli.json`, `tsconfig*.json`, `.nvmrc`, `.gitattributes`, `.gitignore` | Secrets: `.env`, `keys/`, `*.pem`, dumps (A8). Build output: `node_modules/`, `dist/`, `coverage/`, `packages/shared/dist/`, `openapi.json`, `.storage/`. Machine-local tool files and `docs/backend/MasterAIContextPrompt.md`, excluded through `.git/info/exclude` so their names do not appear in the repo's ignore files |
| No workflow files: `.github/workflows/` stays empty (no CI, no deploy, no cron tick, no backup) | Hosting files (`render.yaml`, deploy hooks, launch container images) until hosting starts |

Rules that follow from this:
- **"CI" in these documents means the local check run (A4).** GitHub runs no lint, test, security or deploy workflow. Open a PR only after the local check run passes, and say so in the PR description.
- **Branch protection** (`main` and `develop`): pull request required (`main`: 1 approval, owner may bypass), linear history, no force-push, no deletion. There are no required status checks.
- **No GitHub secrets.** Nothing on GitHub needs credentials. Secrets stay in `.env` and `keys/` on the developer's machine.
- **Shared releases** run locally (`../SharedPackage.md` §4); the `shared-vX.Y.Z` tag is pushed so the web and mobile repos can install it.
- **Commits carry only the author's name**: no `Co-Authored-By` or tool attribution lines in commits or PR descriptions.
- Machine-specific files (editor settings, local data) go into `.gitignore` in the same change that adds them.
- **Deferred until hosting starts:** B05a, `deploy-prototype.yml`, `cron-tick.yml`, `deploy-production.yml`, the weekly backup, the hosted prototype mode (tester codes, `OTP_MODE`) and the launch container images (`EnvironmentAndDeployment.md` §4–§10, `../FreeTierDeployment.md`).

## A1. Branch Model

```
main ─────────●─────────────────●──────────────●──────▶  release tags v1.0.0, v1.1.0 … (stored on GitHub; no deploy)
               \               / \            /
release/1.0.0   \     ●───●───●   \          /
                 \   /             \        /
develop ──●───●───●───●───●───●─────●───●──●──────────▶  integration branch, run and demoed locally
           \     /   \   /                 \
feature/…   ●───●     ●─●                   hotfix/… (from main, merged to main AND develop)
```

| Branch | From | Merges into | Deploys to | Protected |
|---|---|---|---|---|
| `main` | — | — | Nothing (tags stored on GitHub; deploys deferred) | Yes: PR only, 1 review, linear history (A0) |
| `develop` | `main` | `release/*` | Nothing (run locally) | Yes: PR only, linear history (A0) |
| `feature/<step>-<slug>` | `develop` | `develop` | — | No |
| `fix/<issue>-<slug>` | `develop` | `develop` | — | No |
| `release/<x.y.z>` | `develop` | `main` and back to `develop` | — (RC tested on the local stack) | Yes |
| `hotfix/<x.y.z>-<slug>` | `main` | `main` and `develop` | — | Yes |
| `docs/<slug>` | `develop` | `develop` | — | No |

Branch names: lowercase, kebab-case, include the step number from Part B: `feature/b15-daily-records`.

## A2. Commit Messages (Conventional Commits)

```
<type>(<scope>): <short summary in imperative, ≤ 72 chars>

<optional body: what and why; wrap at 100>

Refs: FR-DLY-01, FR-DLY-08, AC-05
```

| Type | Use for |
|---|---|
| `feat` | New behaviour |
| `fix` | Bug fix |
| `refactor` | No behaviour change |
| `perf` | Performance |
| `test` | Tests only |
| `docs` | Docs only |
| `build` | Dependencies, build tooling |
| `ci` | Workflows |
| `chore` | Housekeeping |
| `db` | Migration-only commit (custom type allowed by commitlint config) |

Scopes: module names (`identity`, `batches`, `daily-records`, `sync`, `dealer` …) or `infra`, `deps`, `docs`, `config`.

Breaking API change: add `!` and a `BREAKING CHANGE:` footer — and it must go to `/api/v2`, never silently break v1.

## A3. One-Time Repository Setup

```bash
# 1. Create the folder and init
mkdir khamarpro-backend && cd khamarpro-backend
git init -b main

# 2. Identity (once per machine)
git config user.name  "Your Name"
git config user.email "you@example.com"
git config pull.rebase true
git config fetch.prune true
git config core.autocrlf input        # Windows: avoid CRLF churn

# 3. First commit (README + .gitignore + .nvmrc)
git add .
git commit -m "chore: initialize repository"

# 4. Create the empty GitHub repo first (web UI or gh), then:
git remote add origin git@github.com:<you>/khamarpro-backend.git   # personal account
git push -u origin main

# 5. Create develop
git switch -c develop
git push -u origin develop

# 6. On GitHub: Settings → Branches → protect main and develop
#    (require PR, require linear history, block force-push and deletion; no status checks, A0)
#    Settings → General → default branch = develop; allow squash merge only.
```

With GitHub CLI:
```bash
gh repo create <you>/khamarpro-backend --private --source=. --remote=origin --push
```

## A4. The Loop for Every Step

```bash
# start
git switch develop
git pull
git switch -c feature/b15-daily-records

# work in small commits
git add -p                                  # review hunks
git commit -m "feat(daily-records): add create endpoint with population check"
git add -p
git commit -m "test(daily-records): cover POPULATION_EXCEEDED and idempotency"

# keep up to date with develop
git fetch origin
git rebase origin/develop                   # resolve conflicts, then: git rebase --continue

# local check run (A0: this is the CI; GitHub runs none of it). Needs the local PostgreSQL
# (DATABASE_ADMIN_URL in .env) for test:int; no Docker.
npm run lint && npm run format:check && npm run typecheck && npm run test:shared \
  && npm run test:unit && npm run test:int && npm run test:e2e && npm run build && npm run boot:check
gitleaks git --no-banner && npm audit --omit=dev    # secrets and dependency check

# push and open PR
git push -u origin feature/b15-daily-records
gh pr create --base develop --title "feat(daily-records): daily entry API (B15)" --body-file .github/PULL_REQUEST_TEMPLATE.md

# after approval: squash-merge in GitHub, then locally
git switch develop
git pull
git branch -d feature/b15-daily-records
git push origin --delete feature/b15-daily-records   # if GitHub didn't auto-delete
```

If you pushed and then rebased: `git push --force-with-lease` (never plain `--force`, never on `develop`/`main`).

## A5. Pull Request Template (`.github/PULL_REQUEST_TEMPLATE.md`, local only)

```markdown
## What
<one paragraph>

## Step / Requirements
Step: B15 · SRS: FR-DLY-01..08 · AC: AC-05 · Endpoints: POST /batches/{id}/daily-records

## How to verify
- [ ] `npm run test:e2e -- daily-records`
- [ ] Swagger: try POST with mortality > population → 422

## Checklist
- [ ] Local check run passed (A4)
- [ ] Tests (unit / integration / e2e) added
- [ ] RLS policy + test for new tables
- [ ] docs/APIEndpoint.md updated
- [ ] Migration is expand-safe
- [ ] bn/en error messages
```

## A6. Releases and Tags

```bash
# cut a release from develop
git switch develop && git pull
git switch -c release/1.0.0
# bump version in package.json, update the local CHANGELOG.md
git commit -am "chore(release): 1.0.0"
git push -u origin release/1.0.0
gh pr create --base main --title "Release 1.0.0"

# after merge to main:
git switch main && git pull
git tag -a v1.0.0 -m "KhamarPro backend 1.0.0 (MVP)"
git push origin v1.0.0                       # stores the tag on GitHub; nothing deploys

# back-merge main into develop
git switch develop && git pull
git merge --no-ff origin/main -m "chore: back-merge release 1.0.0"
git push
```

Version rules (SemVer): MVP = `1.0.0`; Release 1.0 = `1.1.0`; Release 1.0 = `2.0.0`; fixes = patch. Pre-releases (tested on the local stack): `v1.0.0-rc.1`.

## A7. Hotfix

```bash
git switch main && git pull
git switch -c hotfix/1.0.1-otp-timeout
# fix + test
git commit -am "fix(identity): extend otp lockout reset to 15 min"
git push -u origin hotfix/1.0.1-otp-timeout
gh pr create --base main --title "Hotfix 1.0.1"
# after merge: tag v1.0.1 on main, then merge main → develop (as in A6)
```

## A8. Things Never to Commit

`.env`, `keys/*.pem`, `*.p12`, service-account JSON, Supabase service-role key or connection strings, `render.yaml` with secret values, database dumps, `.storage/`, `node_modules/`, `dist/`, `coverage/`, real farmer data. `gitleaks` runs in the local pre-commit hook and in the local check run (A4). If a secret is committed: rotate it immediately, then remove it from history with `git filter-repo` and force-push with the team's agreement.

---

# Part B — Step-by-Step Build and Push Plan

Legend: **Branch** · **Commits** (suggested, in order) · **Done when**. Steps marked ⛳ end a milestone — demo it on the local stack (backend on native PostgreSQL + Memurai, web on `localhost:3001`, Android app on an emulator or a phone on the same Wi-Fi). Nothing is hosted; "the prototype" in these notes means the app running locally until hosting starts (`EnvironmentAndDeployment.md` §3).

Each phase opens with **On the farm**: what real users can do once the phase is merged, and how its main features behave day to day. The worked numbers come from the test vectors in `../DomainModelAndBusinessRules.md` §7, so they match the formulas the code must produce. These notes explain the steps; the SRS remains the source of truth for every rule.

## Phase 0 — Foundation (Weeks 1–3, during product Phase 0)

**On the farm:** nothing a farmer can see yet. This phase lays the ground that every later feature depends on.

- **Exact money and weights.** A price of ৳116.35 per kg is stored as a decimal, never a floating-point number, so a profit report never drifts by a few paisa. Rounding is half-up and only for display.
- **Bangladesh dates.** Business dates follow Asia/Dhaka time. An entry made at 11:30 pm on the farm belongs to that day, not to the next UTC day.
- **One copy of every formula.** FCR, mortality %, profit and the rest live once in `@khamarpro/shared`. The server, the web portal and the Android app show the same figure for the same batch, even when the phone is offline.
- **Each customer's data is walled off in the database.** Row-level security means a bug in one endpoint still cannot show one farm's records to another farm.
- **Safe configuration.** The server refuses to start with missing or unsafe settings, for example a fixed test OTP switched on outside local development.
- **Runs on one machine.** The whole stack runs on the developer's computer; GitHub only stores the code. The code still follows the free-plan limits (one process, low memory), and the apps show "server starting" instead of an error when the API is slow to answer, so hosting can be added later without changes.

### B01 — Repository skeleton
- **Branch:** `chore/b01-skeleton` (first commits may go directly on `main` before protection, see A3)
- **Commits:**
  1. `chore: initialize repository` — README, `.gitignore` (Node), `.editorconfig`, `.nvmrc`
  2. `build: scaffold NestJS 11 app with npm and strict tsconfig`
  3. `build: add eslint, prettier, lint-staged, husky, commitlint`
  4. `docs: add RequiredMDFiles shared docs and backend docs under docs/`
  5. a local-only project context file (never committed)
- **Done when:** `npm run lint && npm run build` pass; hooks reject a bad commit message.
- Since 26 Dec 2026 the tooling and docs from commits 3–4 are tracked on GitHub again; the local context file (step 5) stays local only (A0).

### B02 — CI pipeline
- **Branch:** `ci/b02-github-actions`
- **Commits:** `ci: add lint, typecheck, unit test workflow` · `ci: add gitleaks and dependency audit` · `docs: add PR and issue templates, CODEOWNERS`
- **Done when:** the checks pass. Since 26 Dec 2026 GitHub runs no workflows: the `ci.yml` and `security.yml` checks are the local check run (A4), `.github/workflows/` stays empty, branch protection requires no status checks, and the PR and issue templates are tracked (A0).

### SH01–SH05 — Shared package (`packages/shared`)
- Do these right after B02, in this repo: steps, branches and commits are in `../SharedPackage.md` §5 (about one to two days). SH06–SH08 follow when web/mobile need them.
- Do a shared release (`../SharedPackage.md` §4, run locally) whenever a web or mobile step is waiting for a shared change (tags `shared-v0.x.0`).

### B03 — Config, logging, health
- **Branch:** `feature/b03-config-logging`
- **Commits:** `feat(config): validate env with zod schema (incl. forbidden prototype combinations)` · `feat(infra): add pino logging with request id and redaction` · `feat(infra): add /health and /ready endpoints` · `feat(infra): add global error filter and response envelope` · `feat(infra): PROCESS_ROLES bootstrap (api, worker, scheduler in one process)`
- **Done when:** app refuses to boot with missing env; `/health` returns 200; errors follow APIEndpoint §2.

### B04 — Local infrastructure
- **Branch:** `build/b04-local-infra`
- **Commits:** `build: add db:setup for owner and app roles, database and extensions` · `docs: native postgresql 18 and memurai setup`
- **Done when:** on a clean Windows machine with PostgreSQL 18 and Memurai installed, `npm run db:setup` + `npm run db:migrate` + `npm run start:dev` works. (First built on 15 Dec 2026 with docker-compose; replaced by native services on 26 Dec 2026, no Docker.)

### B05 — Prisma, base migration, RLS plumbing
- **Branch:** `feature/b05-prisma-rls`
- **Commits:** `build: add prisma and decimal.js (url + directUrl)` · `db: create khamar_app role, revoke anon/authenticated grants, sync_seq sequence, trigger functions, app_tenant() helpers` · `feat(infra): add TenantPrismaService that sets RLS session vars` · `test(infra): add throwaway test-database helper and RLS test generator skeleton`
- **Done when:** integration test proves `set_config` is applied inside the transaction.

### B05a — First prototype deploy (free tier) — DEFERRED
- **Status:** not done while the project is built locally (A0). Skip it and continue with B06. When the owner decides to host, do it then, before the first hosted demo.
- **Branch:** `ci/b05a-deploy-prototype`
- **Before coding:** do `../FreeTierDeployment.md` §5.2–5.3 and §5.6 (Supabase project, Render web service + Key Value, UptimeRobot, GitHub secrets).
- **Commits:** `ci: deploy-prototype workflow (build check, migrate via session pooler, Render deploy hook, health wait)` · `ci: weekly encrypted backup workflow` · `docs: runbooks for supabase-paused and render-down`. Since 21 Dec 2026 the backup is a weekly local run of `scripts/backup.sh` (`../FreeTierDeployment.md` §9) and the runbooks are in the local `docs/` (A0).
- **Done when:** merging to `develop` migrates Supabase and the new SHA shows on `https://<api>.onrender.com/api/v1/health`; Supabase Data API is off.

### B06 — Shared kernel
- **Branch:** `feature/b06-shared-kernel`
- **Needs:** SH02 + SH03 merged (`packages/shared`, `../SharedPackage.md`).
- **Commits:** `feat(shared): src/shared re-exports Money, LocalDate/Dhaka helpers, enums and error codes from @khamarpro/shared; add Clock` · `feat(shared): DomainError using the shared error codes with bn/en messages` · `feat(shared): add uuid7, cursor pagination`
- **Done when:** unit tests green.

### B07 — Calculations from the shared package
- **Branch:** `feature/b07-calculations`
- **Needs:** SH04 merged (formulas + TV-01..TV-08 live in `packages/shared` — `../SharedPackage.md`).
- **Commits:** `feat(shared): re-export calculations from @khamarpro/shared in src/shared` · `test(shared): smoke test that TV-01 values come back through the re-export`
- **Done when:** `src/` imports formulas only from `@khamarpro/shared`; no formula code outside `packages/shared`.

## Phase 1 — Identity, Tenancy, Farms (Weeks 3–6)

**On the farm:** a farmer installs the app, types a mobile number and enters the one-time code sent by SMS. While the project runs locally there is no SMS: the code is printed in the log (`SMS_PROVIDER=fake`, fixed `123456` with `OTP_DEV_FIXED=true`). Tester codes for a hosted prototype are deferred with hosting. Signup creates the farmer's account and first farm, and shows a plain Bangla statement that the farmer owns the data and no dealer, company or programme sees it without the farmer's consent (FR-TEN-08).

- **Farms and units.** The owner adds sheds and ponds with their size in local units (decimal/shotok, bigha, square feet). The server converts every size to one standard so farms can be compared. Each unit has a status: empty, preparing, active, cleaning, resting or maintenance.
- **People and roles.** The owner invites a manager and workers by mobile number. Each role sees only what it needs: a worker records deaths and feed but never sees prices, costs or profit (AC-12).
- **Lockout and recovery.** Five wrong attempts lock the account. A worker in a weak-network area who cannot receive the SMS can still log in with a one-time code issued by the owner (FR-USR-08).
- **Outside help.** The owner can give a vet time-limited access to the farm and take it back at any time (FR-USR-06).
- **Starting data.** The catalog supplies species, breeds, growth targets and vaccination templates, so a new broiler or Sonali batch starts with sensible targets.

At milestone M1 a tester can log in and set up a farm on the local stack.

### B08 — Tenancy schema
- **Branch:** `feature/b08-tenancy-schema`
- **Commits:** `db(tenancy): add tenant, app_user, membership, farm_access, invitation tables with RLS` · `test(tenancy): RLS isolation tests for tenancy tables`

### B09 — OTP auth and tokens
- **Branch:** `feature/b09-otp-auth`
- **Commits:** `feat(identity): add SmsPort with fake and log adapters (no paid provider yet)` · `feat(identity): implement OTP request and verify with rate limits` · `feat(identity): issue RS256 access and rotating device refresh tokens` · `feat(identity): signup creates tenant, records data-ownership acceptance` · `test(identity): e2e for OTP login, signup, refresh reuse detection`
- **Refs:** FR-TEN-01, FR-TEN-08, FR-USR-01, NFR-SEC-01/03 (SMS delivery itself waits for launch — `../FreeTierDeployment.md` §6)
- **Done 26 Dec 2026** (PROJECT_LOG Entry 27): OTP request/verify, signup, refresh. Not in B09: the failed-login lockout counter (B11); `/auth/logout`, `/auth/login/password`, `/auth/password`, `/auth/password/reset` and `/auth/otp/voice` (APIEndpoint §3) still need a step before general availability.

### B10 — Request context, guards, RBAC
- **Branch:** `feature/b10-rbac`
- **Commits:** `feat(common): add JwtAuthGuard and TenantContextInterceptor` · `feat(common): capability matrix and RolesGuard` · `feat(common): add FarmScopeGuard and finance field stripping` · `test(common): worker cannot access finance (AC-12)`
- **Done 27 Dec 2026** (PROJECT_LOG Entry 32). Farm scope checks farms only; unit and batch scope follow with their tables (B12, B13). Access grants (B11) and consent-based access (consent module) extend `TenantContextGuard`.

### B11 — Users, invitations, lockout, recovery
- **Branch:** `feature/b11-users-invitations`
- **Commits:** `db(tenancy): access_grant, recovery_code, login_attempt with RLS` · `feat(identity): lockout, recovery codes and voice OTP port` · `feat(tenancy): me, team, invitations and access grants` · `test(tenancy): e2e for users, invitations, recovery and grants` · `docs: users, invitations, lockout and recovery (B11)`
- **Refs:** FR-USR-03–06, 08; AC-22
- **Done 27 Dec 2026** (PROJECT_LOG Entry 34). Invited numbers without an account join through `POST /invitations/{token}/signup`; access grants need an existing account; the recovery IP limit is counted in Postgres (`login_attempt`). Not in B11: `PATCH /users/{userId}`, `POST /me/push-tokens`, the `/tenant` endpoints, `/auth/otp/voice` (provider at launch), dealer/agent-assisted recovery (consent module), audit entries (B41); `unitIds` in invitations and farm id checks wait for units and farms (B12).

### B12 — Farms and units
- **Branch:** `feature/b12-farms-units`
- **Commits:** `db(farms): farm, unit, unit_status_log with RLS and sync triggers` · `feat(shared): area normalisation and farm.create` · `feat(farms): farm and unit CRUD with unit status transitions` · `feat(tenancy): check farms and units in invitations and grants` · `test(farms): e2e + cross-tenant 404 (AC-11)` · `docs: farms and units (B12)`
- **Refs:** FR-FRM-01–05, 11, 12; FR-USR-02; AC-11
- **Done 28 Dec 2026** (PROJECT_LOG Entry 35). Units are `SHED`, `POND` and `GHER`; livestock unit types and farm activities (FR-FRM-02, FR-FRM-13) come with the SRS v1.0 extension steps. Not in B12: plan limits (billing), registration renewal reminders (alerts), preparations, leases, owners and unit links (R1.0 steps). `ACTIVE` is tied to a running batch since B14.

### B13 — Catalog (read API) and seed
- **Branch:** `feature/b13-catalog`
- **Commits:** `feat(shared): species groups, template status, schedule item types` · `db(catalog): catalog tables with RLS and catalog_version` · `chore(seed): placeholder catalog with DRAFT broiler and sonali` · `feat(catalog): read endpoints with ETag` · `docs: catalog read API and seed (B13)`
- **Done 28 Dec 2026** (PROJECT_LOG Entry 36). The seed holds only values from these documents; none is expert-reviewed. The Sonali template has a schedule but no growth curve or feed phases, because no document gives Sonali figures. Not in B13: heat bands (no values yet), water ranges and feed tables (fish steps), restricted substances (R1.0), the admin editors.
- ⛳ **Milestone M1 — "Login and set up a farm"** on the local stack (dev OTP).

## Phase 2 — Batches and Daily Records (Weeks 6–10)

**On the farm:** the farmer places 1,000 day-old chicks (DOC) in Shed 1. That production cycle is a **batch**. Every evening for about 35 days, a worker opens one screen and enters deaths, culls and feed given, with optional water, temperature and notes. Often there is no internet in the shed.

- **Population is never typed in.** It is always calculated: chicks placed minus deaths, culls, sales, transfers and losses. A worker cannot record 30 deaths when only 20 birds remain (BR-01).
- **Local units.** Feed can be entered in bags; the server converts using the bag size (25 or 50 kg).
- **Late changes need approval.** An entry for a date more than 3 days back goes to the manager for approval (BR-05). Old figures cannot be changed quietly.
- **Works offline.** The phone keeps working for at least 14 days without a connection. An amber banner appears after 7 days without a sync and a red one after 12 (FR-SYN-07). When the network returns, saved entries are sent. If two workers each recorded deaths for the same shed and day (3 and 2), the server adds them to 5 and flags the day for review instead of keeping only one (AC-04).
- **Photos.** Pictures of sick birds upload in small pieces and resume after a dropped connection.
- **Power cuts.** Outages, generator hours and fuel are logged per farm. The fuel cost is shared across the batches running that day (FR-DLY-13).
- **Weighing.** Every few days a worker weighs a sample of birds. The server works out the average weight and how even the flock is, and compares it with the template's growth curve.
- **Closing the batch.** A batch closes only when no birds remain (BR-02). Example (TV-01): 960 birds sold weighing 1,920 kg, 2,880 kg of feed eaten, 38 deaths and 2 culls. That gives FCR 1.50, mortality 4% and EPEF 365.7. A closed batch is read-only; any correction goes through an audited adjustment (AC-13).

At milestone M2 the mobile app can record offline and sync.

### B14 — Batches
- **Branch:** `feature/b14-batches`
- **Commits:** `feat(shared): template targets, batch stage, placement cost` · `db(batches): batch, stocking_line, batch_kpi, batch_adjustment` · `feat(farms): tie unit status ACTIVE to batches` · `feat(batches): place, list, edit, KPIs, close and adjust` · `docs: batches (B14)`
- **Refs:** FR-BAT-01, 02, 04, 05, 07, 08, 10; BR-02; INV-03, 09, 10; AC-11–13
- **Done 28 Dec 2026** (PROJECT_LOG Entry 37). Population, FCR and EPEF use the shared formulas (TV-01), but until B15 the only counts are those of closing and adjustments: daily records, samples (B19), sales and expenses add theirs in `BatchKpiRepository.totals` and `BatchKpiService.compute`. Not in B14: timeline, template updates (BR-06), schedule tasks, billing, dealer credit, contracts, suppliers, rolling culture, events after commit.

### B15 — Daily records
- **Branch:** `feature/b15-daily-records`
- **Commits:** `feat(shared): feed units and the late-entry rule` · `db(daily-records): entries, merged day, causes, edits, approvals` · `feat(batches): ledger for modules that write against a batch` · `feat(daily-records): entry, prefill, edits, causes, late approvals` · `docs: daily records (B15)`
- **Refs:** FR-DLY-01–04, 07–10; FR-SYN-03, 05; BR-01, BR-05; AC-04, 05, 13; TV-06
- **Done 28 Dec 2026** (PROJECT_LOG Entry 38). The daily records and the batch KPIs change in one transaction. Not in B15: stock consumption and `itemId`/`lotId` (inventory), photos (B17), the sync handler (B18), agent entries and their confirmation (BR-15), alert warnings and events, partitions (launch), `audit_log` (B41; until then the revision and approval rows are the record).

### B16 — Power outages
- **Branch:** `feature/b16-power-outages`
- **Commits:** `fix(infra): tell dates apart when comparing content` · `db(daily-records): power_outage` · `feat(daily-records): power outage and generator log (FR-DLY-13)` · `docs: power outages (B16)`
- **Refs:** FR-DLY-13; SRS §8.6; M-123, W-70
- **Done 28 Dec 2026** (PROJECT_LOG Entry 39). The batches and their shares of the fuel cost are computed when read. Not in B16: the expense of the fuel and its part in the batch cost (finance step), the long-outage alert FR-RSK-03 (alerts step), the sync handler (B18).

### B17 — Media uploads
- **Branch:** `feature/b17-media`
- **Commits:** `feat(shared): media enums and MEDIA_TYPE_NOT_ALLOWED` · `fix(infra): answer a body over the limit with 413` · `feat(infra): add StoragePort with local driver, signed links` · `db(media): media, media_upload and photos of deaths` · `feat(media): resumable uploads, checks, thumbnails, links` · `docs: media uploads (B17)`
- **Refs:** FR-SYN-06; FR-DLY-02; NFR-SEC-09; M-42, M-111, X-11
- **Done 29 Dec 2026** (PROJECT_LOG Entry 41). Photos attach to the causes of death; every other purpose is refused until its step registers it with `MediaDirectoryService`. Not in B17: the S3 driver (hosting), the photo cap per batch and "video off" (they belong to the hosted prototype, which is not in the code; `../FreeTierDeployment.md`), the rate limit, deleting abandoned uploads (`cleanup`, B22).

### B18 — Sync push/pull
- **Branch:** `feature/b18-sync`
- **Commits:** `feat(shared): sync protocol names, limits and error codes` · `db(sync): sync_op_log, conflict_log, revocation_marker` · `feat(sync): push, pull and status with a handler registry` · `feat(sync): sync farms, units, batches and daily records` · `test(sync): cover AC-03, AC-04 and the protocol scenarios` · `docs: offline sync (B18)` · `test(access): allow 120 s for the setup`
- **Refs:** FR-SYN-01–05; NFR-PRF-03; NFR-SEC-10; AC-03, AC-04
- **Done 29 Dec 2026** (PROJECT_LOG Entry 42; `../SyncProtocol.md` §14). Farms, units, batches, daily entries, causes of death and power outages sync. Every later entity registers with `SyncRegistryService` in its own step. Not in B18: the rate limits, the cleanup of the op log (B22), consents and their markers (B32; the pull reads them already), a list of conflicts, the Zod schemas of SH07.
- **Follow-up 30 Dec 2026** (PROJECT_LOG Entry 43), branch `feature/offline-corrections`: a correction made offline is judged by the day it was made. Commits: `feat(daily-records): judge offline corrections by their own day` · `docs: offline corrections`
- ⛳ **Milestone M2 — "Record offline and sync"** (mobile can integrate).

### B19 — Growth sampling
- **Branch:** `feature/b19-sampling`
- **Commits:** `feat(shared): deviation from target and sample sync entity` · `db(sampling): sample and growth figures of a batch` · `feat(batches): growth figures from weight samples` · `feat(sampling): samples, growth curve and sync` · `docs: growth sampling (B19)`
- **Refs:** FR-SMP-01, 02, 03, 05; FR-BAT-08; M-72, M-73
- **Done 30 Dec 2026** (PROJECT_LOG Entry 45). The newest sample gives a batch its weight, biomass, FCR, daily gain and SGR. EPEF still needs sales (B28). Not in B19: feed plan and harvest plan (R1.0), the weighing reminder FR-SMP-07 (schedule and alert steps), samples per species (B48), the `sample.saved` event (alerts step).

## Phase 3 — Stock, Health, Alerts (Weeks 10–14)

**On the farm:** the farmer buys feed bags and vaccine from the local shop. The app now knows what is in the store room, what each batch used and what it cost. It reminds the farmer of every vaccination and raises the alarm when something goes wrong.

- **Stock follows the daily entry.** A purchase creates stock lots, including the transport cost. Each daily feed entry takes feed out of stock automatically, costed by FIFO or weighted average. Using more than is in stock needs an override with a reason (BR-03).
- **Days of feed left.** With 280 kg in store and the shed eating 100 kg a day, the app shows 2.8 days left and raises a low-stock warning, because the limit is 3 days (TV-04).
- **Vaccination schedule.** Placing a batch creates its vaccination and treatment tasks from the template. Reminders come 2 days before and on the due date; a task not done one day later is overdue. Recording a vaccination takes the vial out of stock.
- **Withdrawal period.** Medicine starts a period during which the birds must not be sold. Treated on 10 Dec with a 7-day withdrawal means no sale until 17 Dec (TV-05). The block applies only to products whose withdrawal data an expert has approved; for other products the app says "withdrawal period not verified" and asks the farmer to check with a vet (FR-HLT-18).
- **Disease records.** Symptoms and photos are logged. A suspected notifiable disease such as bird flu shows the upazila livestock office's contact details and a printable incident summary (FR-HLT-17).
- **Alerts.** Every entry is checked against rules. Deaths above 0.5% of the flock in a day, or more than twice the 3-day average, raise a critical alert. Feed 15% off target, FCR drifting up, weight more than 8% below the curve, or no entry by 8 pm raise warnings.
- **Getting the alert to a person.** Alerts arrive by push now and by SMS at launch. Critical alerts ignore quiet hours and escalate to the owner or manager if nobody acknowledges within 2 hours. The same alert is not repeated within 24 hours.
- **Nothing is lost on restart.** Background work goes through a queue backed by a database outbox, so a server restart does not drop a reminder or an alert.

At milestone M3 alerts work end to end.

### B20 — Inventory items and purchases
- **Branch:** `feature/b20-inventory-purchases`
- **Commits:** `feat(shared): stock units and inventory sync entities` · `db(inventory): items, suppliers, purchases, lots, movements, balances` · `feat(suppliers): suppliers and the source of a batch` · `feat(inventory): purchases with landed cost, stock and feed days` · `docs: inventory and purchases (B20)`
- **Refs:** FR-INV-01, 02, 04, 13 (part); FR-BAT-01; AC-10 (the days, not the alert); M-46 to M-48, M-50, M-51, W-24 to W-27
- **Done 30 Dec 2026** (PROJECT_LOG Entry 46). Not in B20: consumption and adjustments (B21), the valuation report, dealer credit (B33–B34), payments after the purchase and the supplier ledger (B29), opening stock (B45), transfers and feed mixes (R1.0), low-stock and expiry alerts (alerts steps).

### B21 — Consumption and costing
- **Branch:** `feature/b21-costing`
- **Commits:** `feat(inventory): costing core and tables for adjustments` · `feat(inventory): stock accounts, feed use and adjustments` · `feat(daily-records): consume feed stock on daily entry` · `test(inventory): costing, consumption and adjustments` · `docs: consumption and costing (B21)`
- **Refs:** FR-INV-03 (feed), 04, 06, 08; FR-DLY-03; FR-BAT-08 (feed cost); BR-03; INV-04, INV-05; AC-10 (the days, not the alert); M-40, M-46, M-47, M-49, W-27
- **Done 30 Dec 2026** (PROJECT_LOG Entry 47). When the `/tenant` endpoints are built, only the owner may change `costingMethod`, and it applies to later use only. Not in B21: medicine and vaccines out of the stock (B23–B24), changing the costing method through the API (`/tenant` endpoints), choosing a lot, the valuation report, transfers and feed mixes (R1.0), the low-stock alert (alerts steps).

### B22 — Queues and outbox
- **Branch:** `feature/b22-queues-outbox`
- **Commits:** `feat(infra): job outbox, worker and scheduler` · `feat(batches): refresh stored figures in the background` · `feat(infra): nightly cleanup of old rows and uploads` · `test(infra): queues, outages, cron slots and cleanup` · `docs: queues and outbox (B22)`
- **Refs:** NFR-AVL-05; `BackgroundJobsAndIntegrations.md` §1–2
- **Done 30 Dec 2026** (PROJECT_LOG Entry 49). Not in B22: the other queues and cron jobs (each comes with its step), Bull Board and `GET /admin/system/usage` (admin steps), domain events after commit (first needed when one module must react to another), the hourly `cron-tick.yml` (hosting).

### B23 — Vaccination schedules
- **Branch:** `feature/b23-schedules`
- **Commits:** `feat(shared): health routes and sync entities (0.14.0)` · `db(health): schedule_task and health_event` · `feat(health): schedules, tasks and health records` · `test(health): schedules, tasks and health records` · `docs: schedules and health records (B23)`
- **Refs:** FR-HLT-01, FR-HLT-02, FR-HLT-04, FR-HLT-05, FR-INV-03, BR-03, BR-05
- **Done 30 Dec 2026** (PROJECT_LOG Entry 50). Not in B23: withdrawal (B24), diseases, symptoms and photos (B25), reminders (B26), prescriptions (B53), the cold-chain checklist (FR-HLT-06, priority C).

### B24 — Withdrawal logic
- **Branch:** `feature/b24-withdrawal`
- **Commits:** `feat(health): withdrawal periods and withdrawal-status (FR-HLT-18)` · `test(health): withdrawal periods` · `docs: withdrawal periods (B24)`
- **Refs:** FR-HLT-07, FR-HLT-18, BR-04, BR-12, TV-05
- **Done 30 Dec 2026** (PROJECT_LOG Entry 51). Not in B24: the check in the sale and the owner's override (B28), the alert (B26), approving a product's days (admin steps), milk and meat periods (FR-HLT-22).

### B25 — Disease and symptom logs
- **Branch:** `feature/b25-disease-logs`
- **Commits:** `feat(shared): symptom severity and office kind (0.15.0)` · `feat(health): disease records with symptoms, photos and office info` · `test(health): disease and symptom logs` · `docs: disease and symptom logs (B25)`
- **Refs:** FR-HLT-09, FR-HLT-17
- **Done 30 Dec 2026** (PROJECT_LOG Entry 52). Not in B25: the critical alert (B26), the printable incident summary (B31), diagnosis, hints, disease history and post-mortems (B53), lab tests (FR-HLT-16), telling farms nearby (B62). Phone numbers of the offices have to be entered (admin steps).

### B26 — Alert engine core
- **Branch:** `feature/b26-alert-engine`
- **Commits:** `feat(shared): mortality spike and alert capabilities (0.16.0)` · `db(alerts): alert, overrides, checklist state` · `feat(alerts): evaluators, thresholds, scheduled checks and inbox` · `test(alerts): engine, thresholds, inbox and sync` · `docs: alert engine (B26)`
- **Refs:** FR-ALT-01, FR-ALT-02, FR-ALT-04, FR-ALT-12, FR-ALT-13, FR-SMP-07
- **Done 31 Dec 2026** (PROJECT_LOG Entry 53). Not in B26: push, SMS and escalation (B27), `WITHDRAWAL_CONFLICT` (B28, it needs a sale), and the types whose data does not exist yet (eggs, water, prices, heat, power, payments, renewals). Experts have to enter the checklists and advice.

### B27 — Notifications
- **Branch:** `feature/b27-notifications`
- **Commits:** `fix(batches): a member without farms sees no batch or alert` · `feat(shared): sms size and notification enums (0.17.0)` · `db(notifications): notification, preferences, sms usage` · `feat(notifications): push, sms, in-app, preferences and escalation` · `test(notifications): delivery, reminders and escalation` · `docs: notifications (B27)`
- **Refs:** FR-NOT-01, FR-NOT-02, FR-NOT-03, FR-ALT-03, FR-ALT-05, FR-HLT-03, AC-07, AC-08
- **Done 31 Dec 2026** (PROJECT_LOG Entry 54). Not in B27: digests and people without the app (B43), the editor of the texts (B44), quotas from plans (B37), delivery reports and a real SMS provider (launch). Push through Firebase needs a project and key, and was not tried with one.
- ⛳ **Milestone M3 — "Alerts work end-to-end"**.

## Phase 4 — Money (Weeks 14–17)

**On the farm:** at the end of the cycle a paikar (wholesale trader) or aratdar (commission agent) buys the birds. The app records the sale, what is still owed, every expense, and the batch's real profit.

- **Checks before a sale.** The server checks the population and any active withdrawal period. Only the owner can override a withdrawal block, with a written reason that is stored and audited (AC-06, AC-24).
- **Two weights and deductions.** A sale keeps the farm's scale weight and the buyer's weight, plus deductions such as shrinkage, commission, toll and transport.
- **Payments and dues.** Payment can be cash, bKash, Nagad or bank, in full or in parts. The buyer ledger shows how long each due has been outstanding.
- **Sharing overheads fairly.** Electricity and salaries are split across batches by bird-days, a lease by active days, and shared rent by area.
- **Profit two ways.** DIRECT counts only chicks, feed and medicine; FULL adds the shared overheads. Example (TV-01): revenue ৳259,200, total cost ৳223,400, profit ৳35,800. The cost of ৳116.35 per kg is also the break-even selling price.
- **Cash book.** A daily view of money in and money out.
- **Printed memos.** The Bangla sales memo is printable. During the prototype the server produces a print-ready page and the phone or browser saves it as PDF; server-side PDF comes at launch.

### B28 — Sales and buyers
- **Branch:** `feature/b28-sales`
- **Commits:** `feat(shared): sale formulas, payment enums and capabilities (0.18.0)` · `db(sales): buyer, sale, deductions, payments, allocations` · `feat(sales): sales, withdrawal check, payments and buyer ledger` · `feat(alerts): alert for a sale within a withdrawal period` · `test(sales): AC-01, AC-06, AC-24, payments, ledger and sync` · `docs: sales and buyers (B28)`
- **Refs:** FR-SAL-01, FR-SAL-02, FR-SAL-03, FR-SAL-04, FR-SAL-06, FR-SAL-07, FR-SAL-12, BR-04, AC-01, AC-06, AC-24
- **Done 31 Dec 2026** (PROJECT_LOG Entry 55). Not in B28: memo and receipt (B31), dealer buy-back and offset (B33–B34), polyculture harvest (B48). No step contains yet: SMS reminders to buyers (FR-SAL-06) and market price notes (FR-SAL-09).

### B29 — Expenses and suppliers
- **Branch:** `feature/b29-expenses`
- **Commits:** `feat(shared): expense rules and capabilities (0.19.0)` · `db(finance): expenses, shares, rules, supplier payments` · `feat(finance): expenses, allocation job and supplier ledger` · `test(finance): expenses, suppliers, cancelled purchases` · `docs: expenses and suppliers (B29)`
- **Also (owner, 30 Dec 2026):** cancel a purchase. Purchases stay append-only; cancelling reverses the bill, its stock and what is due, so that a wrong price, supplier or amount can be entered again.
- **Refs:** FR-FIN-01, FR-FIN-02, FR-FIN-04, FR-FIN-08, FR-DLY-13
- **Done 1 Jan 2027** (PROJECT_LOG Entry 56). Not in B29: profit and cash book (B30), polyculture shares (B48), dealer credit (B33–B34).

### B30 — Profit and cash book
- **Branch:** `feature/b30-profit`
- **Commits:** `feat(shared): projected profit and cost per animal (0.20.0)` · `feat(batches): keep the costs at closing` · `feat(finance): batch profit FULL and DIRECT modes (AC-02), cash book` · `docs: profit and cash book (B30)`
- **Also (owner, 30 Dec 2026):** the profit of a closed batch shows when its feed cost changed after closing, because a bill was entered later.
- **Refs:** FR-FIN-03, FR-FIN-06, AC-02
- **Done 1 Jan 2027** (PROJECT_LOG Entry 57). Not in B30: the sales memo (moved to B31, which builds the document renderer), projected profit from market prices, opening cash (B45).

### B31 — PDF rendering infrastructure
- **Branch:** `feature/b31-pdf`
- **Commits:** `feat(shared): export the maund (0.21.0)` · `feat(reports): printable A4 documents, PDF behind PDF_RENDERER` · `feat(sales): memo, receipt, profit, cash book and incident to print` · `docs: printed documents (B31)`
- **Refs:** FR-SAL-05, FR-SAL-06, FR-FIN-03, FR-FIN-06, FR-HLT-17
- **Done 1 Jan 2027** (PROJECT_LOG Entry 58). Not in B31: reports and their files (B40), the QR code on the memo (R1.0), printable daily sheets (R1.0).

## Phase 5 — Dealer, Prices, Weather (Weeks 17–20)

**On the farm:** many Bangladeshi farmers take chicks, feed and medicine from a local dealer on credit (*baki*) and repay after selling, often by selling the birds back to the same dealer. This phase gives the dealer a workspace and gives the farmer a clear view of what is owed.

- **Consent first.** A dealer asks for access; the farmer chooses what to share (batch status, deaths, alerts and so on), can narrow it, and can revoke it. After a revocation the data leaves the dealer's phone at the next sync (AC-17, BR-10).
- **A ledger both sides trust.** Credit supplies, payments, buy-backs and discounts appear on the farmer's side immediately. Entries can never be edited or deleted; a mistake is fixed with a reversal entry, and the farmer can dispute any entry (BR-11).
- **The real cost of credit.** Example (TV-03): 50 bags at ৳3,000 on credit (cash price ৳2,850) make ৳150,000 owed. A buy-back worth ৳140,000 and a ৳5,000 payment leave ৳5,000 still owed. Buying on credit cost the farmer ৳7,500 more, 5.26% above cash (FR-DLR-09).
- **Dealer portfolio.** The dealer sees which farms are at risk, credit at risk, upcoming harvests and the feed demand to stock for.
- **Market prices.** Farmers and dealers report the prices they got. A price is shown only when at least 3 independent reports or 1 verified source agree, and outliers are dropped (BR-14). A move of more than 10% against the 7-day average raises an alert.
- **Heat stress.** The server reads the 24–72 hour forecast for the farm's location and works out a heat index (THI) from temperature and humidity. At 34 °C and 75% humidity the THI is 88.3 (TV-07). The band (normal, alert, danger, emergency) sets the alert level and comes with a checklist of actions. A power cut over 2 hours in the hot season is critical.

At milestone M4 the dealer pilot is ready.

### B32 — Consents
- **Branch:** `feature/b32-consents`
- **Commits:** `feat(shared): scopes an owner can share (0.22.0)` · `db(consents): consents, requests and views for partners` · `feat(consents): ask, accept, change, revoke and ConsentGuard` · `docs: consents (B32)`
- **Refs:** FR-DLR-02, FR-TEN-08, FR-TEN-09, BR-10, NFR-SEC-10, AC-17
- **Done 2 Jan 2027** (PROJECT_LOG Entry 59). Not in B32: the route, SMS and notice with which a partner asks (B33); the partner's own screens (B33–B34); consented farms in the sync pull; support access (B42); paper consent (B52); a history of changes (B41).

### B33 — Dealer workspace
- **Branch:** `feature/b33-dealer`
- **Commits:** `feat(shared): dealer roles, enums and sync entities (0.23.0)` · `db(dealer): shop, links and append-only accounts` · `feat(dealer): shop, staff, farmers, accounts and disputes` · `feat(sales): buy-back by a dealer, batches on dealer credit` · `docs: dealer workspace (B33)`
- **Refs:** FR-DLR-01, FR-DLR-02, FR-DLR-03, FR-DLR-04, FR-DLR-06, FR-SAL-13, FR-BAT-14, BR-11, AC-16, AC-17
- **Done 3 Jan 2027** (PROJECT_LOG Entry 60). The farm reads its accounts already (AC-16 needs both sides). Left for B34: portfolio, the farmer's own payments, cost of credit, purchases on credit, batch profit for dealers. No step contains yet: a notice to the farmer about a new line (D-06), a credit limit and the alert `DEALER_CREDIT_DUE`.

### B34 — Dealer portfolio and farmer side
- **Branch:** `feature/b34-dealer-portfolio`
- **Commits:** `feat(dealer): portfolio KPIs, credit at risk, harvest forecast, feed demand` · `feat(dealer-accounts): farmer-side ledger and credit cost (FR-DLR-09)` · `feat(inventory): purchases on dealer credit create ledger entries (FR-INV-13)`

### B35 — Market prices
- **Branch:** `feature/b35-prices`
- **Commits:** `db(prices): price_report, market_price, price_source` · `feat(prices): report endpoint with outlier detection` · `feat(prices): aggregation job with ≥3 reports rule (BR-14)` · `feat(alerts): price move evaluator` · `test(prices): AC-20`

### B36 — Weather and heat stress
- **Branch:** `feature/b36-weather-heat`
- **Commits:** `feat(weather-risk): WeatherPort with Open-Meteo adapter and grid caching` · `feat(weather-risk): forecast THI and band resolution` · `feat(alerts): heat stress and power outage evaluators with checklists` · `test(weather-risk): AC-19`
- ⛳ **Milestone M4 — "Dealer pilot ready"**.

## Phase 6 — Billing, Reports, Admin, Ops (Weeks 20–24)

**On the farm:** KhamarPro becomes a running service: farmers pay for it, the platform team manages it, and it is ready for pilot farms.

- **Plans.** Platform admins set the plan names, prices, trials, grace periods and limits; nothing is hard-coded (FR-PAD-01). The free tier covers routine records and basic alerts but not profit reports or ledgers. A feature outside the farmer's plan is refused with a clear "payment required" message.
- **Paying.** bKash and card payments (SSLCommerz) are tested against sandboxes; Nagad is switched on at launch. A plan activates only after the server confirms the payment with the gateway (FR-PAD-03). Renewal reminders go out 7, 3 and 1 days before expiry, with a payment link by SMS, and a dealer or field agent can collect the fee in person (FR-BIL-03).
- **Expiry never deletes data.** After the grace period the account becomes read-only: the farmer can still view and export everything (FR-PAD-04).
- **Sponsored licences.** A dealer or NGO buys licences in bulk and assigns them to its farmers; partner commission is tracked (FR-BIL-05).
- **Dashboard and reports.** Active batches, live population, today's deaths, days of feed, alerts, due tasks and cash position on one screen. Reports export to Excel or CSV.
- **Audit and data rights.** Every create, edit, delete, approval and export is recorded with who, when, from which device, and the before and after values. A farmer can export all their data or ask for it to be deleted.
- **Support.** Help per screen and support tickets. Usage analytics never carry money values. Support staff see a farmer's screens only with the farmer's time-limited consent.
- **Farmers without a smartphone.** A daily digest and weekly summary by SMS; SMS-only owners go live at launch.
- **Admin console.** Admins log in with two-factor codes and manage customers, plans, partner codes and templates. Medicine withdrawal data is approved by a named expert reviewer, and market prices, heat thresholds and SMS templates are moderated here.
- **Opening balances.** A farm that already has stock, buyer dues, supplier dues, a dealer balance and cash starts from those figures, not from zero.
- **Hardening and checkpoint.** Missing indexes, load tests run locally, a security scan, cleanup jobs that keep the free plans within their limits, and recovery runbooks. Checkpoint 1 is reached when all of this passes its acceptance tests on the local stack.

### B37 — Plans and entitlements
- **Branch:** `feature/b37-entitlements`
- **Commits:** `db(billing): plan, subscription, batch_charge, partner codes, seats` · `feat(billing): entitlement service and EntitlementGuard (402/423)` · `test(billing): AC-23`

### B38 — Payments
- **Branch:** `feature/b38-payments`
- **Commits:** `feat(billing): PaymentPort with fake adapter (simulate success/failure page)` · `feat(billing): bKash and SSLCommerz adapters tested against sandboxes` · `feat(billing): Nagad adapter (enabled at launch)` · `feat(billing): webhooks with verification and idempotency` · `feat(billing): VAT invoices PDF` · `feat(billing): renewal reminders, grace, read-only`

### B39 — Dealer sponsored seats and collections
- **Branch:** `feature/b39-sponsored-seats`
- **Commits:** `feat(dealer): purchase and assign sponsored seats` · `feat(dealer): record payment collected from farmers` · `feat(billing): partner commission tracking`

### B40 — Dashboard and reports
- **Branch:** `feature/b40-reports`
- **Commits:** `feat(reports): dashboard and consolidated dashboard` · `feat(reports): report registry and runners for MVP codes` · `feat(reports): async jobs and streamed XLSX/CSV + HTML document exports`

### B41 — Audit and data rights
- **Branch:** `feature/b41-audit`
- **Commits:** `db(audit): audit_log with append-only trigger` · `feat(audit): audit interceptor and viewer endpoint` · `feat(tenancy): tenant data export and deletion request`

### B42 — Support and analytics
- **Branch:** `feature/b42-support-analytics`
- **Commits:** `feat(support): tickets and help content per screen` · `feat(analytics): event ingest without money values` · `feat(analytics): churn flags and weekly lists` · `feat(consents): time-limited support access`

### B43 — SMS-only owners
- **Branch:** `feature/b43-sms-only`
- **Commits:** `feat(notifications): daily digest and weekly summary (push/in-app in prototype)` · `feat(notifications): SMS-only owner mode and DAM price reply (behind flags; live at launch)`

### B44 — Super-admin console API
- **Branch:** `feature/b44-admin`
- **Commits:** `feat(admin): admin login with TOTP MFA (IP allowlist at launch)` · `feat(admin): system usage endpoint` (prototype testers CRUD deferred with hosting) · `feat(admin): tenants, plans, partner codes` · `feat(admin): template editor with versions and approval queue` · `feat(admin): drug/withdrawal approval by expert reviewer` · `feat(admin): price moderation, heat thresholds, SMS templates, analytics funnels`

### B45 — Opening balances
- **Branch:** `feature/b45-opening-balances`
- **Commits:** `feat(imports): opening balances for stock, suppliers, buyers, dealers, cash`

### B46 — Hardening
- **Branch:** `chore/b46-hardening`
- **Commits:** `perf: add missing indexes from query review` · `test(perf): k6 scenarios for sync, dashboard, reports (run locally — never load-test the free tier)` · `chore(security): ZAP baseline fixes` · `chore: free-limit cleanup jobs and usage alerts` · `docs: runbooks for restore, incidents, free-limit-reached`

### B47 — Integration checkpoint 1
- **Branch:** `integration/r1-checkpoint-1` → merge to `develop` after the checkpoint suite; do not tag a public release.
- **Done when:** The first implementation slice and its applicable acceptance tests are green (SMS-dependent checks run against the `fake` adapter); the local milestone checklist in `EnvironmentAndDeployment.md` §8.1 is complete.

## Workstream 7 — Extended operations (after pilot feedback)

**On the farm:** this workstream covers the farms the first phases do not fit: mixed fish ponds, egg farms, farms run with an NGO or a company, and farmers with a basic phone.

| Step | What it means in real life |
|---|---|
| B48 | One pond holds rui, katla, mrigel and tilapia together. Each species has its own count, weighings and harvest, and the pond shows totals. In rolling culture the farmer nets out the big fish and restocks fingerlings without ever closing the pond; profit is reported per period, such as a calendar year (BR-13). |
| B49 | The farmer records pH, dissolved oxygen, ammonia and other readings. Low oxygen is critical because fish can die overnight. Suggested fixes always carry an advisory note and point serious cases to a professional (BR-07). |
| B50 | A farmer who mixes their own feed uses up ingredient stock and gains mixed-feed stock at the combined cost. A rented pond's lease is spread over its batches, with a reminder 30 days before renewal. Joint owners' shares must total exactly 100%, and each partner gets a profit-share statement. |
| B51 | Layer hens are a long-lived flock. Eggs are counted daily by grade, with broken and double-yolk eggs recorded separately. 1,840 eggs from 2,000 hens is 92% hen-day production (TV-08); a drop of more than 5 points against the 3-day average raises a warning. Egg stock is kept in dozens, hali (4) or trays (30). |
| B52 | An NGO, cooperative or government extension programme enrols farmers, using paper consent for those without a smartphone. One field agent carries up to 300 farms offline, with a visit list ordered by alerts and days since the last record (FR-AGT-03). The agent's entries stay unconfirmed until the owner confirms or 7 days pass (BR-15). The programme exports results for its donors. |
| B53 | The farmer asks a vet or fisheries consultant for help and shares the batch, recent deaths, feed and photos. They chat; the vet writes a diagnosis and prescription that the farmer confirms. |
| B54 | A company (integrator) supplies chicks, feed and medicine and pays the farmer a growing charge per kg or per bird, with bonuses and penalties tied to FCR and mortality. The app works out the settlement and keeps a record of deliveries and disputes. A change to the settlement formula applies only to future batches unless both sides agree (BR-08). |
| B55 | Losses from flood, cyclone, heatwave, disease or theft are recorded with a report for insurance or relief. District weather warnings come with pond checklists such as net fencing, dyke repair and early harvest (FR-RSK-02). |
| B56 | Budgets, loans, workers and wages. A loan-ready statement shows lenders the farm's figures and how complete its records are, such as the percentage of days with an entry (FR-FIN-14). |
| B57 | A farmer with a basic phone replies "3 2.5" by SMS, and it becomes a draft daily record of 3 deaths and 2.5 bags of feed for the owner or manager to confirm (FR-NOT-07). Reports and invoices can also go by WhatsApp. |
| B58 | Past batches, suppliers, buyers and stock are imported from Excel. A batch can be moved or split with its cost and history kept, for example grading fish into another pond (FR-BAT-06); stock can move between farms or warehouses, and batches can be compared side by side. |
| B59 | Checkpoint 2: everything above passes its tests and is merged; there is no public release yet. |

| Step | Branch | Scope (commit themes) | SRS |
|---|---|---|---|
| B48 | `feature/b48-fish-polyculture` | stocking lines, per-species sampling, pond biomass/FCR, rolling culture & accounting periods, partial harvest & restock | FR-BAT-12/13, FR-SMP-08, AC-18 |
| B49 | `feature/b49-water-quality` | readings, ranges, out-of-range alerts with suggestions, pond treatments, trends, low-O2 risk | FR-WTR-01–07, AC-09 |
| B50 | `feature/b50-feed-mix-leases-owners` | feed mixes; leases with allocation; ownership & profit share | FR-INV-12, FR-FRM-08/09, FR-FIN-12 |
| B51 | `feature/b51-layers-eggs` | layer phases, egg records, HDP KPIs, egg stock, layer events | FR-BAT-09, FR-EGG-01–06 |
| B52 | `feature/b52-programmes-agents` | programme tenant, enrolment with paper consent, visit list, visits, dashboard, donor export, bulk seats | FR-AGT-01–07 |
| B53 | `feature/b53-consultations` | consultation, chat, diagnosis, prescription confirm, disease hints/history | FR-HLT-10–14 |
| B54 | `feature/b54-contracts` | contracts, receipts, deliveries, settlement, disputes, PDF | FR-CNT-01–03,05,06, AC-15 |
| B55 | `feature/b55-loss-events` | loss events, loss report PDF, extreme weather warnings | FR-RSK-02–04 |
| B56 | `feature/b56-finance-plus` | budgets, loans, workers & wages, loan-ready statement | FR-FIN-05,07,09,11,14 |
| B57 | `feature/b57-inbound-sms-whatsapp` | inbound SMS drafts, agent-entry objection, WhatsApp provider | FR-NOT-05/07 |
| B58 | `feature/b58-imports-transfers` | XLSX imports, batch transfer/split, stock transfer, comparisons | FR-IMP-01/02, FR-BAT-06/11, FR-INV-07 |
| B59 | `integration/r1-checkpoint-2` | Integration checkpoint 2; merge to `develop`, no public release tag | |

## Workstream 8 — Final scope completion

**On the farm:** this workstream reaches people outside the farm: the contracting company, the buyer and the wider farming community.

| Step | What it means in real life |
|---|---|
| B60 | The contracting company has its own portal showing its contracted farms' daily records, alerts and settlement status, but only for farms that have given consent (FR-CNT-04). |
| B61 | Every sale lot gets a trace code, printed as a number and a QR code. A buyer scans it without logging in and sees only what the farmer chose to share: district, species, placement and sale dates, vaccinations, and a withdrawal-compliance statement. Prices, costs and personal details are never shown (FR-SAL-11, FR-TRC-02). An "antibiotic-free" claim is offered only when the records support it (FR-TRC-03). |
| B62 | Farmers who opt in can compare themselves with anonymised similar farms in their region (BR-09). A reported outbreak can warn nearby farms in the same upazila without naming the source (FR-HLT-15). Sensor and meter readings can arrive through an API, but the app never controls equipment (FR-WTR-08). Insurance policies are recorded and claims are prepared from loss records (FR-FIN-13). |
| `release/1.0.0` | The public Release 1.0, cut only when every retained requirement and acceptance gate passes. |

| Step | Branch | Scope | SRS |
|---|---|---|---|
| B60 | `feature/b60-contract-portal` | contract-company tenant & portal API | FR-CNT-04 |
| B61 | `feature/b61-traceability` | trace codes, public trace API, antibiotic-free claim, compliance register | FR-TRC-01–05 |
| B62 | `feature/b62-benchmarks-iot` | benchmarking (opt-in, anonymised), outbreak alerts, sensor ingest API, insurance | FR-RPT-10, FR-HLT-15, FR-WTR-08, FR-FIN-13 |
| — | `release/1.0.0` | Unified SRS v1.0 release after all retained requirements and acceptance gates pass ⛳ | |

---

## Cross-Repo Coordination

| When backend merges… | Then… |
|---|---|
| Any endpoint change | Run `npm run openapi:export`; open a PR in `khamarpro-web` and `khamarpro-mobile` titled `chore(api): sync OpenAPI <date>` that regenerates clients |
| A change to `docs/APIEndpoint.md`, `SyncProtocol.md`, `DomainModelAndBusinessRules.md`, `SharedPackage.md`, `FreeTierDeployment.md` | Copy the file into the web and mobile repos' `docs/` in a `docs/sync-shared-docs` PR the same week |
| A change in `packages/shared` that web or mobile needs (formulas, enums, error codes, schemas, tokens) | Do a shared release locally (`../SharedPackage.md` §4, tag `shared-vX.Y.Z`); open `build(shared): bump to shared-vX.Y.Z` PRs in `khamarpro-web` and `khamarpro-mobile` the same week |
| Milestones M1–M4 | Tag `vX.Y.Z-mN` on develop (e.g. `v0.2.0-m2`) so web/mobile know which backend build to target |

Suggested ordering across repos: backend leads by one step. Web step FE-xx or mobile step MB-xx that consumes an endpoint starts after the backend step that provides it is merged to `develop` and pushed; pull it and run it locally.

## SRS v1.0 Consolidated Delivery Sequence

Legacy Phase 7/8 release labels do not defer scope. Plan and track work in these dependency gates:

1. Reconcile repository/schema/API/client state; approve additive migration and rollback/forward-repair plan.
2. Add farm activities, common livestock identity/breed/group/movement and cattle compatibility migration.
3. Extend housing/pasture, feed, health, inventory, procurement, accounting primitives, audit and sync.
4. Add shared reproduction, pregnancy, birth/multiple offspring, parentage, newborn care and weaning.
5. Complete/regression-test cattle dairy/reproduction and beef/fattening on the common engine.
6. Add goat breeding/meat/optional dairy.
7. Add sheep breeding/meat/grazing/optional wool/dairy.
8. Complete sales, accounting/statements, workforce/payroll, assets, subscriptions and restricted platform administration.
9. Integrate Web/Android, localization, offline sync, notifications and accessibility.
10. Rehearse migrations; run integration/regression/security/performance/backup tests, pilot and launch gates.

**On the farm:** these gates bring cattle, goats, sheep and full farm accounting onto the same platform. Unlike a broiler batch, these animals are tracked one by one over years.

| Gate | What it means in real life |
|---|---|
| 1 | No new farm feature. The team compares what is built with SRS v1.0 and plans database changes that only add, never remove, with a tested way back if a change fails. Farmers' existing records must come through untouched. |
| 2 | Every cow, goat and sheep gets a permanent ID that never changes, plus an ear tag, optional QR or RFID, photo, breed, sex and birth date (FR-LIV-01, FR-LIV-02). Herds and flocks are groups with dated membership, and moves between farms or sheds are kept as history. A herd's size is counted from its members, never typed in. |
| 3 | The everyday tools reach the animals: pasture and housing, feed (green grass, hay, straw, silage, concentrate, minerals), health, stock, purchasing (request, approval, purchase order, goods received, invoice), basic accounts, audit and offline sync. |
| 4 | Breeding follows real events: heat observed, then natural mating or AI with the bull or semen straw and the technician, then a scheduled pregnancy check and an expected birth date from the gestation profile. The profiles give cattle about 280–283 days, goats about 150 and sheep about 147; the cattle figure is an open SRS conflict (FR-REP-08 vs FR-RPO-03). One birth event records the mother, every calf, kid or lamb (twins and triplets included, stillbirths too), gives each live newborn a permanent ID, and updates the herd count once. Colostrum, nursing and weaning follow. |
| 5 | Dairy: morning and evening milking per cow on a fast multi-cow screen that works offline without double entries, with daily, monthly and per-lactation yield; a lactation opens at calving (FR-DAI-01, FR-DAI-02, FR-DAI-03). Beef: a fattening cycle starts with a weight and value, then tracks daily weight gain and feed cost per kg gained against a target date and weight (FR-BEF-01). |
| 6 | Goats such as Black Bengal and Jamunapari, raised for breeding and meat, with dairy if the farm turns it on. Kidding often brings twins or triplets, and every kid gets its own record (FR-GOT-01). |
| 7 | Sheep for breeding, meat and grazing, with wool and dairy as separate options. Wool goes from shearing to wool lots to sale, and the quantities must reconcile (TV-17). Every live lamb at lambing gets its own record (FR-SHP-05). |
| 8 | Full farm accounts: sales invoices, a chart of accounts, and every operation (purchase, sale, payroll, asset) posting one balanced journal entry exactly once. Employees, attendance and payroll; machinery such as generators and pumps with maintenance due dates. Subscriptions are finished, and platform admins cannot see a farm's private data without an explicit, expiring grant the farm can see (FR-PAD-06). |
| 9 | All of the above on the web portal and the Android app, in Bangla and English, offline, with notifications and accessibility. |
| 10 | Rehearse every database change; run the full integration, regression, security, performance and backup tests; run a pilot with real farms; then pass the launch gates. |

Each feature PR updates schema/migration, OpenAPI/API docs, domain rules/vectors, sync contract, authorization/RLS, Web/Android inventories, tests and project log where affected.
