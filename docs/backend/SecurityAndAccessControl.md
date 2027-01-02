# KhamarPro Backend — Security and Access Control

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.16 (3 Jan 2027) — §3.2, §3.3 capabilities of dealers as built in B33 (1.15 (2 Jan 2027) — §5 consents as built in B32 (1.14 (1 Jan 2027) — §3.2 `purchase.cancel`, `allocation_rule.manage` (B29) (1.13 (31 Dec 2026) — §3.2 `sale.cancel`, `payment.manage`, `payment.cancel` (B28) (1.12 (31 Dec 2026) — §3.2 `sms_usage.view` (B27); a member without any farm sees none (1.11 (31 Dec 2026) — §3.2 alert capabilities (B26) (1.10 (29 Dec 2026) — §4 and §5.2 the sync as built in B18 (1.9 (29 Dec 2026) — §8 media as built in B17 (1.8 (28 Dec 2026) — `batch.correct_placement` (B14) (1.7 (28 Dec 2026) — §3.2 `farm.create`, §3.5 unit scope as built in B12 (1.6 (27 Dec 2026) — as built in B11: lockout for OTP and recovery codes (§2.2), owner-issued recovery codes (§2.4), `user.view` (§3.2), access grants in the tenant check (§4), invitation limit (§10), token path segments hidden in request logs (§7) (1.5 (27 Dec 2026) — §3 as built in B10: capability names and matrix in `@khamarpro/shared`, view capabilities, guard order, farm-scope 404, live-session check (1.4 (26 Dec 2026) — §2.3 device binding names the `deviceId` body field used by login and refresh (B09) (1.3, 26 Dec 2026: prototype tester-code login (§2.1a) deferred with hosting; not in the code now (1.2, 26 Dec 2026: local build, no hosting: secrets exist only on the developer's machine; hosted-secret, hosting-region and Supabase-hardening rules apply when hosting starts (§12) (1.1, 21 Dec 2026: local-checks policy; 1.0, 12 Dec 2026))))))))))))))) |
| Source | SRS §3, §6.3, §6.7, §10.5; FR-USR-*, FR-TEN-02/08, BR-10 |
| Related | `KhamarProBackendArchitecture.md` §5, `DatabaseSchema.md` §1.4 |

---

## 1. Threat Model Summary

| Asset | Threats | Primary controls |
|---|---|---|
| Farmer financial data (profit, ledgers) | Cross-tenant leak; worker seeing finances; dealer over-reach | RLS + app filters; capability checks; consent scopes; finance field stripping |
| Accounts | OTP brute force, SIM swap, shared phones, stolen tokens | OTP limits; lockout; device-bound rotating refresh; per-account PIN + encrypted local DB |
| Dealer ledger integrity | Tampering, silent edits | Append-only + DB trigger; reversals only; audit; both parties see same lines |
| Withdrawal safety | Selling within withdrawal period | Server-side check; override only by OWNER with reason; audit |
| Public trace page | Enumeration, scraping | Unguessable 10-char codes; rate limits; farmer-approved fields only |
| Platform admin | Account takeover | MFA (TOTP), IP allowlist, short sessions, audit of every call |
| Webhooks | Forged payment callbacks | Signature verification; server-side re-verify with provider API; idempotency on provider txn ID |
| Media uploads | Malware, oversized files | MIME sniffing, size limits, image re-encode, private bucket, signed URLs |

OWASP Top 10 is checked in code review and by pen test before each major release (NFR-SEC-07).

---

## 2. Authentication

### 2.1 OTP
- 6 digits, CSPRNG, stored as `argon2id` hash (or HMAC-SHA256 with server pepper), expires 300 s (NFR-SEC-01).
- Max 5 verify attempts per OTP; 3 requests per mobile per 10 min; 10 per IP per hour.
- Voice OTP fallback (FR-USR-08) uses the same OTP record with `channel=VOICE`.
- Responses never reveal whether a number is registered (same response for new/existing on `/otp/request`).

### 2.1a Prototype login without SMS (`OTP_MODE=tester-codes`) — deferred with hosting
**Not in the code now.** While the project runs locally, login uses the fake SMS provider (the OTP is printed in the log; fixed `123456` with `OTP_DEV_FIXED=true`, allowed only when `APP_ENV=local`). The rules below are the plan for when a hosted prototype starts; the free prototype sends no SMS (`../FreeTierDeployment.md` §6).
- `prototype_tester` table: `mobile` (unique), `code_hash` (argon2id), `expires_at` (default 30 days), `note`, `created_by`, `revoked_at`. Platform table, not tenant-scoped; only `SUPER_ADMIN` can read or write it.
- `/auth/otp/verify` checks the tester code instead of an SMS OTP. The same limits apply: 5 wrong attempts lock that tester for 15 min; 10 requests per IP per hour.
- The code is shown once when created; the admin reads it to the tester by phone. One code per person, never shared, revoked when the tester leaves.
- Non-tester numbers get `403 PROTOTYPE_TESTERS_ONLY`. This deliberately reveals that the number isn't invited; acceptable for a closed prototype.
- Boot fails if `OTP_MODE=tester-codes` with `APP_ENV=production`, or if `OTP_DEV_FIXED=true` outside `local`.

### 2.2 Passwords
- `argon2id` (memory 19 MiB, iterations 2, parallelism 1 — tune to ~250 ms on prod hardware).
- Min 8 chars; check against top-10k breached list; no composition rules.
- Lockout: 5 failed attempts → 15 min (FR-USR-04); counter reset on success.
- As built (B11): the counter is on `app_user` (`failed_login_count`, `locked_until`) and also counts wrong OTP codes and wrong recovery codes of a registered number; the 5th failure in a row answers `423 ACCOUNT_LOCKED`. While locked, codes are refused without being checked. Password login will use the same counter.

### 2.3 Tokens (NFR-SEC-03)
| Token | Format | Lifetime | Storage (client) |
|---|---|---|---|
| Access | JWT RS256, claims `sub, sid, did, iat, exp` (no roles — loaded per request) | 15 min | Mobile: memory; Web: memory |
| Refresh | Opaque random 256-bit, stored hashed, family ID | 30 days sliding | Mobile: `expo-secure-store` (Android Keystore); Web: `HttpOnly Secure SameSite=Strict` host-only cookie on `/api/v1/auth` (first-party because the browser reaches the API through the web origin's `/api/*` rewrite) |

- **Rotation:** every refresh issues a new token and marks the old one rotated. Reuse of a rotated token → revoke the whole family + device sessions (`REFRESH_REUSED`).
- **Device binding:** refresh token is bound to the device id (`X-Device-Id`, sent as `deviceId` in the login and refresh bodies, APIEndpoint §3); mismatch → 401.
- Keys: RS256 key pair from `keys/` locally (`scripts/gen-jwt-keys.sh`), later from the host's secret env vars (Render in the hosted prototype); `kid` header for rotation; JWKS internal only.

### 2.4 Recovery (FR-USR-08)
| Path | Rules |
|---|---|
| Voice OTP | As OTP |
| Owner-issued code | OWNER generates a 8-char code for a team member; 10 min; single use; audited |
| Dealer/agent-assisted | Dealer/agent with active consent requests a code for the farmer; code sent to farmer's number by SMS **or** read out by support after identity questions; audited with both parties |

As built (B11): owner-issued codes (`POST /users/{userId}/recovery-codes`, `POST /auth/recovery-code/redeem`, APIEndpoint §3.5). 8 characters from an alphabet without 0/O/1/I/L; stored as an HMAC with `OTP_PEPPER` bound to the user id; 10 min; single use; a newer code replaces older unused ones; never for yourself. Redemption is limited to 10 per IP per 15 min, counted in `login_attempt` (Postgres, so the limit survives restarts and needs no Redis). The audit entry comes with the audit module (B41). Voice OTP: only the `VoiceOtpPort` interface and a fake adapter; the provider and `/auth/otp/voice` arrive at launch. Dealer/agent-assisted codes come with the consent module.

### 2.5 Mobile local security (coordinated with mobile)
- Quick PIN / biometric unlock is **local** (unlocks the encrypted DB key); not a server credential.
- One encrypted DB per account on shared devices (FR-USR-07, NFR-SEC-12).

### 2.6 Admin
- Separate login, password + TOTP MFA, 30 min idle timeout, 8 h max session. IP allowlist only at launch (behind the Vercel proxy the client IP is not reliable enough to enforce it).
- `SUPER_ADMIN` and `EXPERT_REVIEWER` cannot be assigned through tenant invitations.

---

## 3. Authorization (RBAC)

### 3.1 Capability model

Controllers declare `@Capability('<resource>.<action>')`. `RolesGuard` resolves capabilities from role (+ `can_view_finance`) for the active tenant. Farm/unit scope is checked by `FarmScopeGuard`.

As built (B10):
- The capability names and the farm-tenant matrix live in `@khamarpro/shared` (`capabilitiesFor(role, { canViewFinance })`), so web and Android hide the same things the API refuses. Hiding is never authorisation.
- An "R" cell is a `<resource>.view` capability (`farm.view`, `batch.view`, `daily.view`, `stock.view`, `health.view`, `disease.view`, `water.view`, `sample.view`, `sale.view`, `expense.view`, `supplier.view`, `billing.view`). A role that may write a resource may also read it. Workers also hold `farm.view` and `batch.view` for their assigned farms, to record against them. "No delete" cells are separate capabilities (`farm.delete`, `expense.delete`, `supplier.delete`); "settlement only" is `finance.view_settlement`.
- Conditions inside a cell (own entries the same day, a reason for past days) are checked by the service, not by the capability.
- Roles of other tenant types (§3.3) and platform roles hold no capability yet; theirs come with their modules.
- Guards, in order: `JwtAuthGuard` (token + live session) → `TenantContextGuard` (X-Tenant-Id membership, builds the RequestContext) → `RolesGuard` → `FarmScopeGuard`. Routes opt out with `@Public()`; `@RequireTenant()` makes X-Tenant-Id mandatory without a capability.
- Every authenticated request checks that the session is live: user `ACTIVE`, device not revoked, and the refresh family (`sid`) still holding an unrevoked, unexpired token. Deactivating a user or membership, revoking a device or reusing a refresh token therefore cuts access at once, not after the 15-minute access lifetime.

### 3.2 Capability matrix — farm tenant (SRS §3.2)

Legend: ✔ allowed · Own = own entries same day · R = read · ✖ denied · Asg = assigned farms only

| Capability | OWNER | MANAGER | WORKER | VET | ACCOUNTANT | CONTRACT_OFFICER |
|---|---|---|---|---|---|---|
| `farm.manage` | ✔ | ✔ (no create, no delete) | ✖ | R | R | R (contracted) |
| `farm.create` / `farm.delete` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `batch.create` / `batch.update` | ✔ | ✔ | ✖ | R | R | R |
| `batch.close` | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ |
| `batch.correct_placement` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `batch.adjust_closed` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `daily.create` | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ |
| `daily.update_today` | ✔ | ✔ | Own | ✖ | ✖ | ✖ |
| `daily.update_past` | ✔ (reason) | ✔ (reason) | ✖ | ✖ | ✖ | ✖ |
| `daily.approve_late` | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ |
| `stock.manage` (items, purchases, adjust) | ✔ | ✔ | ✖ | R | R | R |
| `stock.consume` | ✔ | ✔ | ✔ | ✖ | ✖ | ✖ |
| `stock.approve_adjustment` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `health.administer` | ✔ | ✔ | ✔ | ✖ | R | R |
| `health.prescribe` | ✔ | ✔ | ✖ | ✔ | ✖ | ✖ |
| `disease.log` | ✔ | ✔ | ✔ | ✔ (diagnose) | ✖ | R |
| `water.record` / `sample.record` | ✔ | ✔ | ✔ | R | ✖ | R |
| `alert.view` (only types whose records the role may read) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `alert.handle` (acknowledge, snooze, checklist) | ✔ | ✔ | ✔ | ✔ | ✖ | ✖ |
| `alert.resolve` | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ |
| `alert_threshold.view` / `alert_threshold.manage` | ✔ | R | ✖ | ✖ | ✖ | ✖ |
| `sms_usage.view` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `sale.create` | ✔ | ✔ | ✖ | ✖ | ✔ | R |
| `sale.override_withdrawal` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `sale.cancel`, `payment.cancel` | ✔ | ✖ | ✖ | ✖ | ✔ | ✖ |
| `payment.manage` | ✔ | if `can_view_finance` | ✖ | ✖ | ✔ | ✖ |
| `purchase.cancel`, `allocation_rule.manage` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `expense.manage` / `supplier.manage` | ✔ | ✔ (no delete) | ✖ | ✖ | ✔ | R |
| `finance.view` (profit, ledgers, costs) | ✔ | if `can_view_finance` | ✖ | ✖ | ✔ | settlement only |
| `user.view` (team list) | ✔ | R | ✖ | ✖ | ✖ | ✖ |
| `user.manage` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `billing.manage` | ✔ | ✖ | ✖ | ✖ | R | ✖ |
| `audit.view` | ✔ | ✔ | ✖ | ✖ | ✔ | ✖ |
| `consent.manage` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `dealer_link.view` (which dealers, without amounts) | ✔ | ✔ | ✖ | ✖ | ✔ | ✖ |
| `dealer_account.view` | ✔ | ✖ | ✖ | ✖ | ✔ | ✖ |
| `dealer_ledger.dispute` | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |

### 3.3 Capability matrix — other tenant types (SRS §3.3)

| Capability | DEALER_ADMIN | DEALER_STAFF | FIELD_AGENT | PROGRAMME_MANAGER | CO_OWNER | SUPPORT_AGENT |
|---|---|---|---|---|---|---|
| View linked farms' status/mortality/alerts | ✔ (consent) | ✔ (consent) | ✔ (assigned + consent) | Aggregated; farm-level if consented | Own share only | Time-limited consent |
| Record on behalf | ✖ | ✖ | ✔ (`RECORD_ON_BEHALF`) | ✖ | ✖ | ✖ |
| `dealer_link.view`, `dealer_link.manage` (invite), `dealer_account.view` (B33) | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ |
| Dealer ledger create (`dealer_ledger.record`) | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ |
| Dealer ledger reverse / resolve dispute (`dealer_ledger.reverse`) | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `dealer_profile.manage`, `user.view`, `user.manage` (B33) | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Farmer's other suppliers/buyers/expenses | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Batch profit | only with `PROFIT` scope | same | ✖ | aggregated | own share | ✖ |
| Manage seats/licences | ✔ | ✖ | ✖ | ✔ | ✖ | ✖ |
| Enrol farmers | ✖ | ✖ | ✔ | ✔ | ✖ | ✖ |

### 3.4 Finance field stripping (NFR-SEC-04, AC-12)

Response DTOs mark money fields with `@FinanceField()`. `ResponseEnvelopeInterceptor` removes them when the context lacks `finance.view`. Finance-only endpoints are guarded with `@Capability('finance.view')` and return 403 for workers. Tests assert both (field absent + endpoint 403).

### 3.5 Resource visibility rule

If a resource exists but belongs to another tenant or an unassigned farm, return **404**, not 403. Return 403 only when the user can see the resource but cannot perform the action. `FarmScopeGuard` therefore answers 404 for an unassigned farm; `403 FORBIDDEN_FARM` is for a unit that is not assigned inside a farm the member can see. Built in B12: `@FarmScope({ param, kind: 'unit' })` finds the unit's farm through `FarmScopePort` (farms module). A member limited to units keeps that limit when a unit is deleted; the farm never opens whole.

---

## 4. Tenant Isolation

1. `X-Tenant-Id` must match a `membership` of the user, an active `access_grant`, or (for dealer/programme/support) the user's own tenant. Otherwise 403. Built in B10 for memberships (`ACTIVE` membership in an `ACTIVE` or `DELETION_PENDING` tenant). B11 adds access grants: without a membership, an unrevoked, unexpired `access_grant` for the caller in an open tenant gives the grant's role (`VET`), its farms (whole farms) and no finance; revocation and expiry take effect on the next request. Partners keep their own tenant in `X-Tenant-Id`; what a farm shares with them is checked per route (§5, B32).
2. All queries go through `TenantPrismaService.run(ctx, fn)` which opens a transaction and sets `app.tenant_id`, `app.user_id`, `app.role`.
3. RLS policies `FORCE`d on every tenant table; app role has `NOBYPASSRLS`.
4. Integration test suite `test/integration/rls/*.int-spec.ts` runs for **every** tenant table: insert as tenant A, query as tenant B → 0 rows; update/delete as B → 0 rows affected (AC-11). CI fails if a table with `tenant_id` lacks a policy (script queries `pg_policies`).
5. The sync has no `X-Tenant-Id` (B18). A push checks every op against the user's access in the tenant it names; a pull reads each tenant of the user in its own transaction with that tenant's RLS context, role, farm scope and finance stripping. The device in the body must be that of the token.

---

## 5. Consent Enforcement (BR-10, NFR-SEC-10)

### 5.1 Lifecycle
```
dealer invites → consent_request(PENDING) → farmer accepts (scopes may be narrowed) → consent(ACTIVE)
  → farmer edits scopes (audited) → farmer revokes → consent.revoked_at set
                                               → revocation_marker row (sync), same transaction
```

### 5.2 Enforcement points
| Layer | Check |
|---|---|
| `ConsentGuard` | Cross-tenant request requires `consent` with `revoked_at IS NULL`, not expired, covering the farm, and the scope required by the route: `@RequiresScope('MORTALITY', { tenantParam, farmParam? })`. Built in B32; the handler finds the consent in `ctx.consent`. Outside a route: `ConsentAccessService.require` |
| Views `consented_*` | Same check inside Postgres (defence in depth), with the shared columns only: no costs (B32, DatabaseSchema §1.4) |
| Sync pull | Change feed filtered by active consents; `revokedScopes` returned after revocation. Built: the markers (B32). Data of consented farms is not in the pull yet |
| Cache | None (B32): the consent is read with every request, so a revocation counts at once (NFR-SEC-10 allows 5 min) |

### 5.3 What survives revocation
The shared dealer ledger stays visible to both parties (AC-17) because it is the dealer's own commercial record; batch data access ends.

---

## 6. Input Validation and Output Encoding

- Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- Decimal strings validated with scale and range (`@IsDecimalString({ scale: 2, min: '0', max: '9999999999999.99' })`).
- Mobile numbers: `^\+8801[3-9]\d{8}$`.
- Dates: `YYYY-MM-DD`, not in the future by more than 1 day (clock skew), not before batch start.
- Free text: max lengths (notes 1,000 chars); stored as-is, escaped on render (web, PDF templates use auto-escaping).
- JSONB inputs validated against DTO schemas before persistence.
- Prisma parameterises queries; raw SQL only via `Prisma.sql` tagged templates.

---

## 7. Data Protection and Privacy (SRS §6.7)

| Topic | Rule |
|---|---|
| Data ownership | Farmer owns data; statement version accepted at signup and stored |
| Data sale | Prohibited; no code path exports tenant data to third parties without consent |
| Analytics | Events contain no money values, no names, no mobile numbers; `tenant_id` and `user_id` only (FR-OPS-03) |
| Price contributions | Aggregated; ≥ 3 reports per published figure; reporter identity never exposed (NFR-SEC-13) |
| Logs | Pino redaction paths: `req.headers.authorization`, `*.otp`, `*.code`, `*.password`, `*.refreshToken`, `*.mobile` (masked `+88017*****678`). Request URLs are logged with token path segments (`inv_…`, `rt_…`, `st_…`) replaced (B11) |
| Encryption in transit | TLS 1.2+ everywhere; HSTS on web |
| Encryption at rest | Provider disk encryption (Supabase, Render); prototype backups encrypted with `age` before leaving the database |
| Data export | Owner can export all tenant data (FR-TEN-06) |
| Deletion | 30-day grace, then hard delete of tenant rows and media; audit retains a tombstone record; backups expire per retention |
| Retention | Financial records retained per configurable period; audit logs archived (partitioned at launch) |
| Hosting location | Now: the developer's machine, demo/test data only (never real farmer data). Hosted prototype (deferred): Singapore (Render, Supabase, Vercel `sin1`) with test data / consenting volunteers only. Launch: decided after legal review (Open Question 14); infra is region-portable |
| Breach response | Runbook in `docs/runbooks/security-incident.md`; notification per applicable law |

---

## 8. Media Security (NFR-SEC-09)

- Allowed MIME types verified by magic bytes, not extension.
- Images re-encoded server-side (strips payloads and metadata; `LOSS` keeps its metadata as evidence); max dimensions 4096 px, larger ones are shrunk; at most 10 MB and 50 megapixels.
- Video ≤ 15 MB and ≤ 30 s; PDF ≤ 10 MB.
- Buckets are private (Supabase Storage `media`, `exports`); access via signed URLs (5 min) after authorization check on the owning record. Only a record written by the uploader counts, so naming the file of somebody else does not open it. Only the `downloads` bucket (APK) is public.
- Object keys are random (`tenant/<tenantId>/<yyyy>/<mm>/<uuid>`), never user-provided names.

---

## 9. Webhook Security

| Provider | Verification |
|---|---|
| bKash | Verify via `query payment` API with merchant credentials; ignore callback body amounts |
| Nagad | Signature verification with Nagad public key + verify API |
| SSLCommerz | IPN `verify_sign` + validation API call |
| SMS inbound / DLR | Shared secret in header + IP allowlist |

All handlers: idempotent on provider transaction ID; amount and currency matched to the pending `billing_payment`; mismatches flagged for manual review.

---

## 10. Rate Limiting and Abuse

See `../APIEndpoint.md` §35. Additional:
- Price report spam: max 10 reports per tenant per day; outliers (> 3 MAD from median) held for moderation.
- Dealer broadcast: per-dealer daily cap; opt-out honoured.
- Invitation spam: max 20 invitations per tenant per day (built in B11: `429 RATE_LIMITED`, `invitationsPerDay`).

---

## 11. Audit (FR-AUD-01/02)

Audited actions: create, update, delete, approve, login, logout, export, stock adjustment, withdrawal override, consent grant/edit/revoke, support session start/end, admin actions, price moderation, plan changes.

Each row: `user_id, tenant_id, device_id, action, entity, entity_id, before, after, ip, request_id, ts`. Table is append-only (trigger; partitioned at launch); no API to modify. Admin audit viewer is read-only.

---

## 12. Secrets Management

- No secrets in git. `.env.example` lists names only.
- **Now (local build):** secrets live only on the developer's machine: `.env` files and the gitignored `keys/` folder (JWT keys, generated passwords, the Android release keystore), plus the owner's password manager. There are no GitHub secrets and no hosting secrets. Provider tokens made earlier for hosting (Render, Supabase, UptimeRobot) are unused: revoke or rotate them.
- **When hosting starts:** Render env vars (API), Vercel env vars (web, non-public only), GitHub Actions secrets (migrations, deploy hook, cron tick, signing), `keys/` (backup public key) and the password manager; the backup private key is kept offline. Launch: a secrets manager (Doppler / Vault / cloud provider).
- **Supabase hardening (when hosted):** Data API turned off; migrations `REVOKE ALL` on tables, sequences and functions from `anon` and `authenticated` and alter default privileges the same way; the service-role key is used only by the API's storage adapter and the release workflow; the database password and `khamar_app` password are never in the repo.
- Rotation: JWT keys yearly (or on incident) with `kid`; provider keys per provider policy; DB passwords quarterly.
- `gitleaks` runs in the local pre-commit hook and in the local check run (`GitWorkflow.md` A4).

---

## 13. Security Checklist per PR

- [ ] New tenant table has RLS policy + test
- [ ] Endpoint has `@Capability` and scope guard (or `@Public()` with justification)
- [ ] Money fields marked `@FinanceField()`
- [ ] DTO validation for every input
- [ ] No secrets, tokens, OTPs, or full mobiles in logs
- [ ] Errors return codes from the catalogue; no stack traces to clients
- [ ] Cross-tenant access requires consent scope
- [ ] Audit entry for mutating actions

## 14. SRS v1.0 Expanded Access Controls

- Add granular livestock identity, breeding, birth/offspring, dairy, wool, grazing, valuation, procurement, payroll, asset, accounting, entitlement and platform capabilities.
- Enforce tenant/farm/resource scope on APIs, nested resources, files, reports, exports, cache keys, jobs and sync; UI hiding is never authorization.
- Platform administrators have no default access to tenant-private operational or financial data. `SupportAccessGrant` must bind tenant, purpose, actions/fields, approver, start/expiry/revocation and tenant-visible access events.
- Payment verification, subscription activation, posted journal/period actions and support-grant approval require online server authorization and idempotency.
- Security suites include IDOR/cross-tenant tests for every new table/endpoint, worker finance exclusion, revoked-scope purge, file/export isolation and support-grant expiry.
