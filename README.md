# KhamarPro Backend

API, background worker and scheduler for KhamarPro: one NestJS 11 application with Prisma 6, PostgreSQL (Supabase) and Redis. `packages/shared` holds the formulas and helpers that the web and Android apps also use.

## Deploy (Render)

| Setting       | Value                                                                                  |
| ------------- | -------------------------------------------------------------------------------------- |
| Runtime       | Node 22 (`.nvmrc`)                                                                     |
| Build command | `npm ci --include=dev && npm run build:shared && npx prisma generate && npm run build` |
| Start command | `npm run start:prod`                                                                   |
| Health check  | `/api/v1/health`                                                                       |

Migrations are not run by Render. `.github/workflows/deploy-prototype.yml` runs `prisma migrate deploy` on every push to `develop`, then calls the Render deploy hook. It needs the GitHub secrets `DATABASE_MIGRATION_URL`, `RENDER_DEPLOY_HOOK` and `API_BASE_URL`.

## Database roles

| Role         | Used by                                    | Rights                                       |
| ------------ | ------------------------------------------ | -------------------------------------------- |
| `postgres`   | Migrations only (`DATABASE_MIGRATION_URL`) | Owns the tables                              |
| `khamar_app` | API and worker (`DATABASE_URL`)            | `NOBYPASSRLS`; row-level security per tenant |
