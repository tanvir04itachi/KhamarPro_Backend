# KhamarPro Backend

API, background worker and scheduler for KhamarPro: one NestJS 11 application with Prisma 6, PostgreSQL and Redis. `packages/shared` holds the formulas and helpers that the web and Android apps also use.

The project is built and run **locally**. Nothing is deployed, and GitHub only stores the source code: it runs no workflows. Hosting is deferred (`docs/FreeTierDeployment.md`).

## Run it locally

Needs Node 22 (`.nvmrc`), PostgreSQL 18 installed natively (Windows service) and Memurai Developer (a free Redis-compatible Windows service on port 6379). No Docker.

```bash
npm install
cp .env.example .env                 # set DATABASE_ADMIN_URL to your PostgreSQL superuser password
./scripts/gen-jwt-keys.sh            # writes keys/ (gitignored)
npm run db:setup                     # once: creates khamar_owner, khamar_app, the database and extensions
npm run db:migrate
npm run start:dev                    # http://localhost:3000, Swagger at /docs
```

`npm run db:reset` drops and re-applies every migration (local hosts only).

The web portal reaches the API through its `/api/*` rewrite (`API_ORIGIN=http://localhost:3000`). The Android emulator uses `http://10.0.2.2:3000`; a phone on the same Wi-Fi uses `http://<your PC's LAN IP>:3000`.

## Local check run (before every pull request)

```bash
npm run lint && npm run format:check && npm run typecheck && npm run test:shared \
  && npm run test:unit && npm run test:int && npm run test:e2e && npm run build && npm run boot:check
gitleaks git --no-banner && npm audit --omit=dev
```

The integration tests create a throwaway database on the local PostgreSQL for each suite (through `DATABASE_ADMIN_URL`) and drop it afterwards; the e2e tests need no database. Details: `docs/backend/GitWorkflow.md` A0 and A4.

## Database roles

| Role           | Used by                                    | Rights                                       |
| -------------- | ------------------------------------------ | -------------------------------------------- |
| `khamar_owner` | Migrations only (`DATABASE_MIGRATION_URL`) | Owns the tables                              |
| `khamar_app`   | API and worker (`DATABASE_URL`)            | `NOBYPASSRLS`; row-level security per tenant |

## Never committed

`.env`, `keys/`, database dumps, `.storage/`, build output, machine-local tool files.
