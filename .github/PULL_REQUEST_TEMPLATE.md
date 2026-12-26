## What and why

<!-- One or two sentences. Link the build step (e.g. B08) and the SRS / doc sections it implements. -->

Step: B
Docs:

## Checklist

- [ ] Local check run passed (docs/backend/GitWorkflow.md A4); GitHub runs no checks
- [ ] Money, weights and percentages use `Decimal` / decimal strings, never JS floats
- [ ] Business dates use the Asia/Dhaka helpers; services use the injected `Clock`
- [ ] New tenant-owned tables: RLS enabled and forced, policy added, factory in `test/integration/rls/factories.ts`
- [ ] New endpoints are in `docs/APIEndpoint.md` and return the standard envelope and error codes
- [ ] Formula changes: `DomainModelAndBusinessRules.md`, the vector JSON and `packages/shared` change together
- [ ] No secrets, real farmer data, OTPs, tokens or full mobile numbers in code, tests or logs
- [ ] Migrations are expand/contract safe and stay runnable on Supabase later (no superuser-only SQL)
- [ ] `PROJECT_LOG.md` / `CHANGELOG.md` updated where needed
