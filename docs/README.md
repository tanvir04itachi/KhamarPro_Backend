# KhamarPro — Required Development Documents

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

This folder holds every Markdown document the team needs to build **KhamarPro**, the offline-first integrated farm, livestock, ERP, and SaaS platform for Bangladesh.

**Status: Final** — document set 1.0 is aligned to SRS v1.0 and is the baseline for development (15 Dec 2026); current set version 1.32. Changes are recorded in `../PROJECT_LOG.md`.

> **Current delivery mode (since 26 Dec 2026): local build, no hosting.** The whole project (backend, web portal, Android app) is built, run and tested on the developer's machine. Nothing is deployed: no Render, Supabase, Vercel, UptimeRobot, Firebase App Distribution or Google Play. GitHub only stores the code: each repository holds the full source (code, tests, docs, scripts and tooling files; never secrets or machine-local tool files) and runs no GitHub Actions. Hosting (`FreeTierDeployment.md`) is deferred until the owner decides to deploy; where a document still describes hosting, that part is marked deferred.

The documents are derived from, and must stay consistent with, the two source documents in the parent folder:

| Source of truth | File | Wins when there is a conflict about… |
|---|---|---|
| 1 | `../Poultry_Fish_Farm_SRS.md` (SRS v1.0) | Requirements, business rules, formulas, release scope |
| 2 | `../khamarpro_complete_wireframe_specifications.md` (v1.2: 287 product frames + 2 prototype-only frames) | Screen layout, states, Bangla copy |
| 3 | The documents in this folder | Technical decisions (stack, structure, API contract, conventions) |

If you change a technical decision here, update every document that repeats it (search the folder for the old value).

---

## 1. Folder Map

```
RequiredMDFiles/
├── README.md                          ← you are here
├── ProductRequirementsDocument.md     ← PRD: what we build, for whom, in which release (shared)
├── APIEndpoint.md                     ← REST API contract, the single contract for all 3 apps (shared)
├── DomainModelAndBusinessRules.md     ← Enums, entities, formulas, test vectors, alert rules (shared)
├── SyncProtocol.md                    ← Offline push/pull contract between mobile and backend (shared)
├── LocalizationGuide.md               ← Bangla-first, numerals, BDT lakh/crore, local units (shared)
├── FreeTierDeployment.md              ← DEFERRED hosting plan on free plans: Vercel + Render + Supabase (shared)
├── SharedPackage.md                   ← @khamarpro/shared package (in the backend repo): formulas, money, enums, formatters, schemas (shared)
│
├── Backend/                           ← NestJS (TypeScript) + PostgreSQL + Redis/BullMQ (native PostgreSQL 18 + Memurai now, no Docker; Supabase + Render Key Value when hosted)
│   ├── MasterAIContextPrompt.md
│   ├── KhamarProBackendArchitecture.md ← Backend architecture
│   ├── DetailedFolderArchitecture.md
│   ├── DatabaseSchema.md
│   ├── SecurityAndAccessControl.md
│   ├── BackgroundJobsAndIntegrations.md
│   ├── TestingStrategy.md
│   ├── CodingStandards.md
│   ├── EnvironmentAndDeployment.md
│   └── GitWorkflow.md                 ← step-by-step commit/push plan for the backend repo
│
├── Frontend/                          ← Next.js (TypeScript) web portal (owner, dealer, programme, admin, contract, trace)
│   ├── MasterAIContextPrompt.md
│   ├── FrontendArchitecture.md
│   ├── DetailedFolderArchitecture.md
│   ├── ScreenInventoryAndRoutes.md
│   ├── DesignSystem.md
│   ├── TestingStrategy.md
│   ├── CodingStandards.md
│   ├── EnvironmentAndDeployment.md
│   └── GitWorkflow.md                 ← step-by-step commit/push plan for the web repo
│
└── MobileApp/                         ← React Native (Expo, TypeScript) Android app (farmer, worker, dealer mobile, field agent)
    ├── MasterAIContextPrompt.md
    ├── MobileArchitecture.md
    ├── DetailedFolderArchitecture.md
    ├── OfflineFirstAndLocalDatabase.md
    ├── ScreenInventoryAndNavigation.md
    ├── DesignSystem.md
    ├── TestingStrategy.md
    ├── CodingStandards.md
    ├── BuildReleaseAndDistribution.md
    └── GitWorkflow.md                 ← step-by-step commit/push plan for the mobile repo
```

---

## 2. Repository Layout Assumed by These Documents

All three apps are **TypeScript**: NestJS backend, Next.js web, React Native (Expo) mobile. Three separate Git repositories:

| Repo | Contents | Docs to copy into its `docs/` folder | Plan |
|---|---|---|---|
| `khamarpro-backend` | NestJS API, workers, migrations **+ `packages/shared`** (the `@khamarpro/shared` package: calculations + test vectors, Money/Kg/LocalDate, enums, error codes, formatters, zod schemas, design tokens) | `Backend/*` + all 7 shared root files | `Backend/GitWorkflow.md` + `SharedPackage.md` §5 (SH01–SH08) |
| `khamarpro-web` | Next.js portal | `Frontend/*` + all 7 shared root files | `Frontend/GitWorkflow.md` |
| `khamarpro-mobile` | React Native (Expo) app | `MobileApp/*` + all 7 shared root files | `MobileApp/GitWorkflow.md` |

The backend uses the shared package directly (npm workspace). Web and mobile install it from `shared-vX.Y.Z` tags of the backend repo (`"@khamarpro/shared": "git+https://github.com/<you>/khamarpro-backend.git#shared-v1.0.0"`), so formulas exist once and the phone's offline KPIs match the server. If the backend repo is private, the developer's machine needs read access to it (`gh auth setup-git`) — see `SharedPackage.md` §3.

The shared docs are copied, not linked, so each repo is self-contained. Create all three under your **personal** GitHub account (keeps the later free hosting option open). GitHub is storage only: push every merged step, run every check locally first, and add no GitHub Actions workflows (`Backend/GitWorkflow.md` A0). The backend repo owns the canonical copy of `APIEndpoint.md`, `SyncProtocol.md`, `DomainModelAndBusinessRules.md`, `SharedPackage.md` and `FreeTierDeployment.md`; when they change, copy the new version into the other repos in the same week.

Build order: backend B01–B02, then SH01–SH05 in the backend repo (one to two days), then the rest of the backend, web and mobile plans; each plan's **Needs** column names the SH step it waits for.

---

## 3. Reading Order

| You are… | Read in this order |
|---|---|
| New to the project | `ProductRequirementsDocument.md` → `DomainModelAndBusinessRules.md` → `SharedPackage.md` → your app's `MasterAIContextPrompt.md` |
| Backend developer | PRD → `Backend/KhamarProBackendArchitecture.md` → `Backend/DatabaseSchema.md` → `APIEndpoint.md` → `SyncProtocol.md` → `Backend/SecurityAndAccessControl.md` |
| Web developer | PRD → `Frontend/FrontendArchitecture.md` → `Frontend/ScreenInventoryAndRoutes.md` → `APIEndpoint.md` → `Frontend/DesignSystem.md` → `LocalizationGuide.md` |
| Mobile developer | PRD → `MobileApp/MobileArchitecture.md` → `SharedPackage.md` → `MobileApp/OfflineFirstAndLocalDatabase.md` → `SyncProtocol.md` → `MobileApp/ScreenInventoryAndNavigation.md` → `LocalizationGuide.md` |
| Setting up your machine | `Backend/EnvironmentAndDeployment.md` §1, `Frontend/EnvironmentAndDeployment.md` §1, `MobileApp/BuildReleaseAndDistribution.md` §1 |
| Setting up hosting (deferred) | Only when the owner decides to deploy: `FreeTierDeployment.md` §5, then the deferred sections of each app's environment/release document |
| Starting a coding session | Use the app's `MasterAIContextPrompt.md` as the project context, then attach the files it lists for the task at hand |

---

## 4. Conventions Used in Every Document

- **Requirement IDs** come from the SRS: `FR-<MODULE>-<NN>`, `NFR-<CAT>-<NN>`, `BR-<NN>`, `AC-<NN>`, `UC-<NN>`.
- **Frame IDs** come from the wireframe spec: `M-` mobile, `W-` web, `D-` dealer, `P-` programme, `SA-` super admin, `C-` contract portal, `S-` SMS, `X-` component, `T-` trace page, `PT-` prototype-only admin screen (Part J; removed at launch).
- **Scope tag:** `R1.0` is the unified public-release scope. Legacy phased annotations are implementation sequencing only. Runtime visibility is controlled by permission, selected farm activity and configurable entitlement.
- **Money** is BDT, stored as `NUMERIC(15,2)`, sent over the API as a decimal **string** (`"223400.00"`).
- **Weight** is kilograms, stored as `NUMERIC(12,3)`, sent as a decimal string.
- **Time** is stored in UTC; displayed in `Asia/Dhaka`. Farm-local business dates (`recordDate`) are plain `YYYY-MM-DD`.
- **All biological thresholds** are configurable, expert-reviewed data. Never hard-code a vaccine schedule, a withdrawal period, or a water range.
- **No hosting for now.** Everything runs locally; GitHub stores the source and runs no workflows. The code keeps the free-tier switches (`FreeTierDeployment.md` §3) and the no-paid-services rule, so hosting can be added later without code changes. No SMS, no live payments, no Play Store until launch.

---

## 5. Keeping the Docs Healthy

1. A pull request that changes an endpoint must update `APIEndpoint.md` in the same PR (backend repo).
2. A pull request that adds a screen must update the app's screen inventory file.
3. A pull request that changes a formula must update `DomainModelAndBusinessRules.md` and its test vectors, and the code in the backend repo's `packages/shared`; then release a `shared-v` tag and bump mobile (and web) the same week.
4. Review the docs at every internal milestone and Release 1.0 candidate; update affected requirement traces and the consolidated document-set entry.

| Document set version | Date | Notes |
|---|---|---|
| 1.0 | 15 Dec 2026 | Consolidated complete document set aligned to SRS v1.0: poultry, fish, cattle, goats, sheep, common livestock, ERP, subscriptions and restricted platform administration on Web and Android only. |
| 1.1 | 18 Dec 2026 | Plain-language "On the farm" notes for every Part B phase, workstream and consolidated delivery stage in `Backend/GitWorkflow.md` 1.2, `Frontend/GitWorkflow.md` 1.1 and `MobileApp/GitWorkflow.md` 2.1. Explanatory only; no requirement, step or rule changed. |
| 1.2 | 21 Dec 2026 | The backend repo on GitHub holds deployment files only; lint, tests, security scans, backups and shared releases run on the developer's machine (`Backend/GitWorkflow.md` 1.3 §A0). Updated: `Backend/GitWorkflow.md` 1.3, `Backend/EnvironmentAndDeployment.md` 1.2, `Backend/TestingStrategy.md` 1.1, `Backend/DetailedFolderArchitecture.md` 1.2, `Backend/DatabaseSchema.md` 1.1, `Backend/KhamarProBackendArchitecture.md` 1.1, `Backend/SecurityAndAccessControl.md` 1.1, `FreeTierDeployment.md` 1.1, `SharedPackage.md` 1.2. Also fixes the Render build command (`npm ci --include=dev`). No product requirement changed. |
| 1.3 | 21 Dec 2026 | `Backend/DatabaseSchema.md` 1.2: §2 records the RLS rules of the tenancy tables and the server-only auth service context (`app.role = 'AUTH'`) built in B08. No product requirement changed. |
| 1.4 | 26 Dec 2026 | **Local build, no hosting.** Deployment is deferred: the project is completed and run on the developer's machine, and GitHub only stores the full source (no GitHub Actions, no hosting secrets). Replaces the 1.2 "deploy-only repo" rule. Every document that described hosting, deploy workflows or CI on GitHub now marks those parts deferred and gives the local equivalent. SRS 1.0.1 adds the matching implementation note. No product requirement changed. |
| 1.5 | 26 Dec 2026 | **No Docker, no prototype mode in the code.** The backend runs on a native PostgreSQL 18 and Memurai (Redis-compatible); `npm run db:setup` replaces docker-compose; integration tests use throwaway databases on the local PostgreSQL instead of Testcontainers. Prototype mode (`APP_ENV=prototype`, `OTP_MODE`, tester codes, Supabase storage settings) is removed from the code and kept only in the deferred hosting plan; `/health` no longer returns `otpMode`. Updated: `APIEndpoint.md` Doc 1.4, `FreeTierDeployment.md` 1.3, `ProductRequirementsDocument.md` 1.0.2; Backend `EnvironmentAndDeployment.md` 1.4, `GitWorkflow.md` 1.5, `TestingStrategy.md` 1.3, `DetailedFolderArchitecture.md` 1.4, `DatabaseSchema.md` 1.4, `KhamarProBackendArchitecture.md` 1.3, `BackgroundJobsAndIntegrations.md` 1.2, `SecurityAndAccessControl.md` 1.3, `MasterAIContextPrompt.md` 1.2; Frontend `EnvironmentAndDeployment.md` 1.3, `GitWorkflow.md` 1.3, `TestingStrategy.md` 1.2, `MasterAIContextPrompt.md` 1.2; MobileApp `GitWorkflow.md` 2.3, `TestingStrategy.md` 2.2, `MobileArchitecture.md` 2.2, `MasterAIContextPrompt.md` 1.2; SRS 1.0.2; wireframe spec 1.2.2; wireframe update Draft 3.2. Wording: the docs mirrored to GitHub name no local tool files and no coding assistants (`SharedPackage.md` 1.3.1, this README, Backend `GitWorkflow.md`, `DetailedFolderArchitecture.md`); the backend repo keeps `docs/backend/MasterAIContextPrompt.md` local. |
| 1.6 | 26 Dec 2026 | **B09 OTP login built.** `APIEndpoint.md` §3.1–§3.4, `Backend/DatabaseSchema.md` §2 session tables, `Backend/SecurityAndAccessControl.md` §2.3 and `Backend/GitWorkflow.md` B09 describe the code as built. No requirement changed. |
| 1.7 | 27 Dec 2026 | **B10 access control built.** `APIEndpoint.md` §1.1 and §2, `Backend/SecurityAndAccessControl.md` §3–§4, `Backend/KhamarProBackendArchitecture.md` §5, `Backend/DetailedFolderArchitecture.md` §3, `SharedPackage.md` and `Backend/GitWorkflow.md` B10 describe the code as built. Also: `PROTOTYPE_TESTERS_ONLY`, `TESTER_CODE_LOCKED`, `SMS_DISABLED` marked not in the code (`APIEndpoint.md` Doc 1.6). No requirement changed. |
| 1.8 | 27 Dec 2026 | **B11 users and access built.** `APIEndpoint.md` §1.1, §3.5 and §4, `Backend/SecurityAndAccessControl.md` §2.2, §2.4, §3.2, §4, §7, §10, `Backend/DatabaseSchema.md` §2, `Backend/DetailedFolderArchitecture.md` §3, §6 and module list, `SharedPackage.md` and `Backend/GitWorkflow.md` B11 describe the code as built: invitations (with `POST /invitations/{token}/signup` for new numbers), team management, account lockout, owner-issued recovery codes, consultant access grants. |
| 1.9 | 28 Dec 2026 | **B12 farms and units built.** `APIEndpoint.md` §4 and §6.2, `Backend/DatabaseSchema.md` §4, `Backend/SecurityAndAccessControl.md` §3.2 and §3.5, `Backend/DetailedFolderArchitecture.md` §3 and module list, `SharedPackage.md` and `Backend/GitWorkflow.md` B12 describe the code as built: farm and unit CRUD with area normalisation, the unit status cycle, unit-level access and farm checks in invitations and grants. Plan limits, livestock unit types and farm activities follow in later steps. |
| 1.10 | 28 Dec 2026 | **B13 catalog built.** `APIEndpoint.md` §7.1, `Backend/DatabaseSchema.md` §5, `DomainModelAndBusinessRules.md` §2 (three enums), `SharedPackage.md`, `Backend/EnvironmentAndDeployment.md` §1.2, `Backend/DetailedFolderArchitecture.md` and `Backend/GitWorkflow.md` B13 describe the read API with ETag, the catalog tables and the local placeholder seed. |
| 1.11 | 28 Dec 2026 | **B14 batches built.** `APIEndpoint.md` §6.2 and §8.3, `Backend/DatabaseSchema.md` §2 and §6, `Backend/SecurityAndAccessControl.md` §3.2, `Backend/DetailedFolderArchitecture.md`, `SharedPackage.md` and `Backend/GitWorkflow.md` B14 describe placing, editing, closing and correcting batches, their KPIs, and the unit status that now follows the batches. |
| 1.12 | 28 Dec 2026 | **B15 daily records built.** `APIEndpoint.md` §8.3 and §9, `Backend/DatabaseSchema.md` §7, `Backend/DetailedFolderArchitecture.md`, `SharedPackage.md` and `Backend/GitWorkflow.md` B15 describe daily entries, the merged day, corrections, causes of death, the pre-filled form and the approval of late entries. |
| 1.13 | 28 Dec 2026 | **B16 power outages built.** `APIEndpoint.md` §9.3, `Backend/DatabaseSchema.md` §7, `Backend/DetailedFolderArchitecture.md` and `Backend/GitWorkflow.md` B16 describe the outage and generator log, its totals and how the batches share the fuel cost. |
| 1.14 | 29 Dec 2026 | **B17 media uploads built.** `APIEndpoint.md` §2, §9 and §27, `Backend/DatabaseSchema.md` §7 and §19, `Backend/DetailedFolderArchitecture.md`, `Backend/SecurityAndAccessControl.md` §8, `Backend/EnvironmentAndDeployment.md`, `Backend/BackgroundJobsAndIntegrations.md`, `SharedPackage.md` and `Backend/GitWorkflow.md` B17 describe resumable uploads, the checks, who may see a file and photos of deaths. |
| 1.15 | 29 Dec 2026 | **B18 offline sync built.** `SyncProtocol.md` §14 describes the running server; `APIEndpoint.md` §2 and §26, `SharedPackage.md`, `Backend/DatabaseSchema.md` §1.3 and §19, `Backend/DetailedFolderArchitecture.md`, `Backend/SecurityAndAccessControl.md` §4 and §5, `Backend/EnvironmentAndDeployment.md`, `Backend/TestingStrategy.md` and `Backend/GitWorkflow.md` B18 follow it. The protocol version stays 1. |
| 1.16 | 30 Dec 2026 | **Corrections made offline** (owner's decision). `SyncProtocol.md` §14.3, `APIEndpoint.md` §9 and `Backend/GitWorkflow.md` B18: a correction is judged by the day it was made on the phone, not the day it arrives. |
| 1.17 | 30 Dec 2026 | **Growth sampling (B19).** `APIEndpoint.md` §10 and §8.3, `SyncProtocol.md` §14.1, `SharedPackage.md`, Backend `DatabaseSchema.md`, `DetailedFolderArchitecture.md` and `GitWorkflow.md` describe weight samples, the growth curve and the batch figures that come from them. |
| 1.18 | 30 Dec 2026 | **Inventory items and purchases (B20).** `APIEndpoint.md` §13, §16 and §8, `SyncProtocol.md` §3 and §14.1, `SharedPackage.md`, Backend `DatabaseSchema.md`, `DetailedFolderArchitecture.md` and `GitWorkflow.md` describe suppliers, items, purchases and stock. Corrected: an ACCOUNTANT reads purchases but does not record them, as in SRS §3.2. |
| 1.19 | 30 Dec 2026 | **Consumption and costing (B21).** `APIEndpoint.md` §8, §9 and §13, `SyncProtocol.md` §3 and §14.1, `DomainModelAndBusinessRules.md` §5.8, `SharedPackage.md`, Backend `DatabaseSchema.md`, `DetailedFolderArchitecture.md` and `GitWorkflow.md` describe feed taken out of the stock, its cost, use without stock and stock adjustments. |
| 1.20 | 30 Dec 2026 | **Owner's decisions after B21.** Backend `GitWorkflow.md`: B29 also cancels purchases, B30 shows a feed cost that changed after closing, and only the owner may change the costing method. |
| 1.21 | 30 Dec 2026 | **B22 queues and outbox.** `BackgroundJobsAndIntegrations.md` §1.1 and §2, `DatabaseSchema.md` §19, `DetailedFolderArchitecture.md` §5 and §8, `KhamarProBackendArchitecture.md` §6.2 (BullMQ 6), `EnvironmentAndDeployment.md` §1.1 (installing Memurai), `TestingStrategy.md` §5, `MasterAIContextPrompt.md`, `GitWorkflow.md`; `APIEndpoint.md` §27 and §33, `SyncProtocol.md` §14. |
| 1.22 | 30 Dec 2026 | **B23 schedules and health records.** `APIEndpoint.md` §14.2 and §8.3, `SyncProtocol.md` §3 and §14.3, `DomainModelAndBusinessRules.md` §2, `SharedPackage.md` (0.14.0), Backend `DatabaseSchema.md` §10, `DetailedFolderArchitecture.md` §7, `KhamarProBackendArchitecture.md` §6, `GitWorkflow.md`. |
| 1.23 | 30 Dec 2026 | **B24 withdrawal periods.** `APIEndpoint.md` §14.3, `SyncProtocol.md` §3, Backend `DatabaseSchema.md` §10, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md`. |
| 1.24 | 30 Dec 2026 | **B25 diseases and symptoms.** `APIEndpoint.md` §14.4, `SyncProtocol.md` §3, `DomainModelAndBusinessRules.md` §2, `SharedPackage.md` (0.15.0), Backend `DatabaseSchema.md` §10, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md`. |
| 1.25 | 31 Dec 2026 | **B26 alert engine.** `APIEndpoint.md` §18.1, `SyncProtocol.md` §3, `DomainModelAndBusinessRules.md` §6, `SharedPackage.md` (0.16.0), Backend `DatabaseSchema.md` §17, `BackgroundJobsAndIntegrations.md` §1–§3, `SecurityAndAccessControl.md` §3.2, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md`. |
| 1.26 | 31 Dec 2026 | **B27 notifications.** `APIEndpoint.md` §4 and §18.2, `SyncProtocol.md` §3, `DomainModelAndBusinessRules.md` §6, `SharedPackage.md` (0.17.0), `LocalizationGuide.md` §8, Backend `DatabaseSchema.md` §17, `BackgroundJobsAndIntegrations.md` §4.1, `SecurityAndAccessControl.md` §3.2, `DetailedFolderArchitecture.md` §6–§7, `EnvironmentAndDeployment.md`, `GitWorkflow.md`. |
| 1.27 | 31 Dec 2026 | **B28 sales and buyers.** `APIEndpoint.md` §2, §14.3, §15 and §18.1, `SyncProtocol.md` §3 and §6.3, `DomainModelAndBusinessRules.md` §6, `SharedPackage.md` (0.18.0), `LocalizationGuide.md` §8, Backend `DatabaseSchema.md` §11, `BackgroundJobsAndIntegrations.md` §3, `SecurityAndAccessControl.md` §3.2, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md`. |
| 1.28 | 1 Jan 2027 | **B29 expenses and suppliers.** `APIEndpoint.md` §9, §13.2, §15.2 and §16.1, `SyncProtocol.md` §3, §6.3 and the entity table, `DomainModelAndBusinessRules.md` §5.8 and §5.9, `SharedPackage.md` (0.19.0), Backend `DatabaseSchema.md` §9, §11 and §12, `BackgroundJobsAndIntegrations.md`, `SecurityAndAccessControl.md` §3.2, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md`. |
| 1.29 | 1 Jan 2027 | **B30 profit and cash book.** `APIEndpoint.md` §8.2, §16.2 and §16.3, `DomainModelAndBusinessRules.md` §5.1 and §5.9, `SharedPackage.md` (0.20.0), Backend `DatabaseSchema.md` §6, `DetailedFolderArchitecture.md` §7, `GitWorkflow.md` (sales memo moved to B31). |
| 1.30 | 1 Jan 2027 | **B31 printed documents.** `APIEndpoint.md` §1.9, §14.5, §15.3 and §16.4, `SharedPackage.md` (0.21.0), Backend `BackgroundJobsAndIntegrations.md` §8, `EnvironmentAndDeployment.md` (`CHROMIUM_PATH`), `KhamarProBackendArchitecture.md`, `DetailedFolderArchitecture.md` §6 and §7, `GitWorkflow.md`. |
| 1.31 | 2 Jan 2027 | **B32 consents.** `APIEndpoint.md` §5, `SyncProtocol.md` §3 and §14.4, `SharedPackage.md` (0.22.0), Backend `DatabaseSchema.md` §1.4 and §3 (partners read views without costs, not the tables), `SecurityAndAccessControl.md` §5, `KhamarProBackendArchitecture.md` §5 and §6, `DetailedFolderArchitecture.md`, `TestingStrategy.md` (AC-17), `GitWorkflow.md`. |
| 1.32 | 3 Jan 2027 | **B33 dealer workspace.** `APIEndpoint.md` §9, §15, §22.2, §23.1, `SyncProtocol.md` §3, `SharedPackage.md` (0.23.0), Backend `DatabaseSchema.md` §14, `SecurityAndAccessControl.md` §3, `BackgroundJobsAndIntegrations.md` §1.1, `DetailedFolderArchitecture.md`, `TestingStrategy.md` (AC-16, AC-17), `GitWorkflow.md`. |

### SRS v1.0 synchronization rule

`Poultry_Fish_Farm_SRS.md` v1.0 wins on scope and requirements. `DomainModelAndBusinessRules.md`, `APIEndpoint.md`, `SyncProtocol.md`, backend schema/architecture, Web/Android inventories, tests and wireframes must be updated in the same change whenever an FR/NFR/AC affects them. Mirrored copies under `backend/docs` must remain byte-equivalent to their `RequiredMDFiles` source after synchronization.
