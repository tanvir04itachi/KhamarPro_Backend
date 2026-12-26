# Runbook — Render service down or failing

> **Deferred (since 26 Dec 2026).** Nothing is hosted: the project runs locally and GitHub only stores the source. This runbook applies only after hosting starts (`docs/FreeTierDeployment.md`).

**Symptom:** `/api/v1/health` times out or returns 502/503 from Render; apps show "সার্ভার চালু হচ্ছে…" for more than a minute; UptimeRobot alerts.

## Steps

1. **Cold start?** A free service that slept takes 30–60 s to wake. Retry `/api/v1/health` once after a minute before going further.
2. **Render dashboard → the service → Events.** Look for a failed deploy, a crash loop or "Out of memory".
   - _Failed deploy:_ open the build log. Fix forward on `develop`, or **Rollback** to the previous deploy (code only; migrations are not rolled back — fix forward).
   - _Crash at boot with "KhamarPro cannot start: invalid environment":_ the log lists every bad variable. Fix them under Environment and redeploy.
   - _Out of memory:_ the start command must be `node --max-old-space-size=400 dist/main.js`. Check recent changes for large in-memory work.
3. **`/health` returns 503:** the body names the failed check.
   - `database` down → see `supabase-paused.md`, then check `DATABASE_URL`.
   - `redis` down → Render dashboard → Key Value instance. The app keeps serving requests; jobs wait until Redis returns, and the outbox re-enqueues them.
4. **Free hours used up:** Render Free gives 750 instance hours a month for the workspace. Only one free web service may be kept awake (FreeTierDeployment §8). Suspend any other always-on free service.
5. After recovery, confirm `/api/v1/health` shows the expected `version` (git SHA) and note the incident in `PROJECT_LOG.md`.
