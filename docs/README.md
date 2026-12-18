# KhamarPro — Required Development Documents

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

This folder holds every Markdown document the team (and any AI coding assistant) needs to build **KhamarPro**, the offline-first integrated farm, livestock, ERP, and SaaS platform for Bangladesh.

**Status: Final** — document set 1.0 is aligned to SRS v1.0 and is the baseline for development (15 Dec 2026). Changes are recorded in `../PROJECT_LOG.md`.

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
├── FreeTierDeployment.md              ← Prototype hosting on free plans: Vercel + Render + Supabase (shared)
├── SharedPackage.md                   ← @khamarpro/shared package (in the backend repo): formulas, money, enums, formatters, schemas (shared)
│
├── Backend/                           ← NestJS (TypeScript) + PostgreSQL (Supabase) + Redis/BullMQ (Render Key Value)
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

The backend uses the shared package directly (npm workspace). Web and mobile install it from `shared-vX.Y.Z` tags of the backend repo (`"@khamarpro/shared": "git+https://github.com/<you>/khamarpro-backend.git#shared-v1.0.0"`), so formulas exist once and the phone's offline KPIs match the server. Because the backend repo is private, web, mobile and Vercel need one read-only token (`SHARED_REPO_TOKEN`) — see `SharedPackage.md` §3.

The shared docs are copied, not linked, so each repo is self-contained for AI assistants. Create all three under your **personal** GitHub account (Vercel's free plan can't deploy private repos owned by an organization). The backend repo owns the canonical copy of `APIEndpoint.md`, `SyncProtocol.md`, `DomainModelAndBusinessRules.md`, `SharedPackage.md` and `FreeTierDeployment.md`; when they change, copy the new version into the other repos in the same week.

Build order: backend B01–B02, then SH01–SH05 in the backend repo (one to two days), then the rest of the backend, web and mobile plans; each plan's **Needs** column names the SH step it waits for.

---

## 3. Reading Order

| You are… | Read in this order |
|---|---|
| New to the project | `ProductRequirementsDocument.md` → `DomainModelAndBusinessRules.md` → `SharedPackage.md` → `FreeTierDeployment.md` → your app's `MasterAIContextPrompt.md` |
| Backend developer | PRD → `Backend/KhamarProBackendArchitecture.md` → `Backend/DatabaseSchema.md` → `APIEndpoint.md` → `SyncProtocol.md` → `Backend/SecurityAndAccessControl.md` |
| Web developer | PRD → `Frontend/FrontendArchitecture.md` → `Frontend/ScreenInventoryAndRoutes.md` → `APIEndpoint.md` → `Frontend/DesignSystem.md` → `LocalizationGuide.md` |
| Mobile developer | PRD → `MobileApp/MobileArchitecture.md` → `SharedPackage.md` → `MobileApp/OfflineFirstAndLocalDatabase.md` → `SyncProtocol.md` → `MobileApp/ScreenInventoryAndNavigation.md` → `LocalizationGuide.md` |
| Setting up hosting | `FreeTierDeployment.md` §5, then each app's `EnvironmentAndDeployment.md` / `BuildReleaseAndDistribution.md` |
| Using an AI assistant | Paste the app's `MasterAIContextPrompt.md` as the system/project prompt, then attach the files it lists for the task at hand |

---

## 4. Conventions Used in Every Document

- **Requirement IDs** come from the SRS: `FR-<MODULE>-<NN>`, `NFR-<CAT>-<NN>`, `BR-<NN>`, `AC-<NN>`, `UC-<NN>`.
- **Frame IDs** come from the wireframe spec: `M-` mobile, `W-` web, `D-` dealer, `P-` programme, `SA-` super admin, `C-` contract portal, `S-` SMS, `X-` component, `T-` trace page, `PT-` prototype-only admin screen (Part J; removed at launch).
- **Scope tag:** `R1.0` is the unified public-release scope. Legacy phased annotations are implementation sequencing only. Runtime visibility is controlled by permission, selected farm activity and configurable entitlement.
- **Money** is BDT, stored as `NUMERIC(15,2)`, sent over the API as a decimal **string** (`"223400.00"`).
- **Weight** is kilograms, stored as `NUMERIC(12,3)`, sent as a decimal string.
- **Time** is stored in UTC; displayed in `Asia/Dhaka`. Farm-local business dates (`recordDate`) are plain `YYYY-MM-DD`.
- **All biological thresholds** are configurable, expert-reviewed data. Never hard-code a vaccine schedule, a withdrawal period, or a water range.
- **Hosting is free-tier only during the prototype** (Vercel Hobby, Render Free, Supabase Free, Firebase Spark). No SMS, no live payments, no Play Store until launch — see `FreeTierDeployment.md` §3–§4 for what that switches off.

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

### SRS v1.0 synchronization rule

`Poultry_Fish_Farm_SRS.md` v1.0 wins on scope and requirements. `DomainModelAndBusinessRules.md`, `APIEndpoint.md`, `SyncProtocol.md`, backend schema/architecture, Web/Android inventories, tests and wireframes must be updated in the same change whenever an FR/NFR/AC affects them. Mirrored copies under `backend/docs` must remain byte-equivalent to their `RequiredMDFiles` source after synchronization.
