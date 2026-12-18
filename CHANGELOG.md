# Changelog

All notable changes to the backend and `@khamarpro/shared`. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer. `@khamarpro/shared` releases are tagged `shared-vX.Y.Z` (docs/SharedPackage.md §4).

## [Unreleased]

### Added — Phase 0 (B01–B07, SH01–SH05)

- Repository skeleton: NestJS 11, strict TypeScript, ESLint, Prettier, husky, lint-staged, commitlint; docs mirrored from RequiredMDFiles; `CLAUDE.md`.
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
