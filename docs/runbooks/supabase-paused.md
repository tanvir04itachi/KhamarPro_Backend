# Runbook — Supabase project paused

> **Deferred (since 26 Dec 2026).** Nothing is hosted: the project runs locally and GitHub only stores the source. This runbook applies only after hosting starts (`docs/FreeTierDeployment.md`).

**Symptom:** `/api/v1/health` returns 503 with `details: [{ "field": "database", "issue": "down" }]`; UptimeRobot alerts; the Supabase dashboard shows the project as _Paused_.

**Why it happens:** Supabase Free pauses a project after 7 days without database activity. The UptimeRobot ping on `/health` runs `SELECT 1` every 5 minutes to prevent this, so a pause usually means the monitor or the Render service was down for days.

## Steps

1. Supabase dashboard → the prototype project → **Restore project**. Data is kept; restoring takes a few minutes.
2. Wait until the dashboard shows the project as healthy, then open `https://<api>.onrender.com/api/v1/health`. Expect `200` and `"checks": { "database": "up", ... }`.
3. If `/health` still shows the database down after 5 minutes, check that `DATABASE_URL` in Render still matches the pooler connection string (Supabase → Connect → Transaction pooler). The host or password may have changed during the restore.
4. Check UptimeRobot: the monitor must be active and pointing at `/api/v1/health`.
5. Note the date and the cause in `PROJECT_LOG.md`.

## Prevention

- Keep the UptimeRobot monitor running (FreeTierDeployment §5.6, §8).
- The weekly backup run also touches the database.
