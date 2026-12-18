# Runbook — Restore the prototype database from a weekly backup

Backups come from `.github/workflows/backup.yml` (Sunday 03:00 Dhaka): a `pg_dump --format=custom` of the `public` schema, encrypted with `age`, kept 30 days as the `db-backup` artifact (FreeTierDeployment §9). Data written after the dump is lost; this is accepted for the prototype.

## Monthly restore drill (local)

1. Download the newest `db-backup` artifact from GitHub Actions and unzip it.
2. Start local Postgres: `docker compose up -d postgres`.
3. Create a scratch database and restore:
   ```bash
   docker compose exec -T postgres createdb -U postgres -O khamar_owner khamarpro_restore
   age -d -i ~/keys/khamarpro-backup.txt backup-YYYYMMDDTHHMMZ.dump.age \
     | docker compose exec -T postgres pg_restore --no-owner --role=khamar_owner -U postgres -d khamarpro_restore
   ```
4. Point `DATABASE_MIGRATION_URL` at `khamarpro_restore` and run `npm run test:rls`.
5. Record the time taken and the result in `PROJECT_LOG.md`, then drop the database.

## Real restore (data corruption or a lost project)

1. Create a fresh Supabase project in the same region and do `FreeTierDeployment.md` §5.2 (Data API off, `khamar_app` password).
2. Run the migrations from GitHub Actions or locally with the new session-pooler URL: `npm run db:migrate`.
3. Restore the data only, as the owner role, through the session pooler:
   ```bash
   age -d -i key.txt backup.dump.age | pg_restore --no-owner --data-only --disable-triggers -d "$NEW_SESSION_POOLER_URL"
   ```
   `--disable-triggers` stops `sync_bump` from renumbering `sync_seq` during the load. Afterwards, move `sync_seq_global` past the highest restored value so clients keep syncing forward.
4. Update `DATABASE_URL` in Render and `DATABASE_MIGRATION_URL` in GitHub secrets, redeploy, and check `/api/v1/health`.
5. Tell the testers that entries made after the dump date must be re-entered.
