# KhamarPro — API Endpoint Specification

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | API v1 / Doc 1.31 (3 Jan 2027) — §22.2 and §23.1 dealer workspace and farmer side as built in B33; §9, §15 dealer credit and buy-back (API v1 / Doc 1.30 (2 Jan 2027) — §5 consents as built in B32 (API v1 / Doc 1.29 (1 Jan 2027) — §1.9, §14.5, §15.3 and §16.4 printed documents as built in B31; `incidentPdfUrl` (API v1 / Doc 1.28 (1 Jan 2027) — §16.2 batch profit and §16.3 cash book as built in B30; `breakEvenPricePerKg` in the batch KPIs (API v1 / Doc 1.27 (1 Jan 2027) — §16.1 expenses, allocation rules and supplier ledger as built in B29; cancelling a purchase (§13.2); payments to suppliers (§15.2) (API v1 / Doc 1.26 (31 Dec 2026) — §15.2 buyers, sales and payments as built in B28; `WITHDRAWAL_CONFLICT`; revenue in the KPIs; the text of `POPULATION_EXCEEDED` (API v1 / Doc 1.25 (31 Dec 2026) — §18.2 notifications, preferences and SMS usage, `POST /me/push-tokens` and `escalatedAt` as built in B27 (API v1 / Doc 1.24 (31 Dec 2026) — §18.1 alerts and thresholds as built in B26; warning `MORTALITY_HIGH` (API v1 / Doc 1.23 (30 Dec 2026) — §14.4 diseases and symptoms as built in B25; warning `NOTIFIABLE_SUSPECTED`; media purpose `SYMPTOM` (API v1 / Doc 1.22 (30 Dec 2026) — §14.3 withdrawal periods as built in B24; `withdrawalBlockedUntil` in the batch figures (API v1 / Doc 1.21 (30 Dec 2026) — §14 schedules, tasks and health records as built in B23; §8.3 `scheduleTaskCount` and `finance.healthCost` (API v1 / Doc 1.20 (30 Dec 2026) — §27 abandoned uploads and §33 the cron tick as built in B22 (API v1 / Doc 1.19 (30 Dec 2026) — §9 feed out of the stock and `negativeStockOverride`, §13.3 costing and adjustments, §8 `feedCost` and `feedDaysRemaining` as built in B21 (API v1 / Doc 1.18 (30 Dec 2026) — §13 items, purchases and stock, §16 suppliers and §8 `sourceSupplierId` as built in B20; ACCOUNTANT reads purchases but does not create them (SRS §3.2) (API v1 / Doc 1.17 (30 Dec 2026) — §10 weight samples and growth curve as built in B19; §8.3 daily gain, SGR and the FCR of fish (API v1 / Doc 1.16 (30 Dec 2026) — §9: `clientEditedAt`, a correction made offline is judged by the day it was made (API v1 / Doc 1.15 (29 Dec 2026) — §26 sync as built in B18; `PARENT_MISSING` and `TEMPORARY_UNAVAILABLE` in §2 (API v1 / Doc 1.14 (29 Dec 2026) — §27 media uploads and §9 photos of deaths as built in B17; `MEDIA_TYPE_NOT_ALLOWED` in §2 (API v1 / Doc 1.13 (28 Dec 2026) — §9.3 power outages as built in B16, with a summary endpoint (API v1 / Doc 1.12 (28 Dec 2026) — §9 daily records and late approvals as built in B15; §8.3 the start date stays on or before the first record (API v1 / Doc 1.11 (28 Dec 2026) — §8.3 batches as built in B14; §6.2 `ACTIVE` belongs to batches (API v1 / Doc 1.10 (28 Dec 2026) — §7.1 catalog as built in B13 (API v1 / Doc 1.9 (28 Dec 2026) — §6.2 farms and units as built in B12; §4 invitations check farms and take `unitIds` (API v1 / Doc 1.8 (27 Dec 2026) — §3.5 recovery-code login and the account lockout as built in B11; §4 as built in B11, with `POST /invitations/{token}/signup` for invited numbers without an account; §1.1 `X-Tenant-Id` also accepts an active access grant (API v1 / Doc 1.7 (27 Dec 2026) — §1.1 header rules as built in B10: missing or non-member `X-Tenant-Id`, `X-Device-Id` mismatch, ended sessions; §2 `TOKEN_EXPIRED`, `FORBIDDEN_ROLE`, `FORBIDDEN_FARM` notes (API v1 / Doc 1.6 (26 Dec 2026) — §2: `PROTOTYPE_TESTERS_ONLY`, `TESTER_CODE_LOCKED` and `SMS_DISABLED` are deferred with hosting and no longer in the code (`@khamarpro/shared` 0.2.0) (Doc 1.5, 26 Dec 2026: §3.1–§3.4 as built in B09: number formats, limit order and `retryAfterSec`, OTP attempt limit, signup token binding, `notCurrent` data-ownership check, cookie `kp_refresh`, refresh outcomes. No endpoint added (Doc 1.4, 26 Dec 2026: prototype mode (§1.9, §3.1a, tester codes, `/admin/prototype-testers`) is deferred with hosting and not in the code; `GET /health` no longer returns `otpMode` (§33). No other endpoint changed (Doc 1.3, 26 Dec 2026: local build, no hosting: local base URLs; hosted-only notes marked deferred; Doc 1.2, 13 Dec 2026: §2 adds NOT_FOUND, INTERNAL_ERROR, SERVICE_UNAVAILABLE)))))))))))))))))))))))))))) |
| Base URL | Now (local): `http://localhost:3000/api/v1` (Android emulator `http://10.0.2.2:3000/api/v1`, phone on the same Wi-Fi `http://<LAN IP>:3000/api/v1`) and `/api/v1` on the web origin (browser, proxied by the Next.js rewrite). Hosted prototype (deferred): `https://<api>.onrender.com/api/v1`. Launch: `https://api.khamarpro.com/api/v1` |
| Style | REST, JSON, OpenAPI 3.1 generated from NestJS decorators (NFR-MNT-05) |
| Consumers | React Native (Expo) mobile app, Next.js web portal, SMS gateway webhooks, payment gateway webhooks |
| Canonical copy | `khamarpro-backend/docs/APIEndpoint.md` |

> This file is the human-readable contract. The machine-readable contract is `GET /api/v1/openapi.json`, generated from the code. If they disagree, the code is wrong or this file is stale — fix one in the same PR.

---

## Table of Contents

1. Conventions
2. Error Model and Error Codes
3. Auth and Session
4. Me, Tenant, Users, Access Grants
5. Consents
6. Farms, Units, Leases, Ownership
7. Catalogs and Templates (read-only for tenants)
8. Batches and Stocking Lines
9. Daily Records, Power Outages, Approvals
10. Growth Sampling
11. Water Quality (R1.0)
12. Egg Production (R1.0)
13. Inventory, Purchases, Feed Mixes
14. Health: Schedules, Events, Withdrawal, Consultations
15. Sales, Buyers, Payments
16. Finance: Expenses, Suppliers, Profit, Cash Book, Workers, Loans
17. Contract Farming
18. Alerts and Notifications
19. Dashboard and Reports
20. Advisory: Weather, Market Prices, Knowledge, Calculators
21. Climate and Loss Risk
22. Dealer Workspace (dealer side)
23. Dealer Accounts (farmer side)
24. Programmes and Field Agents (R1.0)
25. Traceability and Compliance (R1.0)
26. Offline Sync
27. Media Uploads
28. Billing and Subscriptions
29. Imports and Opening Balances
30. Audit, Support, Analytics
31. Webhooks (inbound)
32. Contract-Company Portal (R1.0)
33. Super-Admin Console
34. Public Endpoints
35. Rate Limits
36. Endpoint ↔ Frame Map (most used)

---

## 1. Conventions

### 1.1 Request Headers

| Header | Required | Notes |
|---|---|---|
| `Authorization: Bearer <accessToken>` | All except public/auth | JWT, 15 min lifetime (NFR-SEC-03). Missing or invalid → `401 UNAUTHENTICATED`; expired → `401 TOKEN_EXPIRED` (refresh, §3.4). A token whose session ended (user deactivated, device revoked, refresh family revoked after reuse) is refused at once: `401 UNAUTHENTICATED` with `details: [{ "issue": "sessionEnded" }]` |
| `X-Tenant-Id: <uuid>` | All tenant-scoped calls | The active tenant. A user can belong to several tenants (e.g. their own farm and a dealer shop). Must be one of `GET /me/tenants`. Missing on a tenant-scoped call → `400 VALIDATION_FAILED` (`{ "field": "X-Tenant-Id", "issue": "required" }`); not an active membership or access grant of the caller, or a suspended/deleted tenant → `403 FORBIDDEN_ROLE` (`"issue": "notAMember"`) |
| `X-Device-Id: <uuid>` | Mobile: always; web: optional | Generated once per install; bound to the refresh token and the access token (`did`). A different value than the token's device → `401 UNAUTHENTICATED` (`"issue": "deviceMismatch"`) |
| `Idempotency-Key: <uuid>` | All `POST` that create money, stock, or population changes | Server stores key + response for 24 h. Replays return the stored response with `Idempotent-Replay: true`. Mobile uses the record's client UUID. |
| `Accept-Language: bn` \| `en` | Optional | Selects `message` language in errors and server-rendered PDFs. Default `bn`. |
| `X-App-Version: 1.0.3+45` | Mobile | Server can respond `426 UPGRADE_REQUIRED` |
| `X-Request-Id` | Optional | Echoed in responses and logs |

### 1.2 Data Types

| Type | JSON representation | Example |
|---|---|---|
| ID | UUID v7 string (clients may generate IDs offline) | `"0193b0f2-6c1e-7a4b-9d2f-3f0c9a1e2b44"` |
| Money (BDT) | decimal **string**, 2 dp | `"223400.00"` |
| Weight (kg) | decimal **string**, 3 dp | `"1920.000"` |
| Quantity / count | integer | `960` |
| Ratio / percent | decimal string | `"1.50"`, `"96.00"` |
| Farm business date | `YYYY-MM-DD` (Asia/Dhaka date) | `"2026-12-10"` |
| Timestamp | ISO 8601 UTC | `"2026-12-10T03:15:00Z"` |
| Enum | `UPPER_SNAKE_CASE` | `"BROILER"` |
| Field names | `camelCase` | `initialQty` |

Decimal strings avoid floating-point errors in money and FCR (SRS §2.5). Clients parse with a decimal library.

### 1.3 Response Envelope

Success, single resource:
```json
{ "data": { "id": "…", "name": "মদিনা খামার" } }
```

Success, list:
```json
{
  "data": [ { "id": "…" } ],
  "meta": { "nextCursor": "eyJpZCI6Ij…", "limit": 50, "total": null }
}
```

- Lists use **cursor pagination**: `?limit=50&cursor=<opaque>`. `limit` max 200. `total` is only computed when `?withTotal=true` (web tables).
- Sorting: `?sort=-recordDate,createdAt` (prefix `-` for descending). Only documented fields are sortable.
- Common filters: `farmId`, `unitId`, `batchId`, `from`, `to` (dates, inclusive), `status`, `q` (text search).

### 1.4 Status Codes

| Code | Meaning |
|---|---|
| 200 | OK |
| 201 | Created (returns the resource) |
| 202 | Accepted (async job; returns `{ data: { jobId } }`) |
| 204 | No content |
| 400 | Validation failed |
| 401 | Missing/expired token |
| 402 | Plan limit or feature locked (`PLAN_LIMIT_REACHED`, `FEATURE_LOCKED`) |
| 403 | Authenticated but not allowed (role, farm assignment, or consent scope) |
| 404 | Not found **or not visible to you** (never reveal other tenants' IDs) |
| 409 | Conflict (business rule, version, or duplicate) |
| 410 | Gone (batch closed, consent revoked) |
| 422 | Business rule violation (e.g. population exceeded) |
| 423 | Locked (subscription expired → read-only, FR-BIL-03) |
| 426 | App upgrade required |
| 429 | Rate limited |
| 5xx | Server error (`requestId` included) |

### 1.5 Versioning

- Breaking changes create `/api/v2`. v1 is supported for at least 6 months after v2 ships, because farmers update apps slowly.
- Additive changes (new optional fields, new endpoints) are non-breaking. Clients **must ignore unknown fields**.

### 1.6 Optimistic Concurrency

Mutable resources return `version` (integer). `PATCH` requests must send `If-Match: <version>` or `"version"` in the body; mismatch → `409 VERSION_CONFLICT`. Append-only resources (stock movements, ledger entries, mortality details) have no version and cannot be patched.

### 1.7 Roles Used in This Document

`OWNER`, `MANAGER`, `WORKER`, `VET`, `ACCOUNTANT`, `CONTRACT_OFFICER`, `CO_OWNER`, `DEALER_ADMIN`, `DEALER_STAFF`, `FIELD_AGENT`, `PROGRAMME_MANAGER`, `SUPPORT_AGENT`, `SUPER_ADMIN`, `EXPERT_REVIEWER`. "Farm roles" = OWNER, MANAGER. "Fin roles" = OWNER, ACCOUNTANT (+ MANAGER if `canViewFinance`). See `Backend/SecurityAndAccessControl.md` for the full matrix (SRS §3.2, §3.3).

### 1.8 Release Column

The release column records implementation sequencing only. Every retained SRS v1.0 endpoint is required before general availability; a production Release 1.0 route must not be shipped as a placeholder or `501 NOT_IMPLEMENTED`. Runtime visibility is controlled by authorization, selected farm activities and configurable entitlements.

### 1.9 Prototype Mode Differences
**Deferred with hosting, not in the code now.** The current code knows only `APP_ENV` `local`, `test` and `production`, and `GET /api/v1/health` returns `{ status, version, env, pdfRenderer, checks }`. Prototype mode (`APP_ENV=prototype`) belongs to the deferred free-tier hosting plan (`FreeTierDeployment.md`); when hosting starts it is added back and serves the same API with the differences below, and `GET /sync/status` and `GET /api/v1/health` then also return `"otpMode": "tester-codes"`. The documents row (`pdfRenderer: "client"`) already applies locally.

| Area | Prototype behaviour |
|---|---|
| Documents | Every `….pdf` endpoint has an `….html` twin returning a print-ready A4 page (`text/html`, Noto Sans Bengali web font). With `pdfRenderer: "client"` the `.pdf` path returns `501 PDF_RENDERER_DISABLED`; report jobs requested with `format: PDF` produce HTML (`downloadUrl` ends in `.html`). Web prints it; mobile converts it on the device with `expo-print` (`printToFileAsync({ html })`). **As built (B31):** the font is inside the page, which loads nothing and runs no script. Bangla unless `?lang=en`; `Accept-Language` does not count here. Access rules are those of the record. The page has a short number, `#` and the last 8 characters of the id |
| Login | `otpMode: "tester-codes"` — no SMS is sent; only invited testers can log in with their personal code (§3.1a). |
| SMS | `/billing/payment-links/sms`, SMS digests and inbound SMS webhooks are disabled (`503 SMS_DISABLED` for user-triggered calls). |
| Payments | `POST /billing/checkout` returns a sandbox or `fake` provider `redirectUrl`; no real money moves. |
| Cold start | On a free host the server may be asleep; the first request can take up to ~60 s or fail with 502/503/504 at the proxy. Locally the same happens while the API restarts. Clients retry with backoff (`SyncProtocol.md` §8). |

---

## 2. Error Model and Error Codes

```json
{
  "error": {
    "code": "POPULATION_EXCEEDED",
    "message": "সংখ্যাটি বর্তমান জীবিত সংখ্যার চেয়ে বেশি হতে পারে না।",
    "messageEn": "The number cannot exceed the current population.",
    "details": [ { "field": "mortality", "issue": "max", "limit": 953 } ],
    "requestId": "req_01J…"
  }
}
```

| Code | HTTP | When | SRS |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | DTO validation | NFR-USB-03 |
| `UNAUTHENTICATED` | 401 | No/invalid token | |
| `TOKEN_EXPIRED` | 401 | Access token expired → refresh | NFR-SEC-03 |
| `REFRESH_REUSED` | 401 | Rotated refresh token reused → all device sessions revoked | NFR-SEC-03 |
| `OTP_INVALID` / `OTP_EXPIRED` | 400 | | NFR-SEC-01 |
| `ACCOUNT_LOCKED` | 423 | 5 failed logins → 15 min lock | FR-USR-04 |
| `FORBIDDEN_ROLE` | 403 | Role lacks capability (`details: [{ "issue": "capability", "capability": "finance.view" }]`), or `X-Tenant-Id` is not the caller's tenant (`"issue": "notAMember"`) | FR-USR-02 |
| `FORBIDDEN_FARM` | 403 | Unit not assigned inside a farm the member can see. An unassigned **farm** is `404 NOT_FOUND` (§1.4, SecurityAndAccessControl §3.5) | FR-USR-02 |
| `CONSENT_REQUIRED` | 403 | Cross-tenant access with no active consent for this scope | BR-10 |
| `CONSENT_REVOKED` | 410 | Consent was revoked | AC-17 |
| `PLAN_LIMIT_REACHED` | 402 | Farms/units/batches/users limit | FR-TEN-05 |
| `FEATURE_LOCKED` | 402 | Free tier, e.g. profit report | AC-23 |
| `SUBSCRIPTION_READ_ONLY` | 423 | Expired after grace | FR-BIL-03 |
| `NOT_FOUND` | 404 | Resource or route not found, or not visible to you (§1.4) — (Doc 1.2) | |
| `VERSION_CONFLICT` | 409 | Stale `version` | |
| `DUPLICATE_CLIENT_ID` | 409 | Same ID, different payload | FR-SYN-03 |
| `POPULATION_EXCEEDED` | 422 | Mortality/cull/sale > population | BR-01, AC-05 |
| `UNIT_OCCUPIED` | 409 | Second active batch in a unit not configured for it | FR-BAT-05 |
| `BATCH_CLOSED` | 410 | Entry on closed batch past grace | FR-BAT-07, AC-13 |
| `BATCH_HAS_POPULATION` | 422 | Close attempted with population > 0 | BR-02 |
| `BACKDATE_WINDOW_EXCEEDED` | 422 | Needs manager approval | BR-05 |
| `INSUFFICIENT_STOCK` | 422 | Consumption > stock and no override | BR-03 |
| `WITHDRAWAL_PERIOD_ACTIVE` | 422 | Sale within approved withdrawal period, no override | BR-04, AC-06 |
| `WITHDRAWAL_NOT_VERIFIED` | 200 + warning | Product not expert-approved; sale allowed with confirmation | FR-HLT-18, AC-24 |
| `SHARES_NOT_100` | 422 | Ownership shares ≠ 100% | §7.3 |
| `LEDGER_ENTRY_IMMUTABLE` | 409 | Attempt to edit/delete dealer ledger entry | BR-11 |
| `PRICE_INSUFFICIENT_REPORTS` | 200 (empty) | Fewer than 3 reports, no verified source | BR-14, AC-20 |
| `MEDIA_TYPE_NOT_ALLOWED` | 400 | An upload of a type that is not allowed, or whose content is not what was announced, unreadable or too long (§27) | NFR-SEC-09 |
| `PARENT_MISSING` | 409 | Sync op whose parent or record has not arrived; send it again later (§26) | FR-SYN-03 |
| `TEMPORARY_UNAVAILABLE` | 503 | The sync cannot do it at the moment; send it again later (§26) | FR-SYN-03 |
| `UPGRADE_REQUIRED` | 426 | App too old | |
| `RATE_LIMITED` | 429 | | NFR-SEC-06 |
| `INTERNAL_ERROR` | 500 | Unexpected server error; the response carries `requestId` and no internal detail — (Doc 1.2) | |
| `NOT_IMPLEMENTED` | 501 | Later-release stub | |
| `SERVICE_UNAVAILABLE` | 503 | `/health` or `/ready` when the database or Redis check fails; `details` names the failed check — (Doc 1.2) | |
| `PDF_RENDERER_DISABLED` | 501 | Prototype: use the `.html` twin of this document | §1.9 |
| `PROTOTYPE_TESTERS_ONLY` | 403 | Prototype: number is not an invited tester. Deferred with hosting; not in the code | §3.1a |
| `TESTER_CODE_LOCKED` | 423 | Prototype: 5 wrong tester-code attempts; retry after 15 min. Deferred with hosting; not in the code | §3.1a |
| `SMS_DISABLED` | 503 | Prototype: SMS features are off. Deferred with hosting; not in the code | §1.9 |

**Warnings.** Some successful writes carry non-blocking warnings:
```json
{ "data": { … }, "warnings": [ { "code": "LATE_ENTRY", "message": "…" } ] }
```
Warning codes: `LATE_ENTRY`, `MORTALITY_HIGH`, `FEED_DEVIATION`, `WITHDRAWAL_NOT_VERIFIED`, `NEGATIVE_STOCK_OVERRIDE`, `NOTIFIABLE_SUSPECTED`, `CONFLICT_FLAGGED`.

---

## 3. Auth and Session

| Method | Path | Purpose | Auth | Release | SRS / Frame |
|---|---|---|---|---|---|
| POST | `/auth/otp/request` | Send SMS OTP | Public | MVP | FR-TEN-01, FR-USR-01 / M-03, W-01 |
| POST | `/auth/otp/voice` | Voice-call OTP fallback | Public | MVP | FR-USR-08 / M-117 |
| POST | `/auth/otp/verify` | Verify OTP → tokens, or `signupToken` for new numbers | Public | MVP | M-04 |
| POST | `/auth/signup` | Create user + tenant + accept data-ownership statement | `signupToken` | MVP | FR-TEN-01,08 / M-08, M-115 |
| POST | `/auth/login/password` | Mobile + password login | Public | MVP | FR-USR-01 / W-01 |
| POST | `/auth/recovery-code/redeem` | Log in with an owner-issued or dealer/agent-assisted one-time code | Public | MVP | FR-USR-08 / M-117 |
| POST | `/auth/refresh` | Rotate refresh token | Refresh token | MVP | NFR-SEC-03 |
| POST | `/auth/logout` | Revoke this device's refresh token | User | MVP | |
| POST | `/auth/password` | Set/change password | User | MVP | M-05, W-02 |
| POST | `/auth/password/reset` | Reset with OTP | Public | MVP | W-02 |

### 3.1 `POST /auth/otp/request`
```json
// Request
{ "mobile": "+8801712345678", "purpose": "LOGIN" }   // purpose: LOGIN | SIGNUP | RESET
// 200
{ "data": { "otpRequestId": "…", "expiresInSec": 300, "resendAfterSec": 60, "channel": "SMS" } }
```
Rate limit: 3/number/10 min, 10/IP/hour. OTP 6 digits, hashed at rest, expires in 300 s.

- `mobile` accepts `+8801XXXXXXXXX`, `8801XXXXXXXXX` and `01XXXXXXXXX` (spaces and dashes ignored) and is stored as E.164; anything else is `400 VALIDATION_FAILED` with `details: [{ "field": "mobile", "issue": "isBdMobile" }]`.
- Limits are checked in this order: one OTP per number every 60 s, 3 per number per 10 min, 10 per IP per hour. A refusal is `429 RATE_LIMITED` with `details: [{ "issue": "retryAfter", "retryAfterSec": n }]`.
- The answer is the same for a known and an unknown number (no account enumeration). `purpose` is recorded; `RESET` OTPs are only usable by `/auth/password/reset` (B11).

### 3.1a Prototype: tester codes (`otpMode: "tester-codes"`) — deferred with hosting
Not in the code now; locally the OTP comes from the fake SMS provider (§3.1, `Backend/EnvironmentAndDeployment.md` §1.2).

- `POST /auth/otp/request` behaves the same but sends nothing and returns `"channel": "TESTER_CODE"`. For a number that is not an invited tester it returns `403 PROTOTYPE_TESTERS_ONLY`.
- `POST /auth/otp/verify` accepts the tester's personal 6-digit code (set by a super admin, §33) in `code`. Wrong codes count toward a lockout of 5 attempts / 15 min (`423 TESTER_CODE_LOCKED`).
- Apps show "আপনার পরীক্ষক কোড দিন" ("Enter your tester code") instead of "SMS-এ পাঠানো কোড দিন" when `channel` is `TESTER_CODE`, and hide "Resend" and "Call me" (voice OTP).
- Owner-issued recovery codes (§3, `/auth/recovery-code/redeem`) work unchanged.

### 3.2 `POST /auth/otp/verify`
```json
// Request
{ "otpRequestId": "…", "code": "482913", "deviceId": "…", "deviceName": "Symphony Z60" }
// 200 — existing user
{
  "data": {
    "accessToken": "eyJ…", "accessExpiresIn": 900,
    "refreshToken": "rt_…", "refreshExpiresIn": 2592000,
    "user": { "id": "…", "name": "রহিম উদ্দিন", "language": "bn" },
    "tenants": [ { "id": "…", "type": "FARM", "name": "মদিনা খামার", "role": "OWNER" } ]
  }
}
// 200 — new number
{ "data": { "signupToken": "st_…", "isNewUser": true } }
```
Web: the refresh token is set as an `HttpOnly; Secure; SameSite=Strict` cookie `kp_refresh` scoped to `/api/v1/auth` instead of being returned in the body (send `X-Client: web`).

- An OTP is used at most once. After 5 wrong codes it is spent: even the right code then returns `400 OTP_INVALID` (request a new one). Past 300 s it returns `400 OTP_EXPIRED`.
- `deviceId` is the client's device UUID (`X-Device-Id`); the session and its refresh tokens are bound to it.
- `signupToken` lives 15 minutes, is bound to the verified number and the `deviceId`, and works for one signup.
- A blocked user gets `423 ACCOUNT_LOCKED` (FR-USR-04; the counting of failed logins comes with B11).

### 3.3 `POST /auth/signup`
```json
{
  "signupToken": "st_…",
  "name": "রহিম উদ্দিন",
  "language": "bn",
  "numerals": "BN",                      // BN | LATN
  "tenantType": "FARM",                  // FARM | DEALER | PROGRAMME
  "tenantName": "মদিনা খামার",
  "acceptedDataOwnershipVersion": "2026-12-01",
  "partnerCode": "DLR-SELIM-01"          // optional (FR-BIL-05)
}
```
Returns tokens as in 3.2 (`201`). `acceptedDataOwnershipVersion` is mandatory (FR-TEN-08) and must equal the current statement version, otherwise `400 VALIDATION_FAILED` with `details: [{ "field": "acceptedDataOwnershipVersion", "issue": "notCurrent", "current": "2026-12-01" }]`; the accepted version is stored on the tenant. The founder becomes `OWNER` (FARM), `DEALER_ADMIN` (DEALER) or `PROGRAMME_MANAGER` (PROGRAMME). An expired, reused or wrong-device `signupToken` is `401 UNAUTHENTICATED`. `partnerCode` is accepted but not stored until plans and partner codes exist (B37).

### 3.4 `POST /auth/refresh`
```json
{ "refreshToken": "rt_…", "deviceId": "…" }
```
Returns a new pair. The old refresh token is invalid. Reuse of an old token revokes every session of that device (`REFRESH_REUSED`). A token presented with another `deviceId`, an expired or revoked token, or no token at all is `401 UNAUTHENTICATED` (and leaves the session intact). Web sends no `refreshToken`: the `kp_refresh` cookie is read instead and the new token is set the same way.

### 3.5 `POST /auth/recovery-code/redeem`
```json
{ "mobile": "+8801712345678", "code": "K7QM-3XPA", "deviceId": "…", "deviceName": "Walton" }
```
Returns tokens as §3.2 (web: the `kp_refresh` cookie). The code is the one the owner issued with `POST /users/{userId}/recovery-codes` (§4): 8 characters (case, spaces and dashes are ignored), valid 10 minutes, single use; a newer code replaces the member's older unused ones. A wrong, used or expired code and an unknown number all answer `400 OTP_INVALID`. 10 attempts per IP per 15 min (`429 RATE_LIMITED`, `retryAfterSec`). As built in B11: owner-issued codes only; dealer/agent-assisted codes come with the consent module, and `/auth/otp/voice` with the voice provider at launch (the `VoiceOtpPort` interface and a fake adapter exist).

**Account lockout (FR-USR-04), as built in B11.** Wrong OTP codes (§3.2) and wrong recovery codes for a registered number count together. The 5th failure in a row answers `423 ACCOUNT_LOCKED` with `details: [{ "issue": "lockedUntil", "until": "…" }]` and locks the account for 15 minutes; while locked, codes are refused without being checked or counted, and the OTP stays unused. A successful login resets the count. Password login (`/auth/login/password`, later) uses the same counter.

---

## 4. Me, Tenant, Users, Access Grants

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/me` | Profile, preferences | Any | MVP | W-03 |
| PATCH | `/me` | Update name, language, numerals, high-contrast, quiet hours | Any | MVP | FR-TEN-07 / M-21, W-03 |
| GET | `/me/tenants` | Tenants + role + farm assignments | Any | MVP | M-116 |
| GET | `/me/permissions` | Effective capabilities for the active tenant (drives UI) | Any | MVP | W-14 |
| GET | `/me/devices` | My devices | Any | MVP | |
| DELETE | `/me/devices/{deviceId}` | Sign out a device | Any | MVP | |
| POST | `/me/push-tokens` | Register FCM token `{ token, platform }` | Any | MVP | FR-NOT-01 |
| GET | `/tenant` | Active tenant details, plan, limits, usage | OWNER | MVP | W-62 |
| PATCH | `/tenant` | Name, costing method (`WAVG`/`FIFO`), backdate window, settings | OWNER | MVP | FR-INV-08, FR-DLY-07 |
| POST | `/tenant/export` | Full data export (CSV zip + PDFs) → job | OWNER | MVP | FR-TEN-06 / W-67 |
| POST | `/tenant/deletion-request` | Request deletion (grace period 30 days) | OWNER | MVP | FR-TEN-06 |
| DELETE | `/tenant/deletion-request` | Cancel deletion | OWNER | MVP | |
| GET | `/users` | Team members | OWNER, MANAGER | MVP | M-30, W-12 |
| POST | `/users/invitations` | Invite by mobile `{ mobile, role, farmIds[], unitIds[], canViewFinance }` | OWNER | MVP | FR-USR-03 / M-14 |
| POST | `/invitations/{token}/accept` | Accept invitation | Invitee | MVP | |
| POST | `/invitations/{token}/signup` | Invited number without an account: `{ signupToken, name, language, numerals }` → create the user, join, tokens | `signupToken` | MVP | FR-USR-03 / W-12 |
| PATCH | `/users/{userId}` | Change role / assignments | OWNER | MVP | |
| POST | `/users/{userId}/deactivate` | Deactivate (history kept) | OWNER | MVP | FR-USR-05 |
| POST | `/users/{userId}/reactivate` | | OWNER | MVP | |
| DELETE | `/users/{userId}/devices/{deviceId}` | Revoke a device | OWNER | MVP | FR-USR-05 |
| POST | `/users/{userId}/recovery-codes` | Owner issues one-time login code (10 min) | OWNER | MVP | FR-USR-08 |
| GET | `/access-grants` | Time-limited consultant grants | OWNER | MVP | W-13 |
| POST | `/access-grants` | `{ mobile, role: "VET", farmIds[], expiresAt }` | OWNER | MVP | FR-USR-06 / M-15 |
| DELETE | `/access-grants/{id}` | Revoke | OWNER | MVP | |

As built (B11):
- **`/me`.** `GET` → `{ id, mobile, name, language, numerals, highContrast, quietHours }`. `PATCH` changes any of `name`, `language` (`bn`/`en`), `numerals` (`BN`/`LATN`), `highContrast`, `quietHours` (`{ start, end }`, `HH:mm` Asia/Dhaka; `null` turns them off).
- **`GET /me/tenants`** → `[{ id, type, name, status, role, access, canViewFinance, farms, expiresAt }]`: memberships first (`access: "MEMBER"`), then live consultant grants (`"GRANT"`, with `expiresAt`). `farms` is `null` for every farm (OWNER), else `[{ farmId, unitIds }]` (`unitIds: null` = the whole farm).
- **`GET /me/permissions`** needs `X-Tenant-Id` → `{ tenantId, role, capabilities[], farms }`.
- **`/me/devices`.** `GET` → `[{ id, name, platform, appVersion, lastSeenAt, revokedAt, current }]`. `DELETE` revokes the device and every session on it at once (`204`; `404` if it is not the caller's).
- **`GET /users`** (capability `user.view`: OWNER, MANAGER) → members, then pending invitations: `[{ userId, invitationId, name, mobile, role, canViewFinance, status, farms, joinedAt, expiresAt }]`, `status` `ACTIVE`, `DEACTIVATED` or `INVITED`. Not paginated (a team is small).
- **`POST /users/invitations`.** Roles `MANAGER`, `WORKER`, `VET`, `ACCOUNTANT`, `CONTRACT_OFFICER` (never OWNER or a platform role). `canViewFinance` only for MANAGER (`managerOnly`). `farmIds` must be farms of the tenant (`{ "field": "farmIds", "issue": "notFound", "ids": [] }`). `unitIds` (optional) limits a farm of `farmIds` to those units; a farm without any opens whole; a unit outside `farmIds` is `notInFarms` (B12). A farm or unit deleted before the invitation is accepted is left out. `400 VALIDATION_FAILED` with `{ "field": "mobile", "issue": "alreadyMember" }` (active member) or `"alreadyInvited"` (pending invitation); `429 RATE_LIMITED` (`invitationsPerDay`, limit 20). The SMS (Bangla and English) carries `{WEB_APP_URL}/invite/{token}`, valid 7 days; the token is never in a response or a log.
- **`POST /invitations/{token}/accept`** (signed in, no `X-Tenant-Id`) → `{ id, type, name, role }` of the tenant to switch to. The caller's number must be the invited one: an unknown token or another number's link is `404`; a used or expired link is `400` `{ "field": "token", "issue": "used" | "expired" }`. A deactivated member who is invited again comes back with the new role and farms.
- **`POST /invitations/{token}/signup`** (public) for an invited number without an account: verify the OTP (§3.2) for the signup token, then this creates only the user (no tenant, no data-ownership statement) and the membership, and returns tokens as `/auth/signup`. Same errors as accept; nothing is created when it fails.
- **Deactivate / reactivate** → the member row. Not yourself (`{ "field": "userId", "issue": "self" }`) and not an OWNER (`isOwner`). The member keeps their account, history and other tenants; access to this tenant ends on their next request.
- **`DELETE /users/{userId}/devices/{deviceId}`** → `204`.
- **`POST /users/{userId}/recovery-codes`** → `201 { code, expiresAt, expiresInSec: 600 }` for an active member other than yourself; the code is shown once (§3.5).
- **`/access-grants`.** `GET` → `[{ id, granteeUserId, name, mobile, role, farmIds, expiresAt, revokedAt, status, createdAt }]`, `status` `ACTIVE`, `EXPIRING_SOON` (last 24 h), `EXPIRED` or `REVOKED`. `POST`: the consultant needs an account (`noAccount`) and must not be a member (`alreadyMember`); one live grant per person (`alreadyGranted`); `expiresAt` in the future and at most 90 days ahead (`notInFuture`, `tooLong`, `maxDays: 90`). `DELETE` → `204`. The grantee picks the tenant with `X-Tenant-Id` like a member; grants see whole farms and never money; revocation and expiry take effect on the next request.
- A path id that is not a UUID is `404`, like an id of another tenant.
- **`POST /me/push-tokens`** (B27) `{ token, platform: ANDROID|WEB }` → `204`: this device gets push messages from now on. Send it after every login and whenever Firebase gives a new token. A token belongs to the device that sent it last. Signing the device out ends the messages.
- Not in B11: `PATCH /users/{userId}` and the `/tenant` endpoints (later steps).

---

## 5. Consents

Cross-tenant access (dealer, programme, contract company, support) only through consent (SRS §10.5, BR-10). Scopes:

| Scope key | Grants read of… |
|---|---|
| `BATCH_STATUS` | Batches, age, population, expected harvest date |
| `MORTALITY` | Daily mortality and mortality % |
| `ALERTS` | Open alerts |
| `DAILY_RECORDS` | Full daily records |
| `HEALTH` | Health events, schedule |
| `PROFIT` | Batch profit summary (off by default) |
| `LEDGER_SELF` | The grantee's own ledger with the farmer (always on for dealers) |
| `RECORD_ON_BEHALF` | Write daily records/sampling as agent entries (field agents) |
| `SUPPORT_SCREENS` | Time-limited read for support (FR-USR-09) |

| Method | Path | Purpose | Roles | Release | Frame |
|---|---|---|---|---|---|
| GET | `/consent-requests` | Incoming requests (pending) | OWNER | MVP | M-118 |
| POST | `/consent-requests/{id}/accept` | Accept `{ scopes[]?, farmIds[]? }`; without a body exactly what was asked | OWNER | MVP | M-118 |
| POST | `/consent-requests/{id}/decline` | | OWNER | MVP | |
| GET | `/consents` | Active and revoked consents | OWNER | MVP | M-119, W-74 |
| PATCH | `/consents/{id}` | Change `{ scopes[]?, farmIds[]? \| null }` with `If-Match` or `version` | OWNER | MVP | X-16 |
| POST | `/consents/{id}/revoke` | Revoke (effective ≤ 5 min; devices drop data on next sync) | OWNER | MVP | NFR-SEC-10, AC-17 |
| POST | `/support-access` | Grant support `{ minutes: 60 }` | OWNER | MVP | FR-USR-09 |

**As built (B32).** All routes need `consent.manage` (OWNER). `/support-access` comes with B42.

- **Asking** has no route of its own: the dealer, programme and contract modules ask through `ConsentRequestsService` (first `POST /dealer/links`, B33). One open question per partner and farm (`alreadyRequested`), none while the farm shares (`alreadyShared`).
- **A request** has `requesterName`, `requesterType`, `requestedScopes`, `availableScopes`, `message`. The owner may choose any of `availableScopes`, also ones that were not asked for (M-118). An answer is final: a second one is `400 alreadyDecided`.
- **Who can be given what:** a dealer everything except `RECORD_ON_BEHALF` and `SUPPORT_SCREENS`, and always `LEDGER_SELF`; a programme the farm records and `RECORD_ON_BEHALF`; a contract company the farm records. Farm records are `BATCH_STATUS`, `MORTALITY`, `ALERTS`, `DAILY_RECORDS`, `HEALTH`. Others are `400 notShareable`.
- **A consent** has `granteeName`, `granteeType`, `scopes`, `availableScopes`, `farmIds` (`null` = every farm, also later ones), `status` (`ACTIVE`, `EXPIRED`, `REVOKED`), `method`, `grantedAt`, `expiresAt`, `revokedAt`, `version`. The list has no pages. Vets are not in it: they have `/access-grants` (§4).
- **Revoking** counts from the next request of the partner. Revoking again changes nothing; a consent that has ended stays ended (`PATCH` → `410 CONSENT_REVOKED`), and sharing again starts with a new request.
- **The partner** gets `410 CONSENT_REVOKED` after a revocation. Without a consent, for a scope or farm that is not shared, and for a farm that does not exist, the answer is the same `403 CONSENT_REQUIRED`.

---

## 6. Farms, Units, Leases, Ownership

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/farms` | List farms (assigned only) | Any farm user | MVP | M-24, W-08 |
| POST | `/farms` | Create farm | OWNER | MVP | FR-FRM-01 / M-09 |
| GET | `/farms/{farmId}` | Detail | Assigned | MVP | M-25, W-09 |
| PATCH | `/farms/{farmId}` | Update (incl. `powerBackup`, registrations) | OWNER, MANAGER | MVP | FR-FRM-11,12 |
| DELETE | `/farms/{farmId}` | Soft delete (no active batches) | OWNER | MVP | §7.3 |
| GET | `/farms/{farmId}/units` | Units | Assigned | MVP | M-26, W-10 |
| POST | `/farms/{farmId}/units` | Create shed/pond/gher | OWNER, MANAGER | MVP | FR-FRM-02 / M-10 |
| GET | `/units/{unitId}` | Detail incl. status, last cycle | Assigned | MVP | M-27 |
| PATCH | `/units/{unitId}` | Update | OWNER, MANAGER | MVP | |
| POST | `/units/{unitId}/status` | `{ status: "CLEANING", note }` | OWNER, MANAGER | MVP | FR-FRM-05 |
| GET/POST | `/units/{unitId}/preparations` | Preparation checklist with photos | Farm roles, WORKER(C) | R1.0 | FR-FRM-06 / M-28 |
| GET/POST | `/farms/{farmId}/biosecurity-logs` | Visitor, footbath, vehicle | Farm roles, WORKER(C) | R1.0 | FR-FRM-07 / M-29 |
| GET/POST | `/units/{unitId}/leases` | Leases | OWNER | R1.0 | FR-FRM-08 / M-130 |
| PATCH/DELETE | `/leases/{leaseId}` | | OWNER | R1.0 | |
| GET/PUT | `/ownerships?farmId=` or `?unitId=` | Replace partner list (shares must total 100) | OWNER | R1.0 | FR-FRM-09 / M-131 |
| POST | `/units/{unitId}/links` | Link integrated units (duck-over-pond) | OWNER | R1.0 | FR-FRM-10 |

### 6.1 `POST /farms/{farmId}/units`
```json
{
  "id": "0193…",                  // optional client UUID
  "name": "শেড ১",
  "type": "SHED",                 // SHED | POND | GHER
  "capacity": 1200,               // birds or fish
  "area": { "value": "1200", "unit": "SQFT" },   // DECIMAL | BIGHA | SQFT | SQM
  "depthM": null,
  "waterSource": null,
  "allowMultipleActiveBatches": false
}
```
Response includes `areaSqm` (normalised, FR-FRM-03).

### 6.2 As built (B12)
- **Farm** → `{ id, name, type, district, upazila, unionName, address, geo, registrations, powerBackup, contactMobile, status, version, createdAt, updatedAt }`. Required: `name`, `type` (`POULTRY`, `FISH`, `MIXED`), `district`, `upazila`. `geo` is `{ lat, lng }` as decimal strings; `registrations` is `[{ authority: "DLS" | "DOF", number, expiresOn }]` and is replaced as a whole; `powerBackup` is `{ type: "GENERATOR" | "IPS" | "SOLAR" | "NONE", capacityKva }`.
- **Unit** → `{ id, farmId, name, type, capacity, area, areaSqm, depthM, waterSource, status, allowMultipleActiveBatches, lastCycleEnd, version, createdAt, updatedAt }`. `area` is required and also takes `HECTARE`; `capacity` is required for a `SHED` (`requiredForShed`) and optional for a pond or gher. `BIGHA` uses `tenant.settings.bighaDecimals` (default 33) at the time of entry; a later change does not recalculate stored areas.
- **Lists** use `limit` and `cursor`, oldest first; units also take `?status=`. `sort`, `q` and `withTotal` are not supported here yet.
- **Who sees what.** `farm.view` for every farm role. An unassigned farm, and any unit in it, is `404`; an unassigned unit of a farm the member sees is `403 FORBIDDEN_FARM`, and the unit list leaves it out. `POST /farms` needs `farm.create` and `DELETE` needs `farm.delete` (OWNER). A manager limited to some units cannot add units to that farm (`403 FORBIDDEN_FARM`).
- **Client ids.** `POST` with an `id` creates once: the same content again answers `201` with the first row; other content, a deleted row or an id that is taken elsewhere is `409 DUPLICATE_CLIENT_ID`.
- **`PATCH`** needs the version (§1.6), else `400` `{ "field": "version", "issue": "required" }`; a stale one is `409 VERSION_CONFLICT` with `current`. Fields left out stay, `null` clears an optional one, and a change that changes nothing keeps the version.
- **`POST /units/{unitId}/status`** `{ status, note? }`. The cycle is EMPTY → PREPARING → ACTIVE → CLEANING → RESTING (W-10). Idle statuses (all but `ACTIVE`) change freely; `ACTIVE` cannot be set or left here since B14: placing a batch sets it, and closing the last batch of the unit moves it to `CLEANING` and sets `lastCycleEnd` to the Dhaka date. Anything else is `400` `{ "field": "status", "issue": "transition", "from", "allowed" }`. The current status again changes nothing.
- **`DELETE /farms/{farmId}`** → `204`: soft delete of the farm and its units; members' assignments to it end. While a batch runs in a unit (it is `ACTIVE`): `400` `{ "field": "farmId", "issue": "hasActiveUnits", "unitIds" }`.
- Not in B12: `PLAN_LIMIT_REACHED` (billing), livestock unit types and farm activities (§37, FR-FRM-02, FR-FRM-13), and the R1.0 rows of the table above.

---

## 7. Catalogs and Templates (read-only for tenants)

| Method | Path | Purpose | Release |
|---|---|---|---|
| GET | `/catalog/species` | Species + breeds (`?category=POULTRY`) | MVP |
| GET | `/catalog/templates?speciesId=&breedId=` | Active template versions | MVP |
| GET | `/catalog/templates/{templateId}` | Curves, schedule, thresholds, feed phases | MVP |
| GET | `/catalog/symptoms?speciesCategory=` | Illustrated symptom list (with image URLs) | MVP |
| GET | `/catalog/mortality-causes` | | MVP |
| GET | `/catalog/products?q=&type=VACCINE` | Drug/vaccine DB incl. `withdrawalDays`, `withdrawalVerified` | MVP |
| GET | `/catalog/units` | Unit conversion table (decimal, bigha, maund, seer, hali, bag) | MVP |
| GET | `/catalog/restricted-substances` | Fish Feed & Animal Feed Act list | R1.0 |
| GET | `/catalog/alert-defaults` | Default thresholds per species | MVP |
| GET | `/catalog/version` | ETag/version of all catalogs (mobile caches) | MVP |

All catalog endpoints support `ETag` / `If-None-Match` → `304`.

### 7.1 As built (B13)
- **Access.** Any signed-in user; no `X-Tenant-Id`. Lists are complete, not paged: clients keep them until the version changes.
- **`GET /catalog/version`** → `{ version }`, such as `2026-12-28.4` (Dhaka date and a counter). It moves with every committed catalog change. The `ETag` of every catalog response is built from it, so a change to any table makes all of them fetch again.
- **`/catalog/species`** → `[{ id, code, category, group, nameBn, nameEn, breeds: [{ id, name, supplierHint }] }]`. `group` is `POULTRY` or `FISH` (shrimp included). `?category=` takes a group or a category (`BROILER`, …).
- **`/catalog/templates`** → `[{ id, speciesId, breedId, name, version, status, effectiveFrom, source }]`, only templates with an active version. `speciesId` and `breedId` are UUIDs. With `breedId`, templates of that breed come first, then those for every breed of its species (`breedId: null`).
- **`/catalog/templates/{templateId}`** adds `curves` `[{ day, weightG, feedGPerDay, cumFcr }]`, `schedule` `[{ code, type, fromDay, toDay, repeatEveryDays, nameBn, nameEn, note }]` (`type`: `VACCINATION`, `TREATMENT`, `SAMPLING`, `CHECK`), `thresholds` (alert params by alert type that replace the platform defaults) and `feedPhases` `[{ code, fromDay, toDay, nameBn, nameEn }]`. An empty `curves` means no targets yet. `404` when no version is active.
- **Template `status`.** Anything but `APPROVED` has not been reviewed by an expert, and clients must say so. The local seed offers `DRAFT` placeholders.
- **`/catalog/symptoms`** → `[{ id, speciesGroup, code, nameBn, nameEn, imageUrl, severity, notifiable }]`; `?speciesCategory=` takes a group, or a category for its group.
- **`/catalog/products`** → `[{ id, type, name, generic, withdrawalDays, withdrawalVerified, restricted }]`. `withdrawalDays: null` means unknown, never zero (FR-HLT-18). `type` is an `ItemCategory`; `q` searches the name and generic name.
- **`/catalog/units`** → `[{ fromUnit, toUnit, factor, region }]` (1 `fromUnit` = `factor` `toUnit`). A bag has no row: its size belongs to the item (`packSizeKg`). The tenant's own bigha (`settings.bighaDecimals`) wins over the general one.
- **`/catalog/alert-defaults`** → `[{ type, speciesGroup, params, severity, dedupeHours }]`; `speciesGroup: null` means every species.
- Not in B13: `/catalog/restricted-substances` (R1.0) and the admin editors (§33).

---

## 8. Batches and Stocking Lines

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/batches?farmId=&status=ACTIVE&species=` | List | Assigned | MVP | M-31, W-15 |
| POST | `/batches` | Create (copies template; generates schedule) | OWNER, MANAGER | MVP | FR-BAT-01,02,10 / M-33, W-17 |
| GET | `/batches/{batchId}` | Detail | Assigned | MVP | M-32, W-16 |
| PATCH | `/batches/{batchId}` | Edit metadata | OWNER, MANAGER | MVP | M-34 |
| GET | `/batches/{batchId}/kpis` | Population, mortality %, feed, FCR, avg weight, EPEF/SGR, cost to date*, projected profit* (*fin roles) | Assigned | MVP | FR-BAT-08 |
| GET | `/batches/{batchId}/timeline` | Chronological events | Assigned | MVP | M-37 |
| POST | `/batches/{batchId}/close` | Close (population must be 0) | OWNER (A), MANAGER | MVP | FR-BAT-07, BR-02 / M-35 |
| POST | `/batches/{batchId}/adjustments` | Authorized post-close adjustment with reason | OWNER | MVP | AC-13 |
| GET | `/batches/{batchId}/template-update` | Pending template version diff | OWNER | MVP | BR-06 |
| POST | `/batches/{batchId}/template-update/accept` | Apply new template version | OWNER | MVP | BR-06 |
| POST | `/batches/{batchId}/transfer` | Move all/part to another unit | OWNER, MANAGER | R1.0 | FR-BAT-06 / M-36 |
| POST | `/batches/{batchId}/split` | Grade and split | OWNER, MANAGER | R1.0 | FR-BAT-06 |
| GET | `/batches/{batchId}/comparison?with=template,previous` | vs template & past batches | Assigned | R1.0 | FR-BAT-11 / M-38, W-19 |
| GET/POST | `/batches/{batchId}/phases` | Layer phases | Farm roles | R1.0 | FR-BAT-09 / M-39 |
| GET | `/batches/{batchId}/stocking-lines` | Polyculture lines | Assigned | R1.0 | FR-BAT-12 / M-126 |
| POST | `/batches/{batchId}/stocking-lines` | Add line / restock | Farm roles | R1.0 | FR-BAT-13 / M-128 |

### 8.1 `POST /batches`
```json
{
  "id": "0193…",
  "farmId": "…",
  "unitId": "…",
  "speciesId": "BROILER",
  "breedId": "…",
  "templateId": "…",                  // optional; default = active template for breed
  "startDate": "2026-12-01",
  "initialQty": 1000,
  "initialAvgWeightKg": "0.042",
  "unitCost": "40.00",
  "extraCosts": [ { "category": "TRANSPORT", "amount": "800.00" } ],
  "sourceSupplierId": "…",
  "supplierBatchRef": "HATCH-2611-A",
  "fundingType": "DEALER_CREDIT",     // CASH | DEALER_CREDIT | CONTRACT
  "dealerLinkId": "…",                // required if DEALER_CREDIT (FR-BAT-14)
  "cultureMode": "SINGLE_CYCLE"       // SINGLE_CYCLE | ROLLING (fish, R1.0)
}
```
`201` response:
```json
{
  "data": {
    "id": "0193…", "code": "BR-2612-01", "status": "ACTIVE", "ageDays": 0, "stage": "BROODING",
    "population": 1000, "templateVersion": 7,
    "scheduleTaskCount": 9,
    "planCharge": { "required": true, "planType": "PER_BATCH", "status": "PENDING_PAYMENT" }
  }
}
```
Errors: `UNIT_OCCUPIED`, `PLAN_LIMIT_REACHED`.

### 8.2 `GET /batches/{batchId}/kpis`
```json
{
  "data": {
    "asOf": "2026-12-18", "ageDays": 18, "stage": "GROWING",
    "population": 953, "cumMortality": 45, "cumCulls": 2, "soldUnits": 0,
    "mortalityPct": "4.70", "livabilityPct": "95.30",
    "cumFeedKg": "1150.000", "latestAvgWeightKg": "0.820", "targetAvgWeightKg": "0.850",
    "fcr": "1.12", "fcrTarget": "1.10", "epef": null,
    "feedDaysRemaining": "4.2",
    "finance": { "costToDate": "112540.00", "projectedProfit": "28400.00", "breakEvenPricePerKg": "118.20" }
  }
}
```
`finance` is omitted for roles without finance permission (NFR-SEC-04, AC-12).

### 8.3 As built (B14)
- **Batch** → `{ id, code, name, farmId, unitId, speciesId, breedId, status, cultureMode, fundingType, startDate, ageDays, stage, population, initialQty, initialAvgWeightKg, sourceSupplierId, supplierBatchRef, notes, templateVersion, closedAt, closeGraceUntil, version, createdAt, updatedAt }`, plus `unitCost`, `extraCosts` and `placementCost` with `finance.view` only. One batch (not the list) also has `template`, the copy made at creation.
- **`POST /batches`** needs `farmId`, `unitId`, `speciesId`, `startDate` (not in the future), `initialQty` and `unitCost`. `speciesId`, `breedId` and `templateId` are catalog UUIDs, not codes. Without `templateId` the template in use for the breed is copied, else the one for every breed of the species; a species without a template gets a batch with `template: null`. The code is the first two letters of the species code, the month of placement and a running number per tenant (`BR-2612-01`).
- **Unit.** It must be `EMPTY` or `PREPARING`, else `400` `{ "field": "unitId", "issue": "unitNotReady", "status" }`. A second batch in a unit that takes one is `409 UNIT_OCCUPIED` with `batchIds`.
- **Client ids** and **versions** work as in §6.2, also for adjustments.
- **List** uses `limit` and `cursor`, oldest first, with `farmId`, `status` and `species` (a species id). It holds only batches of the member's farms and units; another farm in `farmId` is `404` (an owner of another tenant gets an empty list).
- **`PATCH`** `{ name, breedId, sourceSupplierId, supplierBatchRef, notes }` by OWNER and MANAGER. `startDate`, `initialQty`, `initialAvgWeightKg`, `unitCost` and `extraCosts` need `batch.correct_placement` (OWNER) and a `reason` (M-34); the old and new values are logged. The template copy and the code stay (BR-06).
- **`GET …/kpis`** also has `lostUnits` and `biomassKg`. What is not known yet is `null`, never zero: `latestAvgWeightKg`, `fcr` and `biomassKg` before the first weight, `epef` before a poultry batch is closed with sales, `breakEvenPricePerKg` before something was weighed or sold. `projectedProfit` stays `null` until market prices exist; ask `GET …/profit?pricePerKg=` (§16.2). **B30:** `breakEvenPricePerKg` is `costToDate` per kg sold and standing. **B21:** `costToDate` is the placement cost and the feed that came out of the stock (`finance.feedCost`); `placementCost` of the batch does not change with it. `feedDaysRemaining` is for all batches of the farm together, because they eat from the same store; `null` for a closed batch, without feed in stock or when nothing was eaten. **B19:** also `latestSampleDate`, `dailyGainG` and, for fish, `sgr`; the last two run from placement to the newest sample and need `initialAvgWeightKg`. The FCR of fish counts the weight gained and needs it too. The FCR counts all feed to date but the newest weight, so it rises between weighings: show `latestSampleDate` next to it. Targets lie on a straight line between the template's days and are never extrapolated. After closing, `asOf` stays the closing day.
- **Start date and records (B15):** `startDate` cannot move past the first recorded day: `400` `afterFirstRecord`. A sample counts as a record (B19).
- **`POST …/close`** `{ culls?, lost?, reason? }` → `200`. `culls` + `lost` must equal the population: fewer is `422 BATCH_HAS_POPULATION` with `remaining`, more is `422 POPULATION_EXCEEDED`; a remainder needs a `reason`. `closeGraceUntil` is the closing time plus `tenant.settings.closeGraceDays` (0–30, default 0). Closing or editing a closed batch is `410 BATCH_CLOSED`.
- **`POST …/adjustments`** `{ id?, mortality?, culls?, lost?, feedKg?, reason }` → `201`, for a closed batch only (`400` `notClosed`). The numbers are signed changes. The batch must stay empty, so the counts add up to zero, and no total may fall below zero. Adjustments cannot be changed or deleted; they are the audit record until B41.
- **B20:** `sourceSupplierId` names a supplier of the tenant (`notFound` otherwise).
- **B33:** `fundingType: DEALER_CREDIT` needs `dealerLinkId`, a dealer of `GET /dealer-accounts` that is `ACTIVE` (`required`, `notFound`, `notActive`); with another funding it is `onlyForDealerCredit`. Both are fixed once the batch is placed.
- **B23:** the answer of `POST /batches` has `scheduleTaskCount`, the number of tasks made from the template (0 without a template). `finance.healthCost` is what vaccines and medicines from the stock cost; `costToDate` includes it. A corrected `startDate` moves the open tasks, and cannot be after the first health record.
- Not in B14: `timeline` and `template-update` (they need the records and the template editor), `scheduleTaskCount` (health schedule), `planCharge` and `PLAN_LIMIT_REACHED` (billing), `CONTRACT`, `ROLLING`, and the R1.0 rows of the table above. A field that is not supported yet is `400`, not ignored.

---

## 9. Daily Records, Power Outages, Approvals

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/batches/{batchId}/daily-records?from=&to=&limit=&cursor=` | The merged days, newest first, each with its entries | Assigned | MVP (B15) | W-21 |
| GET | `/batches/{batchId}/daily-records/prefill?date=` | Yesterday's values + target for age | Assigned | MVP (B15) | FR-DLY-04 |
| POST | `/batches/{batchId}/daily-records` | Create an entry; several of one day are merged (FR-SYN-05) | Farm roles, WORKER, FIELD_AGENT* | MVP (B15) | FR-DLY-01–03,08 / M-40 |
| GET | `/daily-records/{id}` | One entry with its causes and its edits | Assigned | MVP (B15) | M-44 |
| PATCH | `/daily-records/{id}` | Edit (worker: own, same day; past days: farm roles with reason) | see SRS §3.2 | MVP (B15) | M-44 |
| POST | `/daily-records/{id}/mortality-details` | `{ id?, count, causeId, photoMediaIds? }` | Farm roles, WORKER | MVP (B15) | FR-DLY-02 / M-42 |
| POST | `/daily-records/{id}/confirm` | Owner confirms agent/dealer entry (not built: comes with agents) | OWNER, MANAGER | MVP | FR-DLY-14, BR-15 |
| GET | `/approvals/late-entries?status=&limit=&cursor=` | Entries beyond the back-date window, oldest first; default `PENDING` | OWNER, MANAGER | MVP (B15) | W-22 |
| POST | `/approvals/late-entries/{id}/approve` · `/reject` | `{ note }`; required to reject | OWNER, MANAGER | MVP (B15) | BR-05 |
| GET/POST | `/farms/{farmId}/power-outages?from=&to=&limit=&cursor=` | Outages + generator use, newest first | Farm roles, WORKER | MVP (B16) | FR-DLY-13 / M-123, W-70 |
| GET | `/farms/{farmId}/power-outages/summary?from=&to=` | Totals of a period, such as a month | Assigned | MVP (B16) | W-70 |
| PATCH | `/power-outages/{id}` | Set end time, or correct the record | Farm roles, WORKER | MVP (B16) | M-123 |

*FIELD_AGENT requires consent scope `RECORD_ON_BEHALF` (R1.0).

### 9.1 `POST /batches/{batchId}/daily-records`
```json
{
  "id": "0193c1…",                       // client UUID — idempotency (FR-SYN-03)
  "recordDate": "2026-12-18",
  "mortality": 3,
  "culls": 0,
  "mortalityDetails": [ { "count": 3, "causeId": "0193d000-…", "photoMediaIds": ["0193c2…"] } ],
  "feed": [ { "feedName": "স্টার্টার", "qty": "2.5", "qtyUnit": "BAG", "kgPerUnit": "25" } ],
  "waterL": null,
  "tempC": "33.0",
  "humidityPct": "78",
  "tasksDone": ["LITTER_TURNING"],
  "notes": "",
  "source": "WORKER_APP",                // OWNER_APP | WORKER_APP | WEB (default)
  "clientCreatedAt": "2026-12-18T04:02:11Z",
  "lateReason": "…"                      // only beyond the back-date window
}
```
In one transaction, with the batch locked: check the population (BR-01), convert feed to kg, write the entry, rebuild the merged day, store the batch KPIs.

`201`:
```json
{
  "data": { "id": "0193c1…", "feedKg": "62.500", "populationAfter": 953, "isLate": false, "lateApprovalStatus": null, "conflictFlag": false, "version": 1, "…": "the whole entry" },
  "warnings": [ { "code": "CONFLICT_FLAGGED", "message": "…" } ]
}
```

As built in B15:

- **Day.** `recordDate` runs from the start date to today in Dhaka, or to the closing day: `400` `beforePlacement` or `tooLate`. A closed batch answers `410 BATCH_CLOSED`, except in its grace period (§8.3), where the birds must stay accounted for (`422 BATCH_HAS_POPULATION`).
- **Population.** More deaths and culls than living units is `422 POPULATION_EXCEEDED` with `exceededBy`.
- **Same id again** returns the saved entry; other content is `409 DUPLICATE_CLIENT_ID`.
- **Feed.** `qtyUnit` is `KG`, `G`, `BAG` or `SCOOP`. `kgPerUnit` is required for `BAG` and `SCOOP` and refused for the others.
- **Feed out of the stock (B21).** A line with `itemId` is taken out of the stock of the farm; without it, it is only written down. The item must be a feed (`400` `feed.0.itemId`, `noFeed`). `feedName` and, for `BAG`, `kgPerUnit` may then be left out and come from the item. A later change of the item does not change the entry. `lotId` is refused: the oldest lot is used first.
- **More than there is (BR-03, B21)** is `422 INSUFFICIENT_STOCK` with `itemId`, `available` and `missing`. With `negativeStockOverride: { "reason": "…" }` it is saved; the answer has `negativeStock: true`, as long as the feed is missing, and the warning `NEGATIVE_STOCK_OVERRIDE`. The reason is kept as `negativeStockReason`.
- **An entry waiting for approval** takes nothing. Its feed goes out when it is approved, never when it is rejected.
- **Causes** are catalog ids (`GET /catalog/mortality-causes`), each once. They may explain fewer deaths than `mortality`, never more (`moreThanMortality`).
- **Photos (B17).** `photoMediaIds` (up to 10 per cause) names uploads with the purpose `MORTALITY` (§27), also ones that have not arrived yet. Answers show `photos: [{ mediaId, status }]` per cause; `status` is `UPLOADING` until the file is there. The file of another member is `400` `notFound`. `PATCH` does not take photos: the ones of a cause stay.
- **Merging.** Deaths, culls and feed add up; the last reading of water, temperature and humidity wins; tasks are united; several notes are joined with the author's name. Entries from two devices set `conflictFlag` and the warning `CONFLICT_FLAGGED`.
- **Late** (`isLate`) means written after its day. The day of writing is that of `clientCreatedAt` when this lies in the last 14 days, so entries sent after days offline are not late; otherwise it is the time on the server.
- **Beyond the window** (`tenant.settings.backdateWindowDays`, default 3): `lateReason` is required (`422 BACKDATE_WINDOW_EXCEEDED`). The entry of a worker is `PENDING`, comes with the warning `LATE_ENTRY` and does not count. The entry of an owner or manager is approved at once and stays in the queue's history.
- **Too many deaths (B26):** `mortalityHigh` in the answer and the warning `MORTALITY_HIGH`, by the thresholds of the batch (§18.1), before the alert itself arrives.
- **Not yet:** a warning about feed while saving (the day is not over yet; the alert comes the next day); sources `AGENT`, `DEALER`, `SMS`, `IMPORT`.

### 9.2 Prefill, edit and approval (as built in B15)

- **`GET …/prefill`** → `recordDate`, `ageDays`, `population`, `entryCount` of the day, `isLate`, `needsApproval`, `yesterday` (counts, feed lines, water, climate; null without a counted entry) and `target` (`feedGPerUnit`, `feedKg` for the current population, `avgWeightKg`; null without a curve).
- **`PATCH /daily-records/{id}`** needs `If-Match` or `version`. Left out keeps a field, `null` clears an optional one; `feed` and `mortalityDetails` replace the whole list; the stock moves by the difference, and `negativeStockOverride` works as in `POST` (B21). A worker gets `403 FORBIDDEN_ROLE` for an entry of somebody else (`notOwnEntry`) or of a past day (`pastDay`). Owners and managers need a `reason` for a past day. The day of the correction is that of `clientEditedAt` when this lies in the last 14 days, so a correction made offline on the same day is accepted later (`clientCreatedAt` in `POST …/mortality-details`). A rejected entry cannot be edited. `GET` lists every edit with the values before and after.
- **`approve`** checks the population and the stock again and then counts the entry (`negativeStockOverride` may be given here too, B21); **`reject`** keeps it visible without counting. Repeating a decision is safe; the opposite decision is `400` `alreadyDecided`. In a closed batch only `reject` works.

### 9.3 Power outages (as built in B16)
```json
{
  "id": "0193c1…",                          // client UUID
  "startAt": "2027-05-12T11:30:00+06:00",   // with a zone
  "endAt": "2027-05-12T14:30:00+06:00",     // left out: the power is still out
  "generatorMinutes": 120,
  "fuelLitres": "4",
  "fuelCost": "440"                         // total, BDT
}
```
Response: the same fields with `durationMinutes` (until now while the power is out), `batches: [{ batchId, code, name, fuelCost }]`, `recordedBy` and `version`.

- **Fuel cost.** `batches` are those that stood on the farm on the Dhaka days of the outage. They share the cost by population-days (SRS §8.6), with the living units at the start of each day; the parts add up to the total. Without a batch the list is empty. The shares are computed when read, so they follow later corrections of the daily records. The batch KPI `costToDate` includes them since B29 (`finance.overheadCost`), a few seconds after a change.
- **Money** (`fuelCost`, also per batch and in the summary) needs `finance.view`. A worker may enter it but does not get it back. A member limited to some units sees only the batches of those units; their shares stay the same.
- **Times.** `400` `inFuture` (more than 5 minutes ahead of the server) or `notAfterStart`. The power of a farm fails once at a time: `400` `overlapsOutage` with `outageId`. An outage without an end overlaps everything after it.
- **`PATCH`** needs `If-Match` or `version`; `null` clears `endAt`, `fuelLitres` or `fuelCost`. Everybody who records on the farm may end an ongoing outage. An ended one: a worker only their own, on the day it was written or ended (`403 FORBIDDEN_ROLE`, `notOwnEntry` or `pastDay`); owners and managers any. `clientEditedAt` works as in §9.2.
- **Period.** `from` and `to` are Dhaka dates; an outage belongs to the day it started.
- **Not yet:** the `POWER_OUTAGE` alert for long outages (with the weather steps, B36).

---

## 10. Growth Sampling

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET/POST | `/batches/{batchId}/samples` | `{ id, sampleDate, sampleCount, totalWeightKg, individualWeightsKg[], stockingLineId? }` | Farm roles, WORKER | MVP | FR-SMP-01 / M-72 |
| GET | `/batches/{batchId}/growth-curve` | Actual vs template curve | Assigned | MVP | FR-SMP-02 / M-73 |
| GET | `/batches/{batchId}/feed-plan` | Suggested daily feed | Assigned | R1.0 | FR-SMP-04 / M-74 |
| GET | `/batches/{batchId}/harvest-plan?targetWeightKg=&pricePerKg=` | Projected date & profit | Farm roles | R1.0 | FR-SMP-06 / M-75 |

Response for a sample includes computed `avgWeightKg`, `cvPct` (if individual weights), `biomassKg`, `deviationPct`.

### 10.1 As built (B19)
- **`POST …/samples`** (`sample.record`: OWNER, MANAGER, WORKER) `{ id?, sampleDate, sampleCount, totalWeightKg?, individualWeightsKg?, notes?, clientCreatedAt? }`. `totalWeightKg` may be left out when every animal was weighed on its own. Individual weights (at most 500) must be as many as `sampleCount` (`countMismatch`) and add up to the total (`notSumOfWeights`). `stockingLineId` comes with polyculture (B48).
- **Sample** → `{ id, batchId, sampleDate, sampleCount, totalWeightKg, individualWeightsKg, avgWeightKg, avgWeightG, cvPct, notes, version, recordedBy, createdAt, ageDays, targetWeightG, deviationPct, population, biomassKg }`. `cvPct` needs two individual weights. `deviationPct` is above (+) or below (−) the target of that age, `null` without a target. `biomassKg` is the population at the end of that day × the average weight.
- **No changes.** A sample cannot be edited or deleted. A wrong one is weighed again for the same day: the sample saved last counts, and the list shows both.
- **Day.** From placement (`beforePlacement`) to today or the closing day (`tooLate`). Beyond the back-date window (BR-05) only members with `daily.approve_late` (OWNER, MANAGER) may add one, else `422 BACKDATE_WINDOW_EXCEEDED` with `needsManager` and `windowDays`. `clientCreatedAt` counts as with daily entries (§9). A sample cannot hold more animals than were alive that morning (`moreThanPopulation`). A closed batch is `410 BATCH_CLOSED`.
- **`GET …/samples`** newest day first, with `limit`, `cursor`, `from`, `to`. Reading needs `sample.view` (not ACCOUNTANT).
- **`GET …/growth-curve`** → `{ batchId, ageDays, target: [{ ageDays, weightG }], actual: [{ sampleId, sampleDate, ageDays, avgWeightG, targetWeightG, deviationPct, dailyGainG }] }`. `target` holds the points of the batch's template and is empty when it has none. `actual` has one point per day, oldest first; it starts with the weight at placement (`sampleId: null`) when that is known. `dailyGainG` is the gain since the point before.
- **Batch figures.** The newest sample gives `latestAvgWeightKg`, `latestSampleDate`, `biomassKg`, `fcr`, `dailyGainG` and `sgr` in `GET …/kpis` (§8.3).
- **Not yet:** `feed-plan` and `harvest-plan` (R1.0). The weighing reminder FR-SMP-07 is the alert `SAMPLING_DUE` (B26).

---

## 11. Water Quality (R1.0)

| Method | Path | Purpose | Roles | SRS / Frame |
|---|---|---|---|---|
| GET/POST | `/units/{unitId}/water-readings` | `{ id, readAt, tempC, ph, doMgL, ammoniaMgL, transparencyCm, alkalinityMgL, salinityPpt, colorObs, smellObs, method: "KIT" \| "METER" }` | Farm roles, WORKER(C) | FR-WTR-01,02 / M-66 |
| GET | `/units/{unitId}/water-trends?param=DO&from=&to=` | Trend series | Assigned | FR-WTR-06 / M-68, W-35 |
| GET/POST | `/units/{unitId}/pond-treatments` | Aerator runtime, water exchange, chemicals | Farm roles, WORKER(C) | FR-WTR-05 / M-69 |
| GET | `/units/{unitId}/low-oxygen-risk` | Forecast-based risk | Assigned | FR-WTR-07 / M-70 |
| GET/PUT | `/units/{unitId}/water-ranges` | Override ranges for this pond | OWNER | W-36 |

Out-of-range readings create alerts with `suggestions[]` and `disclaimer` (BR-07).

---

## 12. Egg Production (R1.0)

| Method | Path | Purpose | SRS / Frame |
|---|---|---|---|
| GET/POST | `/batches/{batchId}/egg-records` | `{ id, recordDate, gradeCounts: { LARGE, MEDIUM, SMALL }, broken, doubleYolk, notes }` | FR-EGG-01 / M-77 |
| GET | `/batches/{batchId}/egg-kpis?from=&to=` | HDP, hen-housed, egg mass, feed/dozen, vs laying curve | FR-EGG-02,03 / M-78, W-38 |
| GET | `/farms/{farmId}/egg-stock` | Stock in trays/dozens/hali | FR-EGG-04 / M-79 |
| POST | `/farms/{farmId}/egg-movements` | `{ type: SALE \| SPOILAGE \| HOME_USE \| ADJUST, qty }` | FR-EGG-04 |
| GET/POST | `/batches/{batchId}/layer-events` | Lighting, molting, culling | FR-EGG-05 / M-80 |

---

## 13. Inventory, Purchases, Feed Mixes

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/inventory/items` | Item master | Assigned | MVP | M-50, W-25 |
| POST | `/inventory/items` | `{ name, category, unit, packSizeKg, productId?, withdrawalDays?, shelfLifeDays? }` | Farm roles | MVP | FR-INV-01 |
| PATCH | `/inventory/items/{itemId}` | | Farm roles | MVP | |
| GET | `/inventory/stock?farmId=` | Current stock, value*, days remaining | Assigned | MVP | FR-INV-04 / M-46, W-24 |
| GET | `/inventory/items/{itemId}/lots?farmId=` | Lots (qty remaining, unit cost*, expiry) | Assigned | MVP | M-47 |
| GET | `/inventory/movements?itemId=&farmId=&from=&to=` | Append-only movements | Assigned | MVP | W-27 |
| GET | `/inventory/purchases` | Purchases | OWNER, MANAGER, ACCOUNTANT, CONTRACT_OFFICER | MVP | W-26 |
| POST | `/inventory/purchases` | See 13.1 | OWNER, MANAGER | MVP | FR-INV-02,13 / M-48 |
| GET | `/inventory/purchases/{id}` | | | MVP | |
| POST | `/inventory/adjustments` | `{ itemId, farmId, qty (+/-), reason: SPOILAGE \| THEFT \| COUNT \| OTHER, note }` | Farm roles | MVP | FR-INV-06 / M-49 |
| GET | `/inventory/adjustments?farmId=&status=&limit=&cursor=` | Oldest first; `status=PENDING` is the queue | Assigned | MVP (B21) | W-27 |
| POST | `/inventory/adjustments/{id}/approve` · `/reject` | `{ note }`; required to reject | OWNER | MVP (B21) | FR-INV-06 |
| GET | `/inventory/expiring?withinDays=30` | | Assigned | MVP | FR-INV-05 / M-51 |
| POST | `/inventory/transfers` | Between farms | Farm roles | R1.0 | FR-INV-07 / M-52, W-28 |
| GET | `/inventory/valuation?farmId=&asOf=` | Valuation report | Fin roles | MVP | W-29 |
| GET/POST | `/feed-mixes` | Recipes | Farm roles | R1.0 | FR-INV-12 / M-129 |
| POST | `/feed-mixes/{mixId}/produce` | `{ qtyKg, producedOn }` → consumes ingredients, creates lot with cost/kg | Farm roles | R1.0 | FR-INV-12 |

### 13.1 `POST /inventory/purchases`
```json
{
  "id": "0193…",
  "farmId": "…",
  "supplierId": "…",                // or dealerLinkId when on dealer credit
  "dealerLinkId": null,
  "purchaseDate": "2026-12-02",
  "lines": [
    { "itemId": "…", "qty": "50", "qtyUnit": "BAG", "unitPrice": "3000.00",
      "cashUnitPrice": "2850.00", "batchNo": "F-2611", "expiryDate": "2027-03-01" }
  ],
  "discount": "0.00",
  "transportCost": "500.00",
  "paymentStatus": "CREDIT",        // PAID | PARTIAL | CREDIT
  "paidAmount": "0.00",
  "paymentMethod": null,
  "dueDate": "2026-12-30"
}
```
Creates stock lots and `PURCHASE` movements; when `dealerLinkId` is set also creates a `CREDIT_SUPPLY` dealer ledger entry (FR-INV-13). `cashUnitPrice` drives credit markup (§8.6a SRS).

### 13.2 As built (B20)
- **Who.** Items, stock, lots, expiring and movements are read with `stock.view`, purchases with `supplier.view` (not WORKER or VET). Items and purchases are written with `stock.manage` (OWNER, MANAGER): SRS §3.2 gives the ACCOUNTANT stock to read only. Prices, costs and values need `finance.view`. A member sees the farms they are assigned to; without `farmId` a list covers all of these.
- **Item** → `{ id, name, category, unit, packSizeKg, dosesPerVial, productId, withdrawalDays, verifiedWithdrawalDays, shelfLifeDays, restricted, version, createdAt, updatedAt }`. `unit` is the unit the stock is kept in: `KG`, `L`, `PIECE` or `DOSE`. Feed is kept in `KG` (`feedInKg`). `packSizeKg` belongs to `KG` (`onlyForKg`), `dosesPerVial` to `DOSE` (`onlyForDose`). The product must be of the same category (`otherCategory`). `withdrawalDays` is what the label says; `verifiedWithdrawalDays` is what an expert approved for the product and is `null` until then (FR-HLT-18). `restricted` comes from the product. The list takes `category`, `q`, `limit` and `cursor`. `PATCH` needs the version; `unit` cannot change once something was bought (`hasStock`).
- **Units of a purchase line:** `KG, G, BAG, SCOOP, LITRE, ML, PIECE, DOZEN, HALI, TRAY, MAUND, SEER, VIAL, DOSE`. One that does not fit the unit of the item is refused (`unitDoesNotFit`). `BAG` and `VIAL` need the pack size of the item (`packSizeMissing`).
- **`POST /inventory/purchases`** saves the bill, one lot and one `PURCHASE` movement per line, and the stock of the farm in one step. The total is lines − discount + transport. Transport and discount are shared by line value and are part of `landedUnitCost`. At most 50 lines and 9,999,999,999.99 BDT. `PAID` means that the whole total was paid; `PARTIAL` needs `paidAmount`; `CREDIT` has nothing paid (`notMatchingStatus`). `paymentMethod` is needed exactly when something was paid, `dueDate` is allowed only when something is due. The date is not in the future and the goods do not expire before it.
- **Purchase** → the fields above, with `total`, `paid`, `due`, `supplierName`, `creditMarkup` and `creditMarkupPct` (`null` when no line has a cash price), and per line `qtyBase`, `unit`, `itemName`, `lineTotal`, `landedUnitCost`. A purchase is never changed or deleted; a wrong one is cancelled (B29, below). The list is newest day first and takes `farmId`, `supplierId`, `from`, `to`, `limit`, `cursor`.
- **`GET /inventory/stock?farmId=`** → `{ farmId, totalValue, feed: { onHandKg, dailyUseKg, daysRemaining, low, lowBelowDays }, items: [{ itemId, name, category, unit, packSizeKg, dosesPerVial, qtyOnHand, avgCost, value, nextExpiry }] }`. `feed` is for the farm: all feed in store ÷ what the running batches eat, each as the average of its last 3 recorded days. `daysRemaining` is `null` when nothing was eaten or no feed was ever bought here. `lowBelowDays` is the default of the `LOW_STOCK` alert (3).
- **`POST /inventory/purchases/{id}/cancel`** `{ reason }` (`purchase.cancel`: OWNER only; B29). Afterwards stock, costs and debts are as if the bill had never been written: what was used from it is taken from the other goods, oldest first, or waits without stock for the next goods, and gets the cost of these, also in a closed batch. A treatment keeps the lot it was given from, unless that lot is the one that goes. What was paid with the bill is cancelled too; other payments become an advance. The purchase stays in the list with `cancelledAt`, `cancelledBy`, `cancelReason` and with `paid` and `due` 0. Then enter it again, correctly. Cancelling twice changes nothing.
- **Paid and due (B29)** follow the payments. What is paid with the bill becomes a payment with `purchaseId`; an advance settles a new bill by itself, so `paid` can be more than was sent.
- **Lots** are those that still hold something, in the order they are used up; **expiring** also shows what has expired (`daysLeft` below 0). Both give at most 200.
- **Not yet:** the valuation report; `dealerLinkId` on a purchase (B34); opening stock (B45); transfers and feed mixes (R1.0). `lowBelowDays` and the days for lots that expire soon follow the thresholds of the farm (B26).

### 13.3 Consumption, costing and adjustments (as built in B21)
- **Consumption** comes from the daily records (§9.1). Every movement names its record (`refType`, `refId`), its batch and who wrote it (`createdBy`). Nothing is changed afterwards: a correction adds movements for the difference.
- **Costing** follows the tenant setting `costingMethod`: `WAVG` (default) or `FIFO`. Lots are used oldest first with both; the method decides only the cost. Whoever takes the last of the stock takes all the value that is left, so an empty store is worth 0.00. The setting cannot be changed through the API yet (the `/tenant` endpoints are missing).
- **Used without stock** (BR-03): `qtyOnHand` goes below zero and the feed is costed at the last known average, or at 0 when it was never bought. As soon as goods arrive they cover it, oldest use first, and the batch gets the real cost, also when it is closed by then. Such a movement has no `lotId`.
- **Stock per item** also has `daysRemaining` and `low`: the item in store ÷ what the running batches took of it per day, over their last 3 recorded days. `null` when it was not eaten in those days.
- **Adjustment** → `{ id, farmId, itemId, itemName, unit, qty, reason, note, status, createdBy, decidedBy, decidedAt, decisionNote, version, createdAt }`. `qty` is the difference in the unit of the item. `note` is required (M-49). `SPOILAGE` and `THEFT` are negative (`mustBeNegative`).
- **Approval.** The adjustment of an owner counts at once (`APPROVED`); that of a manager is `PENDING` and changes nothing until an owner approves it. Repeating a decision is safe; the opposite one is `400` `alreadyDecided`.
- **Effect.** Something missing goes out like consumption, but is not charged to a batch. More than there is gives `422 INSUFFICIENT_STOCK`, without override. Something found becomes a lot at the average cost. Both count for the day the adjustment was written.

---

## 14. Health: Schedules, Events, Withdrawal, Consultations

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/batches/{batchId}/schedule` | Tasks with due dates | Assigned | MVP | FR-HLT-02 / M-54 |
| GET | `/schedule-tasks?farmId=&due=TODAY\|OVERDUE\|WEEK&from=&to=&status=&limit=&cursor=` | Tasks of running batches, soonest first | Assigned | MVP | M-20, W-30 |
| POST | `/schedule-tasks/{taskId}/complete` | `{ healthEventId? }`; links to the created health event | OWNER, MANAGER, WORKER | MVP | FR-HLT-04 / M-55 |
| GET | `/schedule-tasks/{taskId}/reschedule-impact?newDueDate=` | What the new date would move | Assigned | MVP | M-57 |
| POST | `/schedule-tasks/{taskId}/reschedule` | `{ newDueDate, reason }` | OWNER, MANAGER, VET | MVP | FR-HLT-05 / M-57 |
| POST | `/schedule-tasks/{taskId}/skip` | `{ reason }` | OWNER, MANAGER, VET | MVP | FR-HLT-05 |
| GET | `/batches/{batchId}/health-events?type=` | | Assigned | MVP | W-31 |
| POST | `/batches/{batchId}/health-events` | See 14.1, 14.2 and 14.4 | OWNER, MANAGER, WORKER; a VET records diseases, and prescribes with B53 | MVP | FR-HLT-04,09 / M-56, M-58 |
| GET | `/health-events/{id}` | | Assigned | MVP | |
| POST | `/health-events/{id}/cancel` | `{ reason }` | OWNER, MANAGER | MVP | |
| GET | `/batches/{batchId}/withdrawal-status?date=` | `{ blocked, blockedUntil, needsVetConfirmation, unverifiedUntil, verified, products[] }`, see 14.3 | Assigned | MVP | FR-HLT-07 |
| GET | `/batches/{batchId}/disease-hints` | Advisory hints with disclaimer | Assigned | R1.0 | FR-HLT-12 / M-62 |
| GET | `/farms/{farmId}/disease-history` | | Assigned | R1.0 | FR-HLT-13 / M-63 |
| GET/POST | `/consultations` | Request consultation | Farm roles | R1.0 | FR-HLT-10 / M-59 |
| GET | `/consultations/{id}` | Incl. batch snapshot for vet | Parties | R1.0 | W-33 |
| GET/POST | `/consultations/{id}/messages` | Chat | Parties | R1.0 | FR-NOT-04 / M-60 |
| POST | `/consultations/{id}/diagnosis` | `{ diagnosis, prescription: [{ productId, dose, durationDays }] }` | VET | R1.0 | FR-HLT-11 / W-32 |
| POST | `/consultations/{id}/prescription/confirm` | Creates treatment tasks | Farm roles | R1.0 | M-61 |

### 14.1 `POST /batches/{batchId}/health-events`
```json
{
  "id": "0193…",
  "type": "VACCINATION",                 // VACCINATION | TREATMENT | DISEASE | POST_MORTEM | LAB | PREVENTIVE
  "eventDate": "2026-12-12",
  "scheduleTaskId": "…",
  "productId": "…", "itemId": "…", "lotId": "…",
  "dose": "1", "doseUnit": "g/L", "route": "DRINKING_WATER",
  "qty": "2", "qtyUnit": "VIAL",
  "symptomIds": [], "photoMediaIds": [],
  "administeredBy": "…",
  "notifiableSuspected": false,
  "notes": ""
}
```
For anything given with known `withdrawalDays`, the server computes `withdrawalUntil = eventDate + durationDays + withdrawalDays` and returns `withdrawalVerified` (FR-HLT-18). For `DISEASE` with a notifiable symptom set, the response includes `notifiable: { office: {...}, incidentPdfUrl }` (FR-HLT-17).

### 14.2 As built (B23)
- **Task** → `{ id, batchId, itemKey, day, kind, nameBn, nameEn, note, dueDate, dueUntil, plannedDate, status, doneAt, doneBy, healthEventId, skipReason, rescheduleReason, rescheduledAt, rescheduledBy, version }`, and over REST also `overdue`, `farmId`, `unitId`, `batchCode`, `batchName`. `kind` is `VACCINATION`, `TREATMENT`, `SAMPLING` or `CHECK`; `status` is `PENDING`, `DONE` or `SKIPPED`. A moved task stays `PENDING`. **`overdue`** is worked out when reading: open, of a running batch, and due before today. `plannedDate` is the date from the template; `dueUntil` its last suitable day.
- **Where tasks come from.** Placing a batch makes them from its copy of the template, in the same transaction. Day 0 is the day of placement. An item that repeats without a last day (weekly weighing) gets tasks for the next 28 days; each finished, skipped or moved task of the batch adds the following ones. For a batch written down later, repeats from before that day are left out; vaccinations from before stay, so that somebody says whether they were given.
- **`due`:** `TODAY`, `WEEK` (today and 6 more days) or `OVERDUE` (open ones only). Not together with `from` or `to` (`400` `notWithFromTo`).
- **`complete`** of a vaccination or treatment needs `healthEventId` (`required`): a record of this batch (`notFound`) that is not cancelled (`cancelled`), not used for another task (`taken`) and of the fitting type (`otherKind`). The easier way is `scheduleTaskId` in the record, which does both. Other tasks take no record (`notForThisTask`). A weight sample does not finish the weighing task by itself.
- **`reschedule`:** `newDueDate` from today to a year ahead (`inPast`, `tooLate`). **Putting off** a vaccination or treatment moves the later open tasks of the same kind by as many days; bringing one forward, or moving a weighing or check, moves nothing else. The answer lists `moves: [{ taskId, nameBn, nameEn, from, to }]`, the same list as `reschedule-impact`.
- **Repeating** `complete`, `skip` or `reschedule` with the same content is safe. A finished task is final: `400` `alreadyDone` or `alreadySkipped`. Skipping and moving need a running batch, else `410 BATCH_CLOSED`.
- **Health record.** `type` is `VACCINATION`, `TREATMENT` or `PREVENTIVE`; for `DISEASE` see 14.4. `POST_MORTEM` and `LAB` come later (R1.0). At least one of `itemId`, `productId`, `productName`. A vaccination takes a vaccine; the others anything but vaccine, feed, fuel and litter (`otherCategory`). `dose` goes with `doseUnit`, `qty` with `qtyUnit`; `durationDays` is not for a vaccination. `route`: `DRINKING_WATER`, `FEED`, `EYE_DROP`, `NOSE_DROP`, `SPRAY`, `INJECTION`, `WING_WEB`, `POND_WATER`, `OTHER`. `administeredBy` is a member, the sender when left out.
- **Stock.** With `itemId`, `qty` and `qtyUnit` are required and leave the stock of the farm at the expense of the batch: from the lot in `lotId`, else the oldest first. `batchNo` and `expiryDate` then come from the lot; do not send them with `lotId` (`fromLot`). More than there is: `422 INSUFFICIENT_STOCK`, or saved with `negativeStockOverride: { reason }` and the warning `NEGATIVE_STOCK_OVERRIDE`. A chosen lot cannot be overdrawn (`notEnoughInLot`). Without `itemId` nothing leaves the stock and `cost` is `null`.
- **The answer** also has `scheduleTaskId`, `administeredByName`, `expired` (past its expiry date on that day; a remark, not refused), `negativeStock` and, with `finance.view`, `cost`.
- **Day:** from placement to today. Beyond the back-date window only OWNER and MANAGER (`422 BACKDATE_WINDOW_EXCEEDED`, BR-05).
- **A record cannot be edited.** `cancel` keeps it visible as cancelled, puts back the stock and the cost and opens its task again; then it is written anew. `410 BATCH_CLOSED` once the batch is locked.
- Reminders go out by push, and by SMS to who has no app in use (§18.2).
- **Not yet:** prescriptions (B53), the cold-chain checklist (FR-HLT-06).

### 14.3 Withdrawal as built (B24)
- **Every health record** has `withdrawalDays`, `withdrawalUntil` (the last day on which nothing may be sold) and `withdrawalVerified`. The server fills them in; a client that sends one gets `400`. They keep what was known when the record was written: later changes of the product do not change it.
- **Where the days come from,** in this order: approved days of the product; the days on the label (`withdrawalDays` of the item); days of the product that nobody approved. Only the first gives `withdrawalVerified: true`.
- **Not known** is `withdrawalDays: null` with `withdrawalVerified: false`: a medicine or vaccine without data, and anything that was only named (`productName`). It is never treated as zero. `withdrawalVerified: null` means that no withdrawal applies: other goods, such as minerals, without days.
- **`withdrawal-status`** answers for `date` (today when left out): `{ batchId, date, blocked, blockedUntil, needsVetConfirmation, unverifiedUntil, verified, products }`. `products` lists what still counts on that day: `{ healthEventId, type, eventDate, durationDays, productId, itemId, productName, withdrawalDays, withdrawalUntil, withdrawalVerified }`. Cancelled records and those after that day do not count.
- **`blocked`** comes from approved days only, up to and including `blockedUntil`. For everything else `needsVetConfirmation` is `true`; `unverifiedUntil` is the last such day, or `null` when one of the periods is not known. An unknown period does not end by itself.
- **Batch figures:** `withdrawalBlockedUntil` in the KPIs and in `batch_kpi`: the last day from approved data, `null` without any. It may lie in the past, so compare it with the day of the sale.
- The check in the sale, the owner's override and the alert: §15.2 (B28).
- **Not yet:** approving the days of a product (admin steps), separate periods for milk and meat (FR-HLT-22).

### 14.4 Diseases and symptoms as built (B25)
- **`type: "DISEASE"`** takes `symptomIds` (from `GET /catalog/symptoms`, of the species of the batch, else `notFound`), `severity` (`MILD`, `MODERATE`, `SEVERE`), `photoMediaIds` (up to 10 uploads with the purpose `SYMPTOM`, photos or short videos, also ones that have not arrived yet), `notes` and `notifiableSuspected`. At least one symptom, photo or note (`symptomIds` `required`). Fields of goods are refused (`notForDisease`), and the disease fields in other types (`onlyForDisease`).
- **The answer** has `symptomIds`, `severity`, `photos: [{ mediaId, status }]` and `notifiableSuspected` in every record; `productName` is `null` for a disease, and `administeredBy` is who recorded it. No withdrawal applies.
- **Suspected notifiable disease (FR-HLT-17).** `notifiableSuspected` is `true` when one of the symptoms is marked `notifiable` in the catalog, or when the farmer says so. It is a suspicion, not a diagnosis. The record is saved with the warning `NOTIFIABLE_SUSPECTED` and `notifiable: { office: { kind, district, upazila, phone, address }, incidentPdfUrl }`. `kind` is `LIVESTOCK`, or `FISHERIES` for fish. `phone` and `address` come from `government_office` and are `null` until somebody has entered them. `notifiable` is `null` for other and for cancelled records. `incidentPdfUrl` is the path of the summary below `/api/v1` (§14.5).
- **Who:** OWNER, MANAGER, WORKER and VET record (`disease.log`). Reading needs `disease.view`: an ACCOUNTANT gets lists and the sync without diseases, and `403` for one or for `?type=DISEASE`.
- Like every health record it cannot be edited, only cancelled.
- A suspicion raises the critical alert `NOTIFIABLE_DISEASE` (B26).
- **Not yet:** diagnosis, hints, disease history and post-mortems (B53), lab tests (FR-HLT-16), telling farms nearby (B62).

### 14.5 `GET /health-events/{id}/incident.html` · `.pdf` (B31)
`health.view` and `disease.view`. A page for the livestock or fisheries office: farm, office to contact, batch, animals placed, alive and dead so far, symptoms, severity, notes, who saw it. It says that it is a suspicion and not a diagnosis. `404` when `notifiable` is `null`.

---

## 15. Sales, Buyers, Payments

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| POST | `/batches/{batchId}/sales/preflight` | Check withdrawal + population before showing the sale form | Farm roles | MVP | FR-SAL-07 / M-82 |
| POST | `/batches/{batchId}/sales` | Record sale/harvest (see 15.1) | OWNER, MANAGER, ACCOUNTANT | MVP | FR-SAL-01–04,12,13 / M-81, W-39 |
| GET | `/sales?farmId=&batchId=&buyerId=&from=&to=` | List | Fin roles, MANAGER | MVP | M-83 |
| GET | `/sales/{saleId}` | | | MVP | |
| GET | `/sales/{saleId}/memo.html` · `.pdf` | Bangla memo (§15.3) | `sale.view` with `finance.view` | MVP | FR-SAL-05 / M-84, W-40 |
| GET | `/buyers` · POST `/buyers` · PATCH `/buyers/{id}` | Buyers (type: PAIKAR, ARATDAR, DEALER, COMPANY, RETAIL, OTHER) | Fin roles, MANAGER | MVP | M-85 |
| GET | `/buyers/{buyerId}/ledger` | Ledger + aging | Fin roles | MVP | FR-SAL-02 / W-41 |
| POST | `/payments` | `{ id, partyType: BUYER\|SUPPLIER\|DEALER\|WORKER, partyId, direction: IN\|OUT, amount, method, reference, paidOn, allocations: [{ saleId \| purchaseId, amount }] }` | Fin roles | MVP | FR-SAL-06, FR-FIN-08 / M-86, W-42 |
| GET | `/payments` | | Fin roles | MVP | |
| GET | `/payments/{id}/receipt.html` · `.pdf` | Receipt (§15.3) | Fin roles | MVP | |
| POST | `/buyers/{buyerId}/payment-reminders` | SMS reminder | Fin roles | MVP | FR-SAL-06 |
| POST | `/market-price-notes` | Farmer's own price observation | Assigned | MVP | FR-SAL-09 / M-91 |

### 15.1 `POST /batches/{batchId}/sales`
```json
{
  "id": "0193…",
  "saleDate": "2027-01-05",
  "productType": "LIVE_BIRD",         // LIVE_BIRD | LIVE_FISH | EGG | SPENT_HEN | LITTER | FEED_BAG | OTHER
  "stockingLineId": null,             // polyculture partial harvest (R1.0)
  "isFinal": false,
  "qtyUnits": 480,
  "farmWeightKg": "962.500",
  "buyerWeightKg": "958.000",
  "settlementWeightKg": "960.000",
  "pricingUnit": "PER_KG",            // PER_KG | PER_PIECE | PER_DOZEN | PER_HUNDRED | PER_MAUND
  "unitPrice": "135.00",
  "deductions": [
    { "type": "COMMISSION", "amount": "1200.00" },
    { "type": "TRANSPORT",  "amount": "500.00" }
  ],
  "buyerId": "…",
  "channel": "DIRECT",                // DIRECT | DEALER_BUYBACK | ARATDAR
  "dealerLinkId": null,               // required for DEALER_BUYBACK → offsets credit (FR-SAL-13)
  "vehicleNo": "DHA-METRO-…",
  "paymentReceived": { "amount": "50000.00", "method": "BKASH", "reference": "8N7…" },
  "withdrawalOverride": null          // { reason } — owner only (BR-04)
}
```
`201` returns `grossAmount`, `deductionTotal`, `netAmount`, `dueAmount`, `populationAfter`. Errors: `WITHDRAWAL_PERIOD_ACTIVE` (with `blockedUntil`), `POPULATION_EXCEEDED`. Warning: `WITHDRAWAL_NOT_VERIFIED` (requires `"withdrawalUnverifiedConfirmed": true`, logged — AC-24). What is built differently: §15.2.

### 15.2 As built (B28)
**Buyers** `{ id, type, name, mobile, address, openingBalance, version, createdAt, updatedAt }` belong to the tenant, not to a farm. Read with `sale.view`, written with `sale.create`; `GET /buyers/{id}` exists too. `openingBalance` is what the buyer already owed and needs `finance.view`; it cannot fall below what was paid of it (`belowPaid`).

**`POST /batches/{id}/sales/preflight`** (`sale.create`) `{ saleDate?, productType?, qtyUnits? }` → `{ batchId, saleDate, productType, population, populationAfter, populationExceeded, withdrawal: { blocked, blockedUntil, needsVetConfirmation, unverifiedUntil, products }, mayOverride }`. It saves no sale. `withdrawal` is `null` for litter, bags and other goods.

**`POST /batches/{id}/sales`** (`sale.create`):
- **Amount** = settlement weight or number of pieces × price, less the deductions (at most 10, together not more than the amount: `moreThanGross`). A maund is 37.3242 kg. Animals always need `qtyUnits` and `settlementWeightKg`; other goods need what their price is based on.
- **Products** must fit the species (`otherSpecies`). Live birds, live fish and spent hens leave the population; more than there are is `POPULATION_EXCEEDED` with `limit`. `isFinal` is only a mark; the batch is closed separately.
- **Day:** from placement to today. Beyond the back-date window only OWNER and MANAGER.
- **Withdrawal** counts for live animals, spent hens and eggs. Within an approved period: `422 WITHDRAWAL_PERIOD_ACTIVE` with `blockedUntil` and `products`, for the owner too, until `withdrawalOverride: { reason }` is sent; from anybody else that is `403 FORBIDDEN_ROLE`. Reason, person and last day are kept with the sale. An override that is not needed is not kept. Medicines without approved data need `withdrawalUnverifiedConfirmed: true`, also together with an override; otherwise `400` (`required`).
- **`paymentReceived`** (at most the net amount: `moreThanNet`) becomes a payment of its own with `saleId`.
- **Answer:** the sale with `paid`, `due` (not `dueAmount`) and `populationAfter`. Money needs `finance.view`, so a manager without it sells without seeing amounts in the answer.

**`POST /sales/{id}/cancel`** `{ reason }` (`sale.cancel`: OWNER, ACCOUNTANT) instead of editing: the animals are back, the payment received with the sale is cancelled too, other payments become an advance. The sale stays in the lists with `cancelledAt`. Once the batch is locked: `410 BATCH_CLOSED`.

**Payments** (`payment.manage`: OWNER, ACCOUNTANT, MANAGER with finance; read with `finance.view`): the fields of the table above and `farmId`, the farm whose cash it is.
- One farm is one cash box: a payment settles only sales of its farm.
- Without `allocations` the oldest debts come first, the opening balance before the sales. With them exactly these; `saleId: null` is the opening balance, which only a member who sees all farms settles. What is left is an advance (`unallocated`) and settles the buyer's next sales on that farm by itself.
- `POST /payments/{id}/cancel` `{ reason }` (`payment.cancel`: OWNER, ACCOUNTANT): what it settled is owed again. Also after the batch is closed.

**Payments to suppliers (B29):** `partyType: SUPPLIER` with `direction: OUT`, and `purchaseId` in `allocations` and in the answer. All rules above count for purchases in the same way. A field of the other party, or the other direction, is `doesNotFitParty`. `GET /payments` also takes `supplierId`.

**What buyers owe** (`finance.view`, `?farmId=`): `GET /buyers/aging` (all buyers, the largest first, at most 200, with `totals`) and `GET /buyers/{id}/ledger` (`limit`, `cursor`; lines newest first with `balanceAfter`). Both give `balance = openingDue + days0To30 + days31To60 + over60 − advance`, by the days since the sale. `complete: false`: only some farms, and then without the opening balance.

**Batch KPIs** have `soldUnits`, and in `finance` `revenue` and `salesDue`. EPEF appears when a poultry batch is closed (AC-01).

**Selling back to a dealer (B33, FR-SAL-13):** `channel: DEALER_BUYBACK` with `dealerLinkId`. The whole net amount takes off what the farm owes: a `BUYBACK` line in the shared account and a payment `DEALER_OFFSET`, no cash. So `paymentReceived` is refused (`takesOffCredit`), as is a net amount of zero (`nothingLeft`).
- **Counted once.** The dealer may have written the same animals already. Then the answer is `400` with `{ field: "dealerEntryId", issue: "buybackRecorded", entries: [{ id, entryDate, batchId, qtyUnits, weightKg }] }`; the sale is sent again with `dealerEntryId`: the id of that line, or `null` for other animals. A line is asked about when it is of the same day and of the same batch or of none. Its amount must be the net amount of the sale (`otherAmount`); who does not agree disputes the line.
- **Cancelling** the sale takes the line of the farm back with a reversal. A line of the dealer stays. The `DEALER_OFFSET` payment cannot be cancelled alone (`cancelTheSale`).

**Not yet:** parties other than buyers and suppliers (B34); the channel `CONTRACT`; `stockingLineId` (B48); reminders by SMS and market price notes, which no step contains yet; paying money back to a buyer; sales after a batch is closed.

### 15.3 Memo and receipt (B31)
- **Memo:** farm with address and mobile, buyer, batch, both weights, quantity, agreed weight, price, deductions, net amount, and what is paid and due today. With a price per maund the weight is given in maunds and kg. It needs `finance.view` because it is about money.
- **Receipt:** for money in and out, with what it settles now and what is an advance.
- A cancelled sale or payment prints with the mark বাতিল and without what is due.
- The memo does not say when a sale was made within a withdrawal period.
- **Not yet:** the QR code of the trace code (R1.0), a running memo number.

---

## 16. Finance: Expenses, Suppliers, Profit, Cash Book, Workers, Loans

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET/POST | `/expenses` | `{ id, farmId, batchId?, category, amount, expenseDate, allocationRule?: DAYS\|AREA\|POP_DAYS, paymentMethod, notes }` | Fin roles, MANAGER(CRU) | MVP | FR-FIN-01 / M-87, W-43 |
| POST | `/expenses/{id}/cancel` | Cancel with a reason (§16.1); no PATCH or DELETE | Fin roles | MVP | |
| POST | `/expenses/preview` | How a cost would be shared; saves nothing | Fin roles, MANAGER | MVP | FR-FIN-02 / M-87, W-43 |
| GET/POST | `/suppliers` · PATCH `/suppliers/{id}` | Suppliers | Fin roles, MANAGER | MVP | M-88 |
| GET | `/suppliers/{id}/ledger` · `/suppliers/aging` | Ledger + credit age | Fin roles | MVP | FR-FIN-04 / W-44 |
| GET/PUT | `/allocation-rules` | Per category default rule | OWNER | MVP | FR-FIN-02 |
| GET | `/batches/{batchId}/profit?mode=FULL\|DIRECT&pricePerKg=` | P&L, cost/kg, cost/bird, break-even | Fin roles | MVP | FR-FIN-03 / M-89, W-45 |
| GET | `/cashbook?farmId=&date=&from=&method=` | Cash book + daily summary | Fin roles | MVP | FR-FIN-06 / M-90, W-46 |
| GET/POST | `/budgets` | Batch budget vs actual | Fin roles | R1.0 | FR-FIN-07 / W-47 |
| GET/POST | `/loans` · POST `/loans/{id}/installments` | | Fin roles | R1.0 | FR-FIN-05 / W-48 |
| POST | `/financial-statements` | Loan-ready PDF `{ farmIds[], lastNCycles }` → job | OWNER | R1.0 | FR-FIN-09,14 / W-49 |
| GET/POST | `/capital-transactions` | Withdrawals/injections | OWNER | R1.0 | FR-FIN-10 / W-50 |
| GET/POST | `/workers` · `/workers/{id}/transactions` | Wages, advances, payments | Fin roles | R1.0 | FR-FIN-11 / M-132, W-71 |
| GET | `/profit-share-statements?farmId=\|unitId=&period=` | By partner; `.pdf` and `/sms` | OWNER | R1.0 | FR-FIN-12 / M-131, W-73 |
| GET/POST | `/insurance-policies` | | OWNER | R1.0 | FR-FIN-13 |

### 16.1 As built (B29)
**`POST /expenses`** (`expense.manage`: OWNER, MANAGER, ACCOUNTANT) `{ id?, farmId, batchId?, unitId?, category, amount, expenseDate, allocationRule?, periodFrom?, periodTo?, paymentMethod, reference?, notes? }`. It is money that was paid: what is still owed is a purchase or the opening balance of a supplier.
- **With `batchId`** it is a cost of that batch (`DIRECT`), also of a closed one. `unitId`, `allocationRule` and the period are then refused (`onlyWithoutBatch`).
- **Without it** the batches of the farm share it, or those of one shed or pond with `unitId`. The period is the month of `expenseDate` unless both `periodFrom` and `periodTo` are sent (at most ten years, `tooLong`).
- **Rules:** `POP_DAYS` by animals × days, `AREA` by area × days, `DAYS` by days: each day costs the same and is shared equally by the batches of that day; a day without a batch is nobody's. Without `allocationRule` the rule of the category counts.
- **Only the days up to today are shared.** A yearly lease so reaches the batches day by day and not all at once.
- **Answer:** the expense with `shares: [{ batchId, batchCode, batchName, amount }]` and `notShared`. Amounts need `finance.view`, so a manager without it records expenses without getting amounts back. A member limited to some farms sees and records only there.
- **Shares change** with the days, the animals and the stay of the batches, also those of a closed batch: within seconds after a change, and every night at 04:00.
- **Do not enter twice:** goods bought come from the stock, generator fuel from the power outage (§9). An expense for the same money counts again.

**`POST /expenses/preview`** takes the same fields without `id`, `paymentMethod`, `reference` and `notes` → `{ allocationRule, periodFrom, periodTo, shares, notShared }`.

**`GET /expenses`** (`expense.view`): newest day first, with `farmId`, `batchId` (its own costs and those it has a share of), `category`, `shared`, `from`, `to`, `limit`, `cursor`.

**`POST /expenses/{id}/cancel`** `{ reason }` (`expense.delete`: OWNER, ACCOUNTANT) instead of editing. It stays in the list with `cancelledAt`, and no batch carries it any more.

**`GET /allocation-rules`** (`expense.view`) → `[{ category, rule, isDefault }]`, every category. **`PUT`** `{ rules: [{ category, rule }] }` (`allocation_rule.manage`: OWNER); `rule: null` is back to the default (`LEASE` `DAYS`, all others `POP_DAYS`). It counts for expenses recorded from then on.

**What is owed to suppliers** (`finance.view`, `?farmId=`): `GET /suppliers/aging` and `GET /suppliers/{id}/ledger` work like those of buyers (§15.2), with `PURCHASE` and `PAYMENT` lines, and have `overdue`, the part whose due date has passed. `openingBalance` of a supplier cannot fall below what was paid of it (`belowPaid`). Chicks bought on credit from a hatchery are in the cost of the batch only; enter the debt in the opening balance.

**Batch KPIs:** `finance` has `expenseCost` (its own expenses) and `overheadCost` (its shares, with fuel); `costToDate` includes both.

**Not yet:** expenses of animals in the pool of several batches by weight; money back from a supplier.

**Suppliers as built (B20):** `{ id, type: FEED | CHICK | FINGERLING | MEDICINE | OTHER, name, mobile, address, openingBalance, version, createdAt, updatedAt }`. Read with `supplier.view` (OWNER, MANAGER, ACCOUNTANT, CONTRACT_OFFICER), written with `supplier.manage` (OWNER, MANAGER, ACCOUNTANT). `GET /suppliers` takes `type`, `limit` and `cursor`; there is also `GET /suppliers/{id}`. `openingBalance` is what the farm already owed and needs `finance.view`. Suppliers cannot be deleted yet; the ledger comes with B29.

### 16.2 `GET /batches/{batchId}/profit`
```json
{
  "data": {
    "batchId": "…", "status": "CLOSED", "mode": "FULL",
    "revenue": "259200.00",
    "costs": {
      "DOC": "40000.00", "FEED": "158400.00", "MEDICINE": "8000.00",
      "LABOUR": "10000.00", "OTHER": "7000.00", "ALLOCATED_OVERHEAD": "0.00"
    },
    "totalCost": "223400.00", "profit": "35800.00",
    "liveWeightSoldKg": "1920.000", "unitsSold": 960,
    "costPerKg": "116.35", "costPerBird": "232.71", "breakEvenPricePerKg": "116.35",
    "fcr": "1.50", "livabilityPct": "96.00", "epef": "365.7",
    "dealerCreditMarkup": { "amount": "0.00", "pct": "0.00" }
  }
}
```
Values match AC-01 and AC-02.

**As built (B30)** (`finance.view`), also with `batchCode`, `batchName`, `asOf` and the fields below:
- **`costs`** has only the categories that cost something, and always `ALLOCATED_OVERHEAD`. They add up to `totalCost`. Animals are `DOC`, for fish `FINGERLING`. Goods from the stock count as `FEED`, `VACCINE`, `LITTER`, `FUEL` or `OTHER`; disinfectants, probiotics and minerals as `MEDICINE`; lime and fertilizer as `LIME_FERTILIZER`.
- **`mode`:** `FULL` (default) has the batch's share of common costs, with the categories in `allocatedOverhead`. `DIRECT` leaves that share out. `totalCost` of `FULL` is the KPI `costToDate`.
- **While the batch runs** `estimated` is `true`: `costPerKg`, `costPerBird` and `breakEvenPricePerKg` count what was sold and what stands there now. They are `null` before the first weight.
- **`pricePerKg`** (optional) gives `projection: { pricePerKg, biomassKg, revenue, profit }`: all standing animals sold today at that price, with the sales and costs so far. `null` without a price or a weight and for a closed batch.
- **`dealerCreditMarkup`:** what the goods this batch used cost more than in cash (`cashUnitPrice` of the purchase line). It is already in the costs. `null` when no cash price is known.
- **`sinceClosing`** `{ closedAt, costAtClosing, change, feed, health, expenses, overhead }`: how the costs changed after closing, for example through a bill entered later. The four parts add up to `change`. It always includes the common costs, in both modes. `null` while the batch runs and for batches closed before B30.

### 16.3 `GET /cashbook` (B30)
`finance.view`. One farm is one cash box. `date` is the last day (default today), `from` the first (default `date`); at most 31 days (`tooLong`), none in the future (`inFuture`).
```json
{
  "data": {
    "farmId": "…", "from": "2026-12-10", "to": "2026-12-10", "method": null,
    "opening": "32500.00", "received": "100000.00", "spent": "20000.00", "closing": "112500.00",
    "accounts": [{ "method": "CASH", "opening": "32500.00", "received": "100000.00", "spent": "20000.00", "closing": "112500.00" }],
    "days": [{ "date": "2026-12-10", "opening": "32500.00", "received": "100000.00", "spent": "20000.00", "closing": "112500.00" }],
    "lines": [
      { "type": "BUYER_PAYMENT", "id": "…", "date": "2026-12-10", "recordedAt": "…", "method": "CASH", "party": "করিম আড়ত", "category": null, "batchId": "…", "batchCode": "BR-2612-01", "reference": null, "amount": "100000.00", "balanceAfter": "132500.00" },
      { "type": "SUPPLIER_PAYMENT", "id": "…", "date": "2026-12-10", "recordedAt": "…", "method": "CASH", "party": "রহমান ট্রেডার্স", "category": null, "batchId": null, "batchCode": null, "reference": null, "amount": "-20000.00", "balanceAfter": "112500.00" }
    ]
  }
}
```
- **Lines:** `BUYER_PAYMENT`, `SUPPLIER_PAYMENT`, `EXPENSE`, `PLACEMENT` (animals with their extra costs, when the batch is funded with cash) and `FUEL` (of a power outage). The last two count as paid in cash on that day.
- **Sales and purchases on credit** appear only when they are paid. `DEALER_OFFSET` moves no money and is left out.
- **Cancelled records** are gone, also from past days.
- **`method`** shows the lines and totals of one account; `accounts` always has all of them.
- **The book starts at zero** with the first record, so a balance can be below zero until opening balances exist (B45).

**Not yet:** closing a day, moving money between accounts, money put in or taken out by the owner.

### 16.4 On paper (B31)
`GET /batches/{batchId}/profit.html` · `.pdf` and `GET /cashbook.html` · `.pdf` take the same query as the endpoints above and `lang`. The profit page has costs by category, sales, profit, costs per kg and per animal, and notes on estimates, credit and changes after closing. The cash book repeats its headings on every page.

---

## 17. Contract Farming

| Method | Path | Purpose | Roles | Release | Frame |
|---|---|---|---|---|---|
| GET/POST | `/contracts` | Terms: growing charge, FCR/mortality targets, bonus/penalty rules | OWNER | R1.0 | M-93, W-51 |
| GET/PATCH | `/contracts/{id}` | Versioned (BR-08) | OWNER | R1.0 | |
| GET/POST | `/contracts/{id}/input-receipts` | | Farm roles | R1.0 | M-94, W-52 |
| GET/POST | `/contracts/{id}/deliveries` | | Farm roles | R1.0 | W-52 |
| POST | `/contracts/{id}/settlements` | Compute `{ batchId }` | OWNER, CONTRACT_OFFICER | R1.0 | FR-CNT-03 / M-95, W-53 |
| GET | `/settlements/{id}` · `/settlements/{id}.pdf` | | Parties | R1.0 | M-97 |
| POST | `/settlements/{id}/lines/{lineId}/disputes` | `{ note }` | OWNER | R1.0 | FR-CNT-05 / M-96 |
| POST | `/settlements/{id}/approve` | | Parties | R1.0 | |

---

## 18. Alerts and Notifications

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/alerts?status=OPEN&severity=&farmId=&batchId=&type=` | Inbox | Assigned | MVP | FR-ALT-04 / M-18, W-07 |
| GET | `/alerts/{id}` | Detail incl. checklist, suggestions, disclaimer, related records | Assigned | MVP | M-19 |
| POST | `/alerts/{id}/acknowledge` | | Assigned | MVP | |
| POST | `/alerts/{id}/snooze` | `{ until }` | Assigned | MVP | |
| POST | `/alerts/{id}/resolve` | `{ note }` | Farm roles | MVP | |
| GET | `/alert-thresholds?farmId=&batchId=` | Effective thresholds (platform → template → tenant → farm → batch) | OWNER, MANAGER | MVP | FR-ALT-02 |
| PUT | `/alert-thresholds` | `{ scope: TENANT\|FARM\|BATCH, scopeId, type, params }` | OWNER | MVP | |
| GET | `/notifications` | In-app notifications | Any | MVP | |
| POST | `/notifications/read` | `{ ids[] }` or `{ all: true }` | Any | MVP | |
| GET/PUT | `/notification-preferences` | Channels per alert type, quiet hours | Any | MVP | FR-NOT-02 / M-21 |
| GET | `/sms-usage` | Credits and delivery stats | OWNER | MVP | FR-NOT-03 |

Alert `type` enum: `MISSING_ENTRY`, `MORTALITY_SPIKE`, `FEED_DEVIATION`, `FCR_DRIFT`, `WEIGHT_LAG`, `EGG_DROP`, `WATER_OUT_OF_RANGE`, `VACCINATION_DUE`, `VACCINATION_OVERDUE`, `LOW_STOCK`, `EXPIRY`, `PAYMENT_DUE`, `WITHDRAWAL_CONFLICT`, `HEAT_STRESS`, `POWER_OUTAGE`, `EXTREME_WEATHER`, `LEASE_RENEWAL`, `REGISTRATION_RENEWAL`, `DEALER_CREDIT_DUE`, `PRICE_MOVE`, `SAMPLING_DUE`, `NOTIFIABLE_DISEASE`, `LOW_OXYGEN_RISK`.

### 18.1 As built (B26)
- **Types checked now:** `MORTALITY_SPIKE`, `FEED_DEVIATION`, `FCR_DRIFT`, `WEIGHT_LAG`, `MISSING_ENTRY`, `VACCINATION_DUE`, `VACCINATION_OVERDUE`, `SAMPLING_DUE`, `NOTIFIABLE_DISEASE`, `WITHDRAWAL_CONFLICT` (B28) (per batch), `LOW_STOCK`, `EXPIRY` (per farm). What each one compares: `DomainModelAndBusinessRules.md` §6. Alerts are made about 2 s after a change, and by the scheduled checks.
- **An alert** → `{ id, farmId, farmName, unitId, batchId, batchCode, batchName, type, severity, status, params, threshold: { level, params }, checklist: [{ key, textBn, textEn, done, doneBy, doneAt }], suggestions: [{ key, textBn, textEn }], advisory, firstSeenAt, acknowledgedBy, acknowledgedAt, snoozedBy, snoozedUntil, escalatedAt, resolution, resolvedBy, resolvedAt, resolutionNote, version }`. `params` holds the figures of the type; the text is made by the client in its language. `advisory`: show the disclaimer (BR-07). Checklists and suggestions are empty until experts have entered them.
- **`GET /alerts`** → newest first, `limit` and `cursor`; without `status` all that are not resolved. A snoozed alert is `OPEN` again from `snoozedUntil`.
- **`POST /alerts/{id}/acknowledge`**, **`/snooze`** `{ until }` (in the future, at most 7 days: `inPast`, `tooLate`), **`/resolve`** `{ note? }`, **`/checklist`** `{ itemKey, done }` → the alert. All are safe to repeat; on an alert that is resolved already they change nothing.
- **`resolution`:** `PERSON`; `CLEARED` (it is no longer so); `SUPERSEDED` (a newer alert of the type took its place); `BATCH_CLOSED`.
- **Who:** everybody assigned to the place sees alerts, but not of a type whose records the role may not read: an accountant gets no `NOTIFIABLE_DISEASE`. OWNER, MANAGER, WORKER and VET acknowledge, snooze and tick; OWNER and MANAGER resolve.
- **`GET /alert-thresholds?farmId=|batchId=`** → `[{ type, speciesGroup, severity, params, level, levels: [{ level, params }] }]`, for the whole tenant without a parameter. `level` is the most specific one that has a say.
- **`PUT /alert-thresholds`** replaces the values of one level for one type; `params: null` takes them back. Only the types above except `NOTIFIABLE_DISEASE` and `WITHDRAWAL_CONFLICT`, and only their own parameters (`notSupported`, `invalid`, `empty`); farm types not for a batch (`notForBatch`). It counts from the next check.
- **`escalatedAt`** (B27): when owners and managers were told that nobody had reacted to a critical alert for 2 hours.
- **Not yet:** the other types come with their data.

### 18.2 As built (B27)
- **Who is told, and how:** `Backend/BackgroundJobsAndIntegrations.md` §4.1.
- **`GET /notifications`** (`alert.view`) → newest first, `limit`, `cursor`, `unread=true`: `[{ id, alertId, farmId, batchId, type, severity, reason, title, body, createdAt, readAt }]`. `reason`: `RAISED` or `ESCALATED`. Title and body come in the language and digits the reader has set now. What the reader may no longer see is left out. Kept for 90 days. It is not in the sync; the alerts are.
- **`POST /notifications/read`** `{ ids[] }` (at most 200) or `{ all: true }` → `{ unread }`. Only the caller's own; the alert itself does not change.
- **`GET /notification-preferences`** → `{ push, sms, smsEnabled, quietHours, types: [{ type, push, sms }] }`, for the caller in this tenant. Without anything saved all are on. `smsEnabled: false`: the server sends no alerts by SMS; show the switch as disabled. `types` are those the role may see.
- **`PUT /notification-preferences`** `{ push, sms, types? }` replaces all; a type that is left out gets everything. `push` and `sms` turn a channel off for every type, critical ones too. Quiet hours are changed with `PATCH /me`, for all tenants of the person.
- **`GET /sms-usage?month=YYYY-MM`** (OWNER) → `{ month, enabled, segmentsSent, quota, messages: { sent, queued, failed, skipped } }`. `segmentsSent` counts parts: a long message is several. `quota: null`: no limit; plans set it (B37).
- **Not yet:** the digests and people without the app (B43), delivery reports of an SMS provider (launch), WhatsApp and SMS replies (B57).

---

## 19. Dashboard and Reports

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/dashboard?farmId=` | Active batches, population, today's mortality, feed days, alerts, due tasks, cash*, dealer balance*, price chip, heat risk | Assigned | MVP | FR-RPT-01 / M-16, W-05 |
| GET | `/dashboard/consolidated` | All farms | OWNER | MVP | W-06 |
| GET | `/reports` | Catalog of report codes available to the role/plan | Any | MVP | M-105, W-54 |
| POST | `/reports/{code}/run` | `{ filters, format: JSON\|PDF\|XLSX\|CSV }` → JSON inline (`200`) or job (`202`) | Per report | MVP | FR-RPT-02–09 / W-55 |
| GET | `/report-jobs/{jobId}` | Status `{ status, progress, downloadUrl }` | Owner of job | MVP | W-58 |
| GET | `/printables/daily-sheet?batchId=&from=&to=` | Printable blank/filled sheet PDF | Assigned | R1.0 | FR-RPT-11 / M-107, W-23 |
| GET | `/benchmarks?species=&district=` | Anonymised aggregates (opt-in) | OWNER | R1.0 | FR-RPT-10 / W-57 |

Report codes (MVP): `BATCH_REPORT`, `BATCH_COMPARISON`, `INVENTORY_MOVEMENT`, `STOCK_VALUATION`, `HEALTH_SUMMARY`, `MORTALITY_BY_CAUSE`, `PNL`, `EXPENSE_BREAKDOWN`, `COST_PER_KG`, `SUPPLIER_DUES`, `BUYER_DUES`, `CASH_BOOK`, `DEALER_LEDGER`. R1.0: `EGG_PRODUCTION`, `WATER_QUALITY`, `PROFIT_SHARE`, `LOSS_REPORT`.

---

## 20. Advisory: Weather, Market Prices, Knowledge, Calculators

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/weather?farmId=` | Current + 72 h forecast + forecast THI band + warnings | Assigned | MVP | FR-ADV-04 / M-102 |
| GET | `/prices?district=&products=BROILER_LIVE,SONALI_LIVE,DOC_BROILER,EGG` | Today's price, 7-day trend, report count, source | Any | MVP | FR-ADV-06 / M-104, W-61 |
| GET | `/prices/{product}/history?district=&days=30` | Series | Any | MVP | |
| POST | `/prices/reports` | Farmer/dealer price report `{ product, district, market, price, unit, observedOn }` | Any; DEALER = verified | MVP | FR-ADV-07 / D-10 |
| GET | `/knowledge/articles?topic=&species=` · `/knowledge/articles/{id}` | Library | Any | R1.0 | FR-ADV-01 / M-98, M-99 |
| GET | `/tips?batchId=` | Context-aware tips | Assigned | R1.0 | FR-ADV-02 / M-100 |
| POST | `/calculators/{code}` | Server reference implementation (clients may compute locally) | Any | R1.0 | FR-ADV-03 / M-101 |

`GET /prices` never returns a price with fewer than 3 independent reports unless `verifiedSource: true` (BR-14, AC-20). Price products: `BROILER_LIVE`, `SONALI_LIVE`, `LAYER_SPENT`, `DOC_BROILER`, `DOC_SONALI`, `DOC_LAYER`, `EGG_FARM` (per 100), `TILAPIA`, `PANGAS`, `RUI`, `KATLA`, `KOI`, `SHING`, `MAGUR`.

---

## 21. Climate and Loss Risk

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET | `/farms/{farmId}/heat-risk` | Current + forecast THI, band, checklist | Assigned | MVP | FR-RSK-01 / M-122 |
| POST | `/alerts/{id}/checklist` | Tick checklist items `{ itemKey, done }` | Assigned | MVP | X-14 |
| GET/POST | `/loss-events` | `{ id, farmId, unitId, batchId, type, eventDate, qtyLost, kgLost, estValue, photoMediaIds[], witnesses[], notes }` | Farm roles | R1.0 | FR-RSK-04 / M-124, W-69 |
| GET | `/loss-events/{id}/report.pdf` | Loss report | Farm roles | R1.0 | M-125 |
| GET | `/farms/{farmId}/readiness-checklists?season=SUMMER\|MONSOON` | | Assigned | R1.0 | FR-RSK-05 |

---

## 22. Dealer Workspace (dealer side)

Requires active tenant type `DEALER`. All farmer data is consent-filtered (BR-10).

| Method | Path | Purpose | Roles | Release | SRS / Frame |
|---|---|---|---|---|---|
| GET/PATCH | `/dealer/profile` | Shop, location, products carried | DEALER_ADMIN | MVP | FR-DLR-01 / D-01 |
| GET/POST | `/dealer/staff` | Staff users | DEALER_ADMIN | MVP | |
| POST | `/dealer/links` | Invite farmer `{ mobile, farmerName, requestedScopes[] }` → SMS + consent request | DEALER_* | MVP | FR-DLR-02 / D-02 |
| GET | `/dealer/links?status=PENDING\|ACTIVE\|REVOKED` | Linked farmers | DEALER_* | MVP | |
| GET | `/dealer/portfolio` | KPIs: farmers, active batches by age, credit outstanding, credit at risk, harvests by week, feed demand 7/14 d | DEALER_* | MVP | FR-DLR-05 / D-03 |
| POST | `/dealer/links/{linkId}/resend` | Send the SMS of an open invitation again (B33) | DEALER_* | MVP | D-02 |
| GET | `/dealer/links/{linkId}/farmer` | Consented farmer view | DEALER_* | MVP | D-04 |
| GET | `/dealer/links/{linkId}/batches` | Consented batches | DEALER_* | MVP | D-04 |
| GET | `/dealer/ledger?linkId=&from=&to=` | Ledger lines, balance | DEALER_* | MVP | FR-DLR-03 / D-05 |
| POST | `/dealer/ledger` | See 22.1 | DEALER_* | MVP | D-06, D-07 |
| POST | `/dealer/ledger/{entryId}/reverse` | Reversing entry `{ reason }` | DEALER_ADMIN | MVP | BR-11 |
| POST | `/dealer/ledger/{entryId}/dispute-resolution` | `{ resolution, note }` | DEALER_ADMIN | MVP | FR-DLR-06 |
| GET | `/dealer/licences` | Purchased sponsored seats | DEALER_ADMIN | MVP | FR-DLR-07 / D-08 |
| POST | `/dealer/licences/purchase` | `{ planId, seats }` → checkout | DEALER_ADMIN | MVP | |
| POST | `/dealer/licences/{seatId}/assign` · `/unassign` | `{ linkId }` | DEALER_ADMIN | MVP | |
| POST | `/dealer/collections` | Record subscription payment collected from a farmer `{ linkId, planId, batchId?, amount, method }` | DEALER_* | MVP | FR-BIL-03 |
| GET/POST | `/dealer/broadcasts` | `{ title, body, channels: [PUSH, SMS], audience: ALL \| linkIds[] }` | DEALER_ADMIN | R1.0 | FR-DLR-08 / D-09 |
| GET/POST | `/dealer/prices` | Verified area prices | DEALER_* | MVP | FR-ADV-07 / D-10 |
| GET | `/dealer/churn-risk` | Linked farmers at risk | DEALER_* | MVP | FR-OPS-06 |

### 22.1 `POST /dealer/ledger`
```json
{
  "id": "0193…",
  "linkId": "…",
  "type": "CREDIT_SUPPLY",              // CREDIT_SUPPLY | PAYMENT | BUYBACK | DISCOUNT | ADJUSTMENT
  "entryDate": "2026-12-02",
  "batchId": "…",                       // optional; enables per-batch credit cost (FR-DLR-09)
  "lines": [ { "itemName": "ব্রয়লার গ্রোয়ার ফিড", "itemId": null, "qty": "50", "unit": "BAG",
               "creditPrice": "3000.00", "cashPrice": "2850.00" } ],
  "amount": "150000.00",
  "buyback": null,                      // for BUYBACK: { weightKg, unitPrice, deductions[] }
  "note": ""
}
```
Entries are append-only and visible identically to both parties (§7.3). Response includes recalculated `balance`, `creditMarkup`, `creditMarkupPct` (AC-16).

### 22.2 As built (B33)
Built: `/dealer/profile`, `/dealer/staff`, `/dealer/links` with `resend`, `farmer` and `batches`, and `/dealer/ledger`. Portfolio, seats, collections, prices, broadcasts and churn risk come later.

**Shop.** `GET/PATCH /dealer/profile` `{ shopName, district, upazila, location: { lat, lng } | null, products: [FEED | DOC | MEDICINE | FINGERLING], brands[], tradeLicenceNo, version }`. `version` is 0 until the first save; `If-Match` or `version` as elsewhere. `POST /dealer/staff` `{ mobile }` invites a `DEALER_STAFF` member; the rest is as in §4. A dealer cannot invite farm roles, nor a farm dealer staff (`otherTenantType`).

**Inviting a farmer.** `POST /dealer/links` `{ mobile, farmerName, requestedScopes? }` (default `BATCH_STATUS`, `MORTALITY`, `ALERTS`; the own account always belongs to it).
- The number has a farm: its owner gets an SMS and a consent request (§5). It has none: an SMS to sign up, and the request as soon as that number opens a farm (`registered: false` until then).
- `status` follows the answer: `PENDING`, `ACTIVE`, `DECLINED`, `REVOKED`. `scopes` are those shared now.
- There is one link per farmer: `alreadyInvited`, `alreadyLinked` (with `linkId`). After a no or a revocation the same route asks again on the same link, and the account stays.
- The same farmer is asked at most once in 24 hours, except after a revocation; a dealer sends at most 20 invitations in 24 hours (`429 RATE_LIMITED`).
- `GET …/farmer` needs the live consent and has `alerts` only with `ALERTS`; `GET …/batches` needs `BATCH_STATUS` and has `deaths` and `mortalityPct` only with `MORTALITY`. Never costs.

**Account.** `POST /dealer/ledger`:
- `amount` is worked out from `lines` or `buyback`; sent along it must be the same (`doesNotAddUp`). `PAYMENT`, `DISCOUNT` and `ADJUSTMENT` need it. An adjustment below zero takes off the debt; it needs a `note`. `itemId` is not supported yet.
- `repayment: AT_SALE | BY_DATE` with `dueDate` belongs to a supply (D-06). `batchId` must be a batch the farm shares. `entryDate` is not in the future; there is no limit backwards.
- A buy-back `{ qtyUnits?, weightKg, unitPrice, deductions[] }` is priced per kg. When the farm has written its sale of the same animals already, the answer is `400 buybackRecorded` for `replacesEntryId`: the id of that line takes it back and puts the dealer's in its place (`buyback.farmWeightKg` shows what the farm weighed, D-07); `null` means other animals.
- Before the farm agreed for the first time: `403 CONSENT_REQUIRED`. After it stopped sharing, goods and adjustments upwards are `410 CONSENT_REVOKED` (`onlySettle`); payments, buy-backs, discounts, adjustments downwards and reversals still go in, so that the account can be settled.
- Every line has `balanceEffect`, `recordedBy` (`DEALER`, `FARMER`), `reversalOfId`, `reversedById`, `replacesEntryId`, `disputeStatus`, `disputes[]`. The answer adds `balance`, `owedBy` (`FARMER`, `DEALER`, `NONE`), `creditMarkup`, `creditMarkupPct` (`null` without a cash price) and `openDisputes`, all of the whole account. Reversed goods do not count in the markup.
- `GET /dealer/ledger?linkId=&from=&to=&limit=&cursor=` has the same figures, `openingBalance` (before `from`) and the lines, newest first, with `balanceAfter`.
- `POST …/reverse` answers with the `REVERSAL` line, dated today. Repeating it changes nothing; a reversal cannot be reversed (`409 LEDGER_ENTRY_IMMUTABLE`). An open dispute about the line is settled as `CORRECTED`.
- `POST …/dispute-resolution` `{ resolution: KEPT | CORRECTED, note }`.

**Not yet:** a push or SMS to the farmer about a new line (D-06; no step contains it), a credit limit and the alert `DEALER_CREDIT_DUE`, batch profit for a dealer with the scope `PROFIT`, the expected harvest date (B34).

---

## 23. Dealer Accounts (farmer side)

| Method | Path | Purpose | Roles | Release | Frame |
|---|---|---|---|---|---|
| GET | `/dealer-accounts` | My linked dealers + balances | OWNER, ACCOUNTANT; MANAGER without balances | MVP | W-75 |
| GET | `/dealer-accounts/{linkId}/ledger` | Same lines the dealer sees | OWNER, ACCOUNTANT | MVP | M-121 |
| POST | `/dealer-accounts/{linkId}/ledger` | Farmer records a payment to dealer | OWNER, ACCOUNTANT | MVP | |
| POST | `/dealer-ledger-entries/{entryId}/dispute` | `{ note }` | OWNER | MVP | FR-DLR-06 |
| GET | `/dealer-accounts/{linkId}/credit-cost?batchId=` | Effective cost of credit | OWNER | MVP | FR-DLR-09 |

### 23.1 As built (B33)
- **`GET /dealer-accounts`** → `[{ linkId, dealerName, district, upazila, status, linkedAt, balance, owedBy }]`, also dealers that only asked. A manager needs it to choose the dealer of a batch or a sale and gets `balance: null`.
- **`GET /dealer-accounts/{linkId}/ledger`** is exactly what the dealer gets (§22.2), also after the farm stopped sharing (AC-16, AC-17).
- **`POST /dealer-ledger-entries/{entryId}/dispute`** `{ note }`: for a line of the dealer that was not reversed (`ownLine`, `reversed`), one open dispute at a time (`alreadyOpen`; the same note again is fine). The balance stays until the dealer corrects the line.
- Not yet: the farmer's own payment and the cost of credit (B34).

---

## 24. Programmes and Field Agents (R1.0)

| Method | Path | Purpose | Roles | Frame |
|---|---|---|---|---|
| GET/PATCH | `/programmes/current` | Programme profile, sponsor, dates, licence count | PROGRAMME_MANAGER | P-01 |
| GET/POST | `/programmes/current/agents` | Agents | PROGRAMME_MANAGER | P-02 |
| GET | `/programmes/current/enrolments` | | PROGRAMME_MANAGER, FIELD_AGENT (own) | P-02 |
| POST | `/programmes/current/enrolments` | `{ farmerMobile, farmerName, consentType: ON_SCREEN \| PAPER_PHOTO, consentMediaId?, agentUserId }` | FIELD_AGENT, PROGRAMME_MANAGER | M-134 |
| PATCH | `/enrolments/{id}` | Reassign agent / status | PROGRAMME_MANAGER | P-02 |
| GET | `/programmes/current/dashboard?groupBy=AGENT\|UPAZILA\|COHORT` | Completeness, mortality, FCR, survival, profit distribution | PROGRAMME_MANAGER | P-03 |
| POST | `/programmes/current/donor-report` | → job (XLSX/PDF) | PROGRAMME_MANAGER | P-04 |
| GET | `/agent/visit-list` | Ordered by alerts and days since last record | FIELD_AGENT | M-133 |
| GET/POST | `/agent/visits` | `{ id, farmId, visitedAt, lat, lng, durationMin, notes, photoMediaIds[] }` | FIELD_AGENT | M-136, P-05 |
| GET | `/programmes/current/licences` · POST `/assign` · `/transfer` | Bulk seats | PROGRAMME_MANAGER | P-01 |

Agent writes to farmer data go through the normal endpoints (e.g. `POST /batches/{id}/daily-records`) with `X-Tenant-Id` = the farmer's tenant and `source: "AGENT"`; access requires consent scope `RECORD_ON_BEHALF`.

---

## 25. Traceability and Compliance (R1.0 unless noted)

| Method | Path | Purpose | Roles | Frame |
|---|---|---|---|---|
| POST | `/sales/{saleId}/trace-code` | `{ sharedFields: [DISTRICT, SPECIES, PLACEMENT_DATE, SALE_DATE, VACCINATIONS, WITHDRAWAL_STATEMENT] }` | OWNER | M-139, W-77 |
| GET | `/trace-codes` · PATCH `/trace-codes/{id}` | | OWNER | W-77 |
| GET | `/sales/{saleId}/trace-report` | Full internal trace | OWNER | FR-TRC-01 |
| GET | `/compliance/farm-register.pdf?farmId=&from=&to=` | DLS/DoF register | OWNER, MANAGER | FR-TRC-05 (R1.0) |
| GET | `/batches/{batchId}/claims/antibiotic-free` | Eligibility + supporting records | OWNER | FR-TRC-03 |

Public page: see §34.

---

## 26. Offline Sync

Full protocol: `SyncProtocol.md`; what the server does today is in its §14. Built in B18. The three calls need a login and no `X-Tenant-Id`: they cover every tenant of the user. Summary:

| Method | Path | Purpose | Release |
|---|---|---|---|
| POST | `/sync/push` | Push outbox operations (idempotent by op ID and record ID) | MVP |
| GET | `/sync/pull?since=<token>&limit=500` | Incremental changes for the user's farms (and consented farms) | MVP |
| GET | `/sync/status?since=<token>` | Server time, protocol version, minimum app version, catalog version, `fullResyncRequired` for the token | MVP |

### 26.1 `POST /sync/push`
```json
{
  "deviceId": "…",
  "protocolVersion": 1,
  "clientTime": "2026-12-18T09:20:00Z",
  "ops": [
    { "opId": "0193…a1", "entity": "daily_record", "op": "UPSERT", "id": "0193c1…",
      "tenantId": "…", "baseVersion": null, "payload": { "batchId": "…", "recordDate": "2026-12-18", "mortality": 3, "…": "…" } },
    { "opId": "0193…a2", "entity": "mortality_detail", "op": "INSERT", "id": "…", "tenantId": "…", "payload": { "…": "…" } }
  ]
}
```
```json
// 200
{
  "data": {
    "results": [
      { "opId": "0193…a1", "status": "APPLIED", "id": "0193c1…", "serverVersion": 1, "warnings": [] },
      { "opId": "0193…a2", "status": "DUPLICATE", "id": "…", "serverVersion": 2 }
    ],
    "serverToken": "s_000000000004f2a1",
    "serverTime": "2026-12-18T09:20:01Z",
    "clientTimeSkew": false
  }
}
```
Per-op `status`: `APPLIED`, `DUPLICATE`, `MERGED`, `CONFLICT_FLAGGED`, `REJECTED` (with `error.code`). One rejected op never fails the batch. At most 500 ops and 2 MB. Another device than that of the token is `401`; an unknown `protocolVersion` is `400`. `serverToken` is not a pull token.

### 26.2 `GET /sync/pull`
```json
{
  "data": {
    "changes": [
      { "entity": "batch", "id": "…", "op": "UPSERT", "version": 4, "seq": 324258, "row": { "…": "…" } },
      { "entity": "daily_record", "id": "…", "op": "DELETE", "version": 2, "seq": 324259 }
    ],
    "nextToken": "s_000000000004f3c0.9c1e6a0b7d42",
    "hasMore": true,
    "fullResync": false,
    "revokedScopes": [ { "tenantId": "…", "reason": "CONSENT_REVOKED" } ],
    "catalogVersion": "2026-12-10.3",
    "minAppVersion": "1.0.0"
  }
}
```
`fullResync: true` means the token no longer fits (the access changed): delete the synced rows, keep the outbox, and apply from this page on. `reason` is `CONSENT_REVOKED` or `ACCESS_ENDED`.

---

## 27. Media Uploads

Resumable, chunked (FR-SYN-06). Images are compressed on device before upload (max 1600 px long edge, JPEG q≈70).

| Method | Path | Purpose | Release |
|---|---|---|---|
| POST | `/media/uploads` | Start or continue `{ id, fileName?, mimeType, sizeBytes, sha256, purpose: MORTALITY\|SYMPTOM\|RECEIPT\|CONSENT\|LOSS\|PREPARATION\|AVATAR }` → `{ uploadId, mediaId, status, chunkSize, totalChunks, uploadedChunks[] }` | MVP (B17) |
| PUT | `/media/uploads/{uploadId}/chunks/{index}` | One chunk (256 KB, the last one the rest) as `application/octet-stream` → `{ uploadedChunks[] }` | MVP (B17) |
| POST | `/media/uploads/{uploadId}/complete` | Verify hash, check type and size, move to storage → `{ mediaId }` | MVP (B17) |
| GET | `/media/{mediaId}` | Short-lived signed URL (redirect 302) | MVP (B17) |
| GET | `/media/{mediaId}/thumb` | Thumbnail (JPEG, 320 px), the same way; images only | MVP (B17) |

Allowed: `image/jpeg`, `image/png`, `image/webp` (≤ 10 MB), `video/mp4` (≤ 30 s, ≤ 15 MB), `application/pdf` (≤ 10 MB). Rejected types → `400 MEDIA_TYPE_NOT_ALLOWED` (NFR-SEC-09).

As built in B17:

- **`id`** is the client's id of the file; records name it, before or after the upload. The same request again continues the upload: send the chunks missing in `uploadedChunks`, in any order. `status: READY` means nothing is left to send. Other content under the id is `409 DUPLICATE_CLIENT_ID`.
- **`purpose`** decides who may upload and see the file. `MORTALITY` (upload: `daily.create`) and `SYMPTOM` (upload: `disease.log`, view: `disease.view`; B25) work so far; the others are `400` `notSupportedYet` until their records are built.
- **`complete`** answers `400` with `chunks` `missing` (and the list) or `sha256` `mismatch` (send all again). `MEDIA_TYPE_NOT_ALLOWED` with `contentMismatch`, `unreadable` or `tooLong` is final: the upload is `REJECTED`. Repeating a finished upload is safe.
- **Stored image:** written anew, upright, at most 4096 px, without metadata (place, device); only `LOSS` keeps it as evidence. More than 50 megapixels is `unreadable`. Videos and PDFs are stored as sent, with their metadata.
- **Access** follows the record that names the file: its farm and unit, and `daily.view` for deaths. Until a record of the uploader names it, only the uploader sees it (`404` for others). A file that is not there yet is `404` `notReady` with its `status`.
- **Link:** works for 5 minutes and needs no login. Locally the `Location` is a path of this API (`/api/v1/storage/file?…`), so it works from an emulator or a phone too, and it answers `Range` requests.
- **Abandoned uploads (B22):** 24 hours after the last request (start, chunk or complete) the nightly cleanup deletes an unfinished upload with its chunks. Its `uploadId` is then `404`; starting again with the same file `id` works. Finished files are never touched.
- **Not yet:** the limit of 120 chunks per minute (§35).

---

## 28. Billing and Subscriptions

| Method | Path | Purpose | Roles | Release | Frame |
|---|---|---|---|---|---|
| GET | `/billing/plans` | Plans available to the tenant type | Any | MVP | M-137, W-62 |
| GET | `/billing/subscription` | Current plan, status (`ACTIVE`, `GRACE`, `READ_ONLY`), period end, per-batch charges | OWNER | MVP | W-62, W-65 |
| POST | `/billing/checkout` | `{ planId, batchId?, method: BKASH\|NAGAD\|CARD\|BANK }` → `{ paymentId, redirectUrl \| bankInstructions }` | OWNER | MVP | M-138, W-63 |
| GET | `/billing/payments/{paymentId}` | Status polling after redirect | OWNER | MVP | |
| POST | `/billing/payment-links/sms` | Send one-tap MFS payment link by SMS | OWNER, system | MVP | FR-BIL-03 |
| POST | `/billing/redeem` | Redeem partner code or sponsored seat code | OWNER | MVP | FR-BIL-05 |
| GET | `/billing/invoices` · `/billing/invoices/{id}.pdf` | VAT-compliant invoices with BIN | OWNER, ACCOUNTANT | MVP | FR-BIL-06 / W-64 |

Plan enforcement: every write checks the entitlement service; violations return `402 FEATURE_LOCKED` or `402 PLAN_LIMIT_REACHED` with `{ upgradeOptions[] }` (X-19).

---

## 29. Imports and Opening Balances (R1.0 except opening balances)

| Method | Path | Purpose | Release |
|---|---|---|---|
| GET | `/imports/templates/{type}.xlsx` | `BATCHES`, `SUPPLIERS`, `BUYERS`, `STOCK` | R1.0 |
| POST | `/imports` | Upload file (multipart) `{ type }` → validation job | R1.0 |
| GET | `/imports/{id}` | Row-level errors (FR-IMP-02) | R1.0 |
| POST | `/imports/{id}/commit` | Commit valid rows | R1.0 |
| POST | `/opening-balances` | `{ stock[], suppliers[], buyers[], dealers[], cash }` | MVP |

---

## 30. Audit, Support, Analytics

| Method | Path | Purpose | Roles | Release | Frame |
|---|---|---|---|---|---|
| GET | `/audit-logs?entity=&entityId=&userId=&from=&to=&action=` | Immutable log | OWNER, MANAGER, ACCOUNTANT | MVP | W-66 |
| GET/POST | `/support/tickets` | User opens ticket `{ subject, body, channel, screen }` | Any | MVP | M-120, W-76 |
| GET | `/support/help-content?screen=M-40` | Video + text help per screen | Any | MVP | FR-OPS-01 |
| POST | `/analytics/events` | Batch of events `{ events: [{ event, ts, props }] }` — props must not contain money values | Any | MVP | FR-OPS-03 |
| GET/POST | `/surveys/pending` · `/surveys/{id}/responses` | Post-batch survey | Any | R1.0 | FR-OPS-05 |

---

## 31. Webhooks (inbound)

Not under user auth; verified by provider signature or shared secret + IP allowlist.

| Method | Path | Source | Purpose |
|---|---|---|---|
| POST | `/webhooks/sms/inbound` | SMS aggregator | Inbound replies: `DAM` (price), daily draft `"3 2.5"`, agent-entry objection (S-02, S-06, S-08) |
| POST | `/webhooks/sms/dlr` | SMS aggregator | Delivery reports |
| POST | `/webhooks/payments/bkash` | bKash | Payment callback |
| POST | `/webhooks/payments/nagad` | Nagad | Payment callback |
| POST | `/webhooks/payments/sslcommerz` | SSLCommerz | IPN |
| POST | `/webhooks/fcm/…` | — | (none; FCM is outbound only) |

All webhook handlers are idempotent on the provider's transaction ID.

---

## 32. Contract-Company Portal (R1.0)

Tenant type `CONTRACT_COMPANY`, role `CONTRACT_OFFICER`; consent-scoped.

| Method | Path | Purpose | Frame |
|---|---|---|---|
| POST | `/contract-portal/auth/token` | Scoped token login | C-01 |
| GET | `/contract-portal/farms` | Contracted farms | C-02 |
| GET | `/contract-portal/farms/{farmId}/daily-records` | Read-only | C-03 |
| GET | `/contract-portal/farms/{farmId}/alerts` | | C-04 |
| GET | `/contract-portal/settlements` | Board | C-05 |
| GET | `/contract-portal/consent-notices` | Revocations | C-06 |

---

## 33. Super-Admin Console

Prefix `/admin`. Requires `SUPER_ADMIN` (or `EXPERT_REVIEWER` where noted), MFA session, and (at launch) IP allowlist. Every call is audited.

| Method | Path | Purpose | Frame |
|---|---|---|---|
| POST | `/admin/auth/login` · `/admin/auth/mfa/verify` | Password + TOTP | SA-01 |
| GET | `/admin/tenants?q=&type=&status=` · GET `/admin/tenants/{id}` · PATCH (status, plan override) | Tenant list & usage | SA-02 |
| CRUD | `/admin/species`, `/admin/breeds` | | SA-03 |
| CRUD | `/admin/templates` · POST `/admin/templates/{id}/versions` · POST `/admin/templates/{id}/versions/{v}/submit` | Template editor (draft → submitted) | SA-04 |
| CRUD | `/admin/symptoms`, `/admin/mortality-causes` | | SA-05 |
| CRUD | `/admin/water-ranges`, `/admin/feed-tables` | | SA-06 |
| CRUD | `/admin/products` · POST `/admin/products/{id}/withdrawal/approve` (EXPERT_REVIEWER) | Drug & withdrawal DB | SA-07 |
| CRUD | `/admin/knowledge` | | SA-08 |
| CRUD | `/admin/alert-rules` | Defaults | SA-09 |
| CRUD | `/admin/plans` | Plans & pricing | SA-10 |
| CRUD | `/admin/partner-codes` · `/admin/sponsored-licences` | | SA-11 |
| GET | `/admin/audit-logs` · POST `/admin/support-sessions` | Platform audit, consented support session | SA-12 |
| GET | `/admin/sms/usage` · `/admin/sms/failures` | | SA-13 |
| GET | `/admin/approvals` · POST `/admin/approvals/{id}/approve` · `/reject` (EXPERT_REVIEWER) | Template approval queue | SA-14 |
| GET | `/admin/benchmarks/cohorts` | | SA-15 (R1.0) |
| CRUD | `/admin/price-sources` · GET `/admin/prices/moderation` · POST `/admin/prices/{id}/reject` | | SA-16 |
| CRUD | `/admin/heat-thresholds` | THI formula & bands | SA-17 |
| CRUD | `/admin/restricted-substances` | | SA-18 |
| GET | `/admin/analytics/funnels?groupBy=CHANNEL\|PARTNER\|DISTRICT\|SEGMENT` | Activation, completeness, retention, conversion | SA-19 |
| GET/PATCH | `/admin/tickets` | Support tickets | SA-20 |
| GET | `/admin/churn-risk` | | SA-21 |
| CRUD | `/admin/sms-templates` | Bangla/English SMS templates | S-01 |
| GET/POST/DELETE | `/admin/prototype-testers` · POST `/admin/prototype-testers/{id}/reset-code` | Prototype only (deferred with hosting, not in the code now): invite testers; `POST` body `{ mobile, note, expiresInDays }` → `{ id, code }` (code shown once) | PT-01 (web `/admin/prototype-testers`) |
| GET | `/admin/system/usage` | DB size, storage per bucket, Redis memory, queue depths, failed jobs, last cron runs, against free-tier limits | PT-02 (web `/admin/system`) |

---

## 34. Public Endpoints

| Method | Path | Purpose | Notes |
|---|---|---|---|
| GET | `/api/v1/health` | Liveness + `SELECT 1` + Redis `PING`; returns `{ status, version, env, pdfRenderer, checks }` | No auth; when hosted, pinged every 5 min by UptimeRobot (keeps the free tier awake) |
| GET | `/api/v1/ready` | Readiness (DB, Redis) | Internal only |
| POST | `/api/v1/internal/cron/tick` | Run due cron slots (`BackgroundJobsAndIntegrations.md` §2) | Header `X-Cron-Secret`; when hosted, called hourly by GitHub Actions (deferred); locally the in-process timer runs the slots. B22: `200 { taken: [{ job, slot, status }] }`; `401` with a wrong secret or when `CRON_SECRET` is not set |
| GET | `/api/v1/openapi.json` | OpenAPI spec | Enabled in local/prototype; disabled in production unless `EXPOSE_OPENAPI=true` |
| GET | `/t/{traceCode}` | Buyer trace page data (R1.0) | Served by web app; data from `GET /api/v1/public/trace/{code}`; only farmer-approved fields; unguessable 10-char code; rate-limited; cached 5 min (NFR-SEC-11) |
| GET | `/api/v1/public/prices?district=` | Optional public price widget | Aggregated only |

---

## 35. Rate Limits (NFR-SEC-06)

| Endpoint group | Limit |
|---|---|
| `/auth/otp/*` | 3 per mobile per 10 min; 10 per IP per hour |
| `/auth/login/password`, `/auth/recovery-code/redeem` | 10 per IP per 15 min; account lock after 5 failures |
| `/sync/push` | 30 per device per minute; ≤ 500 ops per call; body ≤ 2 MB |
| `/sync/pull` | 60 per device per minute |
| `/media/uploads/*` | 120 chunks per device per minute |
| `/public/trace/*` | 30 per IP per minute |
| All other authenticated | 300 per user per minute |

Responses include `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`.

---

## 36. Endpoint ↔ Frame Map (most used)

| Frame | Screen | Primary endpoints |
|---|---|---|
| M-03/M-04 | Mobile login | `POST /auth/otp/request`, `POST /auth/otp/verify` |
| M-09–M-13 | Setup wizard | `POST /farms`, `POST /farms/{id}/units`, `POST /batches`, `POST /inventory/purchases` |
| M-16 / W-05 | Home dashboard | `GET /dashboard`, `GET /alerts`, `GET /schedule-tasks?due=TODAY`, `GET /prices`, `GET /weather` |
| M-32 / W-16 | Batch dashboard | `GET /batches/{id}`, `GET /batches/{id}/kpis` |
| M-40 | Daily entry | local DB → `POST /sync/push` (online: `POST /batches/{id}/daily-records`), `GET …/prefill` |
| M-48 | Add purchase | `POST /inventory/purchases` |
| M-56 | Vaccination record | `POST /batches/{id}/health-events`, `POST /schedule-tasks/{id}/complete` |
| M-81/M-82 | Sale + withdrawal | `POST /batches/{id}/sales/preflight`, `POST /batches/{id}/sales` |
| M-89 / W-45 | Batch profit | `GET /batches/{id}/profit` |
| M-104 / W-61 | Market prices | `GET /prices`, `POST /prices/reports` |
| M-118 | Dealer consent | `GET /consent-requests`, `POST /consent-requests/{id}/accept` |
| M-121 / W-75 | Dealer ledger (farmer) | `GET /dealer-accounts/{linkId}/ledger`, `POST /dealer-ledger-entries/{id}/dispute` |
| M-122 | Heat alert | `GET /farms/{id}/heat-risk`, `POST /alerts/{id}/checklist` |
| D-03 | Dealer portfolio | `GET /dealer/portfolio` |
| D-05–D-07 | Dealer ledger | `GET /dealer/ledger`, `POST /dealer/ledger` |
| W-62/W-63 | Billing | `GET /billing/plans`, `POST /billing/checkout` |
| SA-04/SA-14 | Templates | `/admin/templates/*`, `/admin/approvals/*` |

---

## 37. SRS v1.0 API Expansion

All endpoints below use the existing `/api/v1` envelope, tenant context, cursor pagination, decimal-string values, optimistic versioning, RBAC, RLS, audit and idempotency conventions. Android clients may queue operational writes; payment verification, entitlement activation, posted-period administration and platform administration remain server-authoritative.

### 37.1 Common livestock

| Method | Path | Purpose |
|---|---|---|
| `GET/POST` | `/livestock/animals` | Search/register cattle, goats and sheep under permanent UUIDs |
| `GET/PATCH` | `/livestock/animals/{animalId}` | Profile and authorized effective-dated correction |
| `POST` | `/livestock/animals/{animalId}/identifiers` | Tag/QR/RFID/external identifier history |
| `GET/POST` | `/livestock/groups` | Herd/flock/production-group management |
| `POST` | `/livestock/groups/{groupId}/members` | Effective-dated membership change |
| `POST` | `/livestock/movements` | Farm/unit/group/ownership/purpose transfer |
| `POST` | `/livestock/animals/{animalId}/weights` | Measured/estimated weight and BCS |
| `POST` | `/livestock/animals/{animalId}/valuations` | Non-ledger market valuation |
| `POST` | `/livestock/animals/{animalId}/dispositions` | Sale/transfer/retirement/culling/mortality lifecycle closure |

### 37.2 Reproduction, birth and offspring

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/livestock/animals/{animalId}/heat-observations` | Species-aware heat record |
| `POST` | `/livestock/animals/{animalId}/breeding-services` | Natural service or AI |
| `POST` | `/livestock/animals/{animalId}/pregnancy-checks` | Diagnosis and monitoring |
| `POST` | `/livestock/animals/{animalId}/birth-events` | Atomic calving/kidding/lambing with multiple outcomes |
| `POST` | `/livestock/animals/{animalId}/newborn-care` | Colostrum, nursing, orphan and health records |
| `POST` | `/livestock/animals/{animalId}/weaning-records` | Feeding transition, weight and assignment |
| `GET` | `/livestock/pedigree/{animalId}` | Pedigree plus completeness/relationship warnings |

`POST .../birth-events` requires an `Idempotency-Key` and client `opId`. A retry returns the original result. A logically competing birth is `409 UNIQUE_BUSINESS_CONFLICT`, never merged.

### 37.3 Goat, sheep, grazing, dairy and wool

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/dashboards/goats` · `/dashboards/sheep` | Species and purpose dashboards |
| `GET/POST` | `/pastures` · `/grazing-records` | Pasture rotation and measured/estimated grazing |
| `GET/POST` | `/fattening-cycles` | Cattle/goat/sheep individual or group cycles |
| `GET/POST` | `/wool/shearings` | Optional sheep shearing production |
| `GET/POST` | `/wool/lots` · `/wool/movements` | Wool storage, processing, waste and traceability |
| `POST` | `/wool/sales` | Wool stock, invoice, receivable and profit effects |
| `GET/POST` | `/livestock/lactations` · `/livestock/milk-sessions` | Shared dairy service for enabled cattle/goat/sheep activities |

### 37.4 ERP operations

| Method | Path | Purpose |
|---|---|---|
| `GET/POST` | `/procurement/purchase-requests` · `/purchase-orders` | Procurement approval flow |
| `POST` | `/procurement/goods-receipts` | Idempotent stock/animal/asset receipt and payable source |
| `GET/POST` | `/procurement/purchase-invoices` · `/purchase-returns` | Supplier invoice, variance and reversal |
| `GET/POST` | `/customers` · `/sales-orders` · `/sales-invoices` | Unified product/animal sales and receivables |
| `GET/POST` | `/workforce/employees` · `/attendance` · `/tasks` | Workforce operations |
| `GET/POST` | `/workforce/payroll` | Payroll approval, payment and cost allocation |
| `GET/POST` | `/assets` · `/assets/{assetId}/maintenance` | Asset lifecycle and maintenance |
| `GET/POST` | `/accounting/accounts` · `/journals` | Chart of accounts and controlled journal posting |
| `POST` | `/accounting/periods/{periodId}/close` | Authorized close; online/server only |
| `GET` | `/accounting/reports/{code}` | P&L, balance sheet, cash flow, trial balance and subledgers |

### 37.5 Subscription and restricted platform administration

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/billing/plans` | Configurable versioned plans and entitlements |
| `POST` | `/billing/subscriptions/{id}/change` | Upgrade/downgrade/scheduled change |
| `POST` | `/billing/payments/{id}/verify` | Gateway/manual verification; server only |
| `GET` | `/me/entitlements` | Effective limits/features and denial reasons |
| `GET/POST` | `/platform/plans` · `/platform/entitlements` | Restricted plan administration |
| `GET/PATCH` | `/platform/tenants/{tenantId}` | Tenant lifecycle without implicit private-data access |
| `POST` | `/platform/support-access-requests` | Request explicit tenant-approved access |
| `POST` | `/platform/support-access-grants/{id}/revoke` | Immediate revocation and audit |
| `GET` | `/platform/health` · `/platform/jobs` · `/platform/backups` | Redacted operational monitoring |

### 37.6 Added error codes

`ANIMAL_DUPLICATE`, `IDENTIFIER_REUSED`, `ANCESTRY_CYCLE`, `PREGNANCY_OVERLAP`, `BIRTH_CONFLICT`, `OFFSPRING_DUPLICATE`, `GROUP_ASSIGNMENT_OVERLAP`, `PRODUCT_BALANCE_INVALID`, `JOURNAL_UNBALANCED`, `PERIOD_CLOSED`, `SOURCE_ALREADY_POSTED`, `ENTITLEMENT_REQUIRED`, `PAYMENT_NOT_VERIFIED`, and `SUPPORT_GRANT_REQUIRED` shall have stable Bangla/English messages and machine-readable details.
