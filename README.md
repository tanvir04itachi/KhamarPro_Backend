# KhamarPro Backend

<!-- SRS-BASELINE:START -->

> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.

<!-- SRS-BASELINE:END -->

The API, background worker and scheduler for KhamarPro, an integrated poultry, fish, cattle, goat, sheep, mixed-farm, ERP, and SaaS platform for Bangladesh. It works offline first and serves many farms from one system. Built as one NestJS 11 application (a "modular monolith") with Prisma 6 and PostgreSQL (Supabase), Redis and BullMQ. It also contains `@khamarpro/shared`, the formulas and helpers that the web and Android apps use too.

- Product and API rules: [`docs/`](docs/). Start with `docs/README.md`.
- Backend design: [`docs/backend/`](docs/backend/). The step-by-step build plan is `GitWorkflow.md` Part B.
- Rules for AI assistants: [`CLAUDE.md`](CLAUDE.md).

## Status

**Phase 0 (Foundation) is built.** It covers steps B01–B07 and SH01–SH05 of `docs/backend/GitWorkflow.md`.

| Step      | What exists                                                                                                                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B01       | npm workspace, NestJS 11, strict TypeScript, ESLint 9, Prettier, Husky, lint-staged, commitlint (including the `db` type), docs, CLAUDE.md                                                                                                                                                                                                  |
| B02       | `.github/workflows/ci.yml` (lint, format, typecheck, shared tests, unit, integration, e2e, build, 450 MB boot check) and `security.yml` (npm audit, gitleaks); PR and issue templates; CODEOWNERS                                                                                                                                           |
| SH01–SH05 | `packages/shared`: Money, Kg and Percent on decimal.js (half-up rounding); Asia/Dhaka `LocalDate`; every domain enum; error codes with Bangla and English messages; all DomainModel §5 formulas with TV-01…TV-08; lakh/crore and Bangla-digit formatters; `shared-release.yml`                                                              |
| B03       | Env validated with zod, which refuses unsafe prototype settings; pino logs with request ID and redaction; `/api/v1/health` and `/ready`; error envelope (APIEndpoint §2); `{ data }` response envelope; one process runs the api, worker and scheduler roles                                                                                |
| B04       | `docker-compose.yml` with Postgres 17 and Redis 7, and `docker/postgres-init.sql`                                                                                                                                                                                                                                                           |
| B05       | Prisma, plus a base migration that adds the `khamar_app` role, `sync_seq_global`, the sync, append-only and `app_tenant()` helpers, and the Supabase Data API revokes. `TenantPrismaService` sets the database's row-level security (RLS) variables inside each transaction. Testcontainers helpers and the RLS test generator are in place |
| B05a      | `deploy-prototype.yml`, `backup.yml` and runbooks. These need the Supabase and Render accounts and the GitHub secrets (FreeTierDeployment §5)                                                                                                                                                                                               |
| B06–B07   | `src/shared` re-exports the shared package and adds Clock and FixedClock, DomainError, uuid7 and cursor pagination                                                                                                                                                                                                                          |

Next is **B08 — Tenancy schema**.

## Run it locally

Needs Node 22 (`.nvmrc`) and Docker Desktop.

```bash
npm install                     # packages/shared is built by the prebuild/prestart scripts
cp .env.example .env
docker compose up -d            # postgres:17-alpine + redis:7-alpine
npm run db:migrate              # applies prisma/migrations as khamar_owner
npm run start:dev               # api + worker + scheduler on http://localhost:3000
```

- Port 5432 already taken (for example by a Windows PostgreSQL service)? Set `POSTGRES_PORT=5433` in `.env` and use `5433` in `DATABASE_URL` and `DATABASE_MIGRATION_URL`.
- Health: `GET http://localhost:3000/api/v1/health`
- Swagger UI: `http://localhost:3000/docs`. OpenAPI JSON: `/api/v1/openapi.json`
- Run the roles separately, as at launch: `PROCESS_ROLES=api npm run start:dev` and `PROCESS_ROLES=worker,scheduler npm run start:dev`

## Scripts

| Script                                     | What it does                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `npm run build`                            | Builds `packages/shared`, then the app into `dist/`                                           |
| `npm run start:prod`                       | `node --max-old-space-size=400 dist/main.js` (Render)                                         |
| `npm run lint` / `format` / `format:check` | ESLint and Prettier                                                                           |
| `npm run typecheck`                        | `tsc --noEmit` for the app and the shared package                                             |
| `npm run test:shared`                      | Vitest for `packages/shared`, including the vectors and the ≥ 95 % calculations coverage gate |
| `npm run test:unit`                        | Jest unit tests (`src/**/*.spec.ts`)                                                          |
| `npm run test:int` / `test:rls`            | Integration and RLS tests against real Postgres in Testcontainers (needs Docker)              |
| `npm run test:e2e`                         | HTTP tests through the full app; database and Redis checks are stubbed (no Docker needed)     |
| `npm run db:migrate`                       | `prisma migrate deploy`                                                                       |
| `npm run db:reset`                         | Drop and re-migrate. Local only; refuses otherwise                                            |
| `npm run openapi:export`                   | Builds, then writes `openapi.json` for web and mobile client generation                       |
| `npm run boot:check`                       | After a build: boots without Postgres/Redis and checks 503 health, 404 envelope, bad-env exit |

## Database roles

| Role                                           | Used by                                    | Rights                                                                     |
| ---------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------- |
| `khamar_owner` (local) / `postgres` (Supabase) | Migrations only (`DATABASE_MIGRATION_URL`) | Owns the tables                                                            |
| `khamar_app`                                   | API and worker (`DATABASE_URL`)            | `NOBYPASSRLS`; every query runs through `TenantPrismaService.run(ctx, fn)` |

Every tenant table must have `ENABLE` and `FORCE ROW LEVEL SECURITY`, a policy and a factory in `test/integration/rls/factories.ts`. Otherwise the RLS generator test fails.

## Git

Branches, commit format and the push plan are in `docs/backend/GitWorkflow.md`. Commit messages follow Conventional Commits; commitlint checks them in the `commit-msg` hook. Each change is also recorded in `PROJECT_LOG.md`, one folder above this repo.

## SRS v1.0 Backend Scope

This backend is the single NestJS modular monolith for poultry, fish, cattle, goats, sheep, mixed-farm ERP, subscriptions and restricted platform administration. New work extends common livestock, inventory, accounting, audit and sync infrastructure; it must not create per-species backends or databases. Supported clients are Web and Android only.

Required new module families are livestock/reproduction/goats/sheep/grazing/dairy/wool, procurement, workforce, assets, accounting, subscriptions and platform administration. See `docs/backend/KhamarProBackendArchitecture.md`, `docs/backend/DatabaseSchema.md`, `docs/APIEndpoint.md`, `docs/SyncProtocol.md` and the root SRS before implementation.
