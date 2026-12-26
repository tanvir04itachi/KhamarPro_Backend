# ADR 0001 — Modular monolith with process roles

| Field  | Value                                                              |
| ------ | ------------------------------------------------------------------ |
| Status | Accepted                                                           |
| Date   | 18 Dec 2026                                                        |
| Docs   | `backend/KhamarProBackendArchitecture.md`, `FreeTierDeployment.md` |

## Context

KhamarPro has one small team, a free-tier prototype (Render Free: one 512 MB web service; Supabase Free) and a long feature list (poultry, fish, livestock, ERP, dealers, billing). Farm data from several modules is written in one user action (a daily record consumes feed stock, updates batch KPIs and can raise an alert), so those writes need one database transaction.

## Decision

- One NestJS 11 codebase, organised as feature modules under `src/modules`, each with its own controllers, services and repositories. Modules talk through exported services and domain events, never through each other's tables.
- One PostgreSQL database with row-level security on every tenant-owned table. The app connects as `khamar_app` (NOBYPASSRLS); `TenantPrismaService` sets the tenant context per transaction.
- Three process roles in the same build: `api`, `worker` (BullMQ processors) and `scheduler` (cron ticks that only enqueue). `PROCESS_ROLES` picks which run in a process. The prototype runs all three in one free web service; at launch they become separate services with no code change.
- Formulas and value objects live once in `packages/shared` (`@khamarpro/shared`), used by the server, the web portal and the Android app.

## Consequences

- One deploy, one migration path and one place to debug, which suits the team and the free hosting.
- Module boundaries are a convention, enforced by review and lint rules rather than by the network. A module can be split out later if load or team size requires it.
- The single prototype process shares 512 MB between HTTP, jobs and cron, so heavy work (server-side PDF with Chromium) waits for launch (`PDF_RENDERER=client`).
