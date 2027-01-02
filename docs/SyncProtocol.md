# KhamarPro — Offline Sync Protocol

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | Sync protocol v1 / Doc 1.15 (3 Jan 2027) — `dealer_link` and `dealer_ledger_entry` as built in B33. The protocol version stays 1 (Sync protocol v1 / Doc 1.14 (2 Jan 2027) — `consent` and the markers of revoked consents as built in B32. The protocol version stays 1 (Sync protocol v1 / Doc 1.13 (1 Jan 2027) — `expense`, payments to suppliers and the cancelling of a purchase as built in B29. The protocol version stays 1 (Sync protocol v1 / Doc 1.12 (31 Dec 2026) — `buyer`, `sale` and `payment` as built in B28; a wrong sale or payment is cancelled (§6.3). The protocol version stays 1 (Sync protocol v1 / Doc 1.11 (31 Dec 2026) — `escalatedAt` in `alert` (B27); a member without any farm gets no rows of a farm. The protocol version stays 1 (Sync protocol v1 / Doc 1.10 (31 Dec 2026) — `alert` as built in B26. The protocol version stays 1 (Sync protocol v1 / Doc 1.9 (30 Dec 2026) — `DISEASE` in `health_event` (B25). The protocol version stays 1 (Sync protocol v1 / Doc 1.8 (30 Dec 2026) — withdrawal fields in `health_event` and `batch_kpi` rows (B24). The protocol version stays 1 (Sync protocol v1 / Doc 1.7 (30 Dec 2026) — `health_event` and `schedule_task` as built in B23. The protocol version stays 1 (Sync protocol v1 / Doc 1.6 (30 Dec 2026) — §14 processed op ids are deleted after 30 days (B22). The protocol version stays 1 (Sync protocol v1 / Doc 1.5 (30 Dec 2026) — §3 and §14.1 stock adjustments, and feed that a daily entry takes from the stock (B21). The protocol version stays 1 (Sync protocol v1 / Doc 1.4 (30 Dec 2026) — §3 and §14.1 suppliers, items, purchases and stock (B20). The protocol version stays 1 (Sync protocol v1 / Doc 1.3 (30 Dec 2026) — §14.1 weight samples sync (B19). The protocol version stays 1 (Sync protocol v1 / Doc 1.2 (30 Dec 2026) — §14.3: a correction made offline is judged by the day it was made (`clientEditedAt`), decided by the owner. The protocol version stays 1 (Sync protocol v1 / Doc 1.1 (29 Dec 2026) — §14 the backend as built in B18: entities, results, conflicts, pull token, waiting for open writers. The protocol version stays 1 (Sync protocol v1 / Doc 1.0.1 (26 Dec 2026: §8 wake-up note also covers a restarting local API; protocol unchanged) · Doc 1.0 (12 Dec 2026)))))))))))))))) |
| Source | SRS FR-SYN-01–08, §10.3, NFR-PRF-03, NFR-PRF-07, NFR-PRF-09, NFR-SEC-10 |
| Implemented by | Backend `sync` module; Mobile `core/sync` |

---

## 1. Goals

1. Every daily workflow works fully offline for ≥ 14 days (field agent: 300 farms).
2. Sync is **idempotent**: retrying a push never duplicates a record (AC-03).
3. Concurrent offline edits merge predictably (AC-04).
4. 200 pending records sync in ≤ 20 s on 3G (NFR-PRF-03).
5. Revoked consent removes data from devices on next pull (NFR-SEC-10).
6. Server is the source of truth for derived values (population, FCR, stock, profit).

---

## 2. Model

```
 Mobile                                       Backend
┌───────────────────────────┐               ┌───────────────────────────────┐
│ UI ──write──▶ Local DB    │               │                               │
│              (SQLCipher)  │  POST /push   │  SyncService.applyOps()       │
│              + Outbox ────┼──────────────▶│   ├─ idempotency (op_id)      │
│                           │◀──results─────┤   ├─ entity handler (rules)   │
│ Pull worker ◀─────────────┼── GET /pull ──┤   └─ bumps sync_seq           │
│   applies changes         │   (token)     │  ChangeFeed (sync_seq > token)│
└───────────────────────────┘               └───────────────────────────────┘
```

- **Local-first writes:** UI writes the row to the local DB **and** an outbox op in the same local transaction.
- **Client IDs:** every syncable row has a UUID v7 primary key generated on the device. The server uses the same ID. This makes inserts idempotent (FR-SYN-03).
- **Change feed:** every syncable server row has `sync_seq BIGINT` set from a global sequence on each insert/update/soft-delete. The pull token is the last `sync_seq` the device has applied.

---

## 3. Syncable Entities

| Entity key | Direction | Merge class | Notes |
|---|---|---|---|
| `farm`, `unit` | ↕ | LWW-FIELD | Mostly created online by owner; editable offline |
| `batch` | ↕ | LWW-FIELD | Creation offline allowed; server assigns `code` |
| `stocking_line` | ↕ | APPEND | |
| `daily_record` | ↕ | DAILY-MERGE | See §6.2 |
| `mortality_detail` | ↕ | APPEND | |
| `sample` | ↕ | APPEND | |
| `water_reading` | ↕ | APPEND | R1.0 |
| `egg_record` | ↕ | DAILY-MERGE | R1.0 |
| `health_event` | ↕ | APPEND | Cancelled online only (B23). The server fills in `withdrawalDays`, `withdrawalUntil` and `withdrawalVerified` (B24); a device does not send them. Diseases go only to members with `disease.view` (B25) |
| `schedule_task` | ↕ | STATE | Made by the server; the device sends actions (B23, §14.3) |
| `inventory_item` | ↕ | LWW-FIELD | |
| `stock_balance` | ↓ | SERVER | Stock of an item on a farm |
| `stock_lot` | ↓ | SERVER | Server creates from purchases; device mirrors |
| `stock_movement` | ↓ | SERVER | Made by the server; never overwritten |
| `stock_adjustment` | ↕ | APPEND | Approved online |
| `purchase` | ↕ | APPEND-FIN | `ACTION { action: "CANCEL", reason }` by the owner (B29). `paid` and `due` change with payments |
| `sale` | ↕ | APPEND-FIN | B28. `INSERT` with `batchId`; `ACTION { action: "CANCEL", reason }`. `paid` and `due` come from the server and change with payments |
| `payment` | ↕ | APPEND-FIN | B28. As `sale`; `allocations` come from the server. Only with `finance.view` |
| `expense` | ↕ | APPEND-FIN | B29. `INSERT`; `ACTION` `CANCEL` instead of edits. Pulled with `expense.view`, the amount only with `finance.view`. Without the shares: they change every day; ask `GET /expenses/{id}` |
| `supplier`, `buyer` | ↕ | LWW-FIELD | |
| `power_outage` | ↕ | LWW-FIELD | |
| `loss_event` | ↕ | APPEND | R1.0 |
| `agent_visit` | ↑ | APPEND | R1.0 |
| `dealer_ledger_entry` | ↕ | APPEND-FIN | B33. Immutable (BR-11); the same row goes to both sides. `INSERT` by the dealer; the owner of the farm sends `ACTION { action: "DISPUTE", note }`. Only with `dealer_account.view`. A reversal or a dispute sends the line again with a new `version`. The balance is the sum of `balanceEffect` |
| `alert` | ↓ (+ ack ↑) | STATE | Created by the server. Actions (B26): `ACK`, `SNOOZE` `{ until }`, `RESOLVE` `{ note? }`, `CHECK` `{ itemKey, done }`, each with `clientCreatedAt`; the user and the device are kept (FR-ALT-12). On an alert that is resolved already they are applied without effect. Resolved alerts are sent for 30 days; types the role may not read are not sent. `escalatedAt` since B27 |
| `consent` | ↓ | SERVER | B32. To the owner only; changed online. `status` is as of the pull: the device checks `expiresAt` itself |
| `dealer_link` | ↓ | SERVER | B33. To both sides; each sees who the other one is. Changed online. It stays after a revocation, as does the account |
| `market_price` | ↓ | SERVER | Last 7 days for user's district(s) |
| `weather_snapshot` | ↓ | SERVER | Latest per farm |
| `template_snapshot`, catalogs | ↓ | SERVER | Via catalog version, not the change feed |
| `media` | ↑ (separate) | — | Resumable upload, §9 |

---

## 4. Push

### 4.1 Request

`POST /api/v1/sync/push` — body ≤ 2 MB, ≤ 500 ops.

```json
{
  "deviceId": "0193…dev",
  "protocolVersion": 1,
  "clientTime": "2026-12-18T09:20:00Z",
  "ops": [
    {
      "opId": "0193…op1",
      "entity": "daily_record",
      "op": "UPSERT",
      "id": "0193…rec",
      "tenantId": "0193…ten",
      "baseVersion": null,
      "changedFields": ["mortality", "feed", "tempC"],
      "payload": { "batchId": "…", "recordDate": "2026-12-18", "mortality": 3, "culls": 0,
                   "feed": [{ "itemId": "…", "qty": "2.5", "qtyUnit": "BAG" }],
                   "tempC": "33.0", "humidityPct": "78", "source": "WORKER_APP",
                   "enteredBy": "0193…usr", "clientCreatedAt": "2026-12-18T04:02:11Z" }
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `opId` | Unique per op (UUID v7). Server stores processed op IDs for 30 days → duplicate ops return `DUPLICATE` |
| `op` | `INSERT`, `UPSERT`, `UPDATE`, `DELETE` (soft), `ACTION` (e.g. `{"action":"ACK"}` on alert) |
| `baseVersion` | Server version the device last saw (null for new). Used for LWW-FIELD conflict detection |
| `changedFields` | For UPDATE/UPSERT: only these fields are applied |

### 4.2 Ordering

- The device sends ops **in outbox order**. The server applies them **sequentially** within the request.
- Dependencies (e.g. `batch` before its `daily_record`) are satisfied by outbox order. If a parent is missing, the op returns `REJECTED / PARENT_MISSING` and the device retries it after the parent succeeds.
- Each op is applied in its own DB transaction (one failure doesn't roll back others).

### 4.3 Response

```json
{
  "data": {
    "results": [
      { "opId": "0193…op1", "status": "MERGED", "id": "0193…rec", "serverVersion": 3,
        "warnings": [{ "code": "CONFLICT_FLAGGED" }], "serverRow": { "…": "…" } }
    ],
    "serverToken": "s_000000000004f2a1",
    "serverTime": "2026-12-18T09:20:01Z",
    "clientTimeSkew": false
  }
}
```

| status | Device action |
|---|---|
| `APPLIED` | Remove op from outbox; store `serverVersion` |
| `DUPLICATE` | Remove op (already applied earlier) |
| `MERGED` | Remove op; replace local row with `serverRow` |
| `CONFLICT_FLAGGED` | Remove op; replace local row with `serverRow`; show conflict chip to manager |
| `REJECTED` | Keep row, mark `syncError` with `error.code`; show in Sync Status (M-23). Retry only for retryable codes |

Retryable rejections: `PARENT_MISSING`, `TEMPORARY_UNAVAILABLE`, `RATE_LIMITED`. Non-retryable: `POPULATION_EXCEEDED`, `FORBIDDEN_*`, `CONSENT_REVOKED`, `BATCH_CLOSED`, `VALIDATION_FAILED` → user must fix or discard (with confirmation).

---

## 5. Pull

`GET /api/v1/sync/pull?since=<token>&limit=500`

- `since` omitted or `0` = bootstrap (full scoped snapshot, paginated).
- Server returns changes with `sync_seq > since`, ordered by `sync_seq`, limited to:
  - the user's tenant(s) and assigned farms/units (FR-SYN-04),
  - plus consented farmer tenants for dealers/agents, filtered by scope,
  - plus reference data (prices for the user's districts, weather for their farms).
- `hasMore: true` → call again with `nextToken` immediately.
- Closed batches older than 180 days are excluded from bootstrap for workers and agents (storage, NFR-PRF-08); owners get them on demand via online screens.

```json
{
  "data": {
    "changes": [
      { "entity": "batch", "id": "…", "op": "UPSERT", "version": 4, "seq": 324258, "row": { "…": "…" } },
      { "entity": "daily_record", "id": "…", "op": "DELETE", "version": 2, "seq": 324259 }
    ],
    "nextToken": "s_000000000004f3c0.9c1e6a0b7d42",
    "hasMore": false,
    "fullResync": false,
    "revokedScopes": [ { "tenantId": "…", "reason": "CONSENT_REVOKED" } ],
    "catalogVersion": "2026-12-10.3",
    "minAppVersion": "1.0.0"
  }
}
```

Device applies changes in one local transaction per page and stores `nextToken` only after commit.

**Local rows with pending outbox ops are not overwritten by pull** (the pending op will be reconciled by the push result).

`revokedScopes` → device deletes all local rows for that tenant (and its media cache) immediately.

---

## 6. Conflict Rules (FR-SYN-05)

### 6.1 Merge classes

| Class | Rule |
|---|---|
| `APPEND` | Insert-only. Same ID twice = duplicate. Different IDs = both kept |
| `APPEND-FIN` | Like APPEND; additionally never overwritten. Corrections are reversing entries (stock, money, ledger) |
| `LWW-FIELD` | Per-field last-write-wins using server receive order. If `baseVersion < serverVersion` and the same field was changed since `baseVersion` → apply, set `conflictFlag=true`, keep previous value in `conflict_log` |
| `DAILY-MERGE` | See 6.2 |
| `STATE` | Allowed transitions only (e.g. task `PENDING → DONE`); illegal transitions rejected |
| `SERVER` | Device cannot write |

### 6.2 Daily record merge

A daily record is keyed by `(batchId, recordDate)` **per source entry** (`id`).

When a second device pushes a different `id` for the same `(batchId, recordDate)`:

| Field | Rule |
|---|---|
| `mortality`, `culls`, `mortalityDetails` | **Added** together (each entry is a separate event) — AC-04 |
| `feed` lines | **Added** together (each worker reports feed they gave) |
| `tempC`, `humidityPct`, `waterL` | **Last write wins**, `conflictFlag=true` |
| `notes` | Concatenated with author prefix |
| `tasksDone` | Union |

The server keeps both source entries (`daily_record_entry` rows) and a computed `daily_record` aggregate. The pull returns the aggregate plus entries. Population validation (BR-01) runs on the **aggregate**; if the second entry would make population negative, it is `REJECTED / POPULATION_EXCEEDED`.

### 6.3 Financial and stock

Never merged or overwritten. A device-side edit of a sale, purchase, payment, expense, or stock adjustment becomes a **reversal + new entry** pair, generated by the device as two ops.

**As built (B28, B29)** for `sale`, `payment`, `purchase` and `expense`: the first op is an `ACTION` `CANCEL` with a reason, the second an `INSERT` with a new id. The cancelled record stays, marked, and no reversal row is made. An `INSERT` before its buyer or supplier has arrived is `PARENT_MISSING`.

---

## 7. Derived Values

Device recomputes population, mortality %, FCR, feed days, and batch cost to date locally after each write using the shared formulas (`DomainModelAndBusinessRules.md`). After pull, server values in `batch_kpi` replace local ones. If they differ by more than rounding, the device logs `kpi_mismatch` (analytics, no money values) for investigation.

---

## 8. Scheduling and Battery

| Trigger | Action |
|---|---|
| Write while online | Push within 5 s (debounced) |
| Connectivity regained | Push then pull |
| App foreground | Pull if last pull > 5 min |
| Periodic background (`expo-background-task`, Android WorkManager underneath) | Every 30 min when network available; constraint `batteryNotLow` |
| Manual "Sync now" (M-23) | Push + pull, ignores battery constraint |
| Battery < 15% | Pause background sync unless forced (NFR-PRF-09) |

Backoff on failure: 5 s, 15 s, 60 s, 5 min, 15 min (cap), with jitter.

**Server wake-up.** The API may be slow to answer: restarting or out of Wi-Fi range on the local stack now, or asleep on a free host later (`FreeTierDeployment.md` §8). Before a sync run that follows more than 10 minutes without a successful call, the client calls `GET /api/v1/health` with a 60 s timeout and shows "সার্ভার চালু হচ্ছে…" ("Server is starting…"). A 502/503/504 or timeout during wake-up is retryable and does not count as a sync error shown to the user unless it persists past the third backoff step. Local data is never blocked: the outbox simply waits.

Warnings (FR-SYN-07): show banner when last successful sync > 7 days; red banner > 12 days; "local storage nearly full" when DB > 120 MB.

---

## 9. Media

Media is uploaded separately from records (FR-SYN-06):

1. Device compresses image (≤ 1600 px, JPEG q≈70, strip EXIF except GPS/time for loss events).
2. Record payload references `photoMediaIds[]` (client UUIDs).
3. Media queue uploads via `POST /media/uploads` → chunks → `complete` (resumable, 256 KB chunks).
4. Setting "media on Wi-Fi only" defers step 3.
5. After upload success, the local file is evicted after 7 days (NFR-PRF-08); a thumbnail is kept.
6. Server accepts records whose media is not yet uploaded; media shows as "pending" until complete.

---

## 10. Security

- Push/pull require a valid access token; device ID must match the refresh-token binding.
- Server re-validates **every** op against RBAC, farm assignment, and consent scope; the client is never trusted.
- Local DB encrypted with SQLCipher; key in Android Keystore via `expo-secure-store`; one DB file per account on shared devices (FR-USR-07, NFR-SEC-12).
- Logout: outbox must be empty or the user confirms data loss (FR-SYN-08).

---

## 11. Versioning

`protocolVersion` in push. The server supports the current and previous version. Breaking protocol changes require a forced app update via `minAppVersion`.

---

## 12. Test Scenarios (both sides)

| # | Scenario | Expected |
|---|---|---|
| S1 | 20 records offline, push interrupted after 12, retry | Server has exactly 20 (AC-03) |
| S2 | Two devices record mortality 3 and 2 for same shed/day | Aggregate 5, conflict flag (AC-04) |
| S3 | Device B mortality would exceed population after A synced | B's op REJECTED POPULATION_EXCEEDED; user sees fix prompt |
| S4 | Consent revoked while dealer device offline | Next pull returns `revokedScopes`; local data purged |
| S5 | 200 ops on throttled 3G (750 kbps, 300 ms RTT) | ≤ 20 s (NFR-PRF-03) |
| S6 | Batch closed on web while worker offline adds a record | Op REJECTED BATCH_CLOSED; shown in sync errors |
| S7 | Same op sent twice (network timeout after server commit) | Second returns DUPLICATE |
| S8 | Device clock wrong by 2 days | Server uses `recordDate` from payload but flags `clientTimeSkew` > 1 day |
| S9 | 14 days offline, then sync | All ops apply; warning banners shown during offline period |
| S10 | Logout with pending ops | Blocked with confirmation dialog |

---

## 13. SRS v1.0 Sync Expansion

### 13.1 Additional syncable domains

The Android local database and push/pull protocol include livestock animals/identifiers/groups/movements/weights, goat and sheep reproduction, pregnancy, birth/offspring, newborn care, weaning, grazing, fattening, enabled dairy/wool, procurement drafts/receipts, workforce attendance/tasks/payroll drafts, assets/maintenance, and authorized accounting source documents.

### 13.2 Merge classes

- `LWW-FIELD`: eligible descriptive animal, employee, asset and draft fields with conflict history.
- `APPEND`: weights, observations, health, grazing, maintenance and non-financial evidence.
- `UNIQUE-BUSINESS`: active identifier, pregnancy outcome, birth event/offspring, logical milk/shearing session and exclusive group assignment; conflicts are quarantined for review.
- `APPEND-FIN`: product movements, goods receipts, invoices, payments, payroll postings, animal cost/disposition, wool/milk sales and journals; correction is reversal only.
- `STATE`: lifecycle, task, purchase order, payroll and accounting period transitions with server-validated transition tables.
- `SERVER`: payment verification, subscription activation, entitlement decisions, platform administration, posted-period changes and support-grant approval.

### 13.3 Dependency ordering

Parent entities precede children: animal before identifier/group membership; pregnancy before birth; birth before offspring/newborn care; product lot before movement/sale; order before receipt/invoice; payroll before posting. Missing dependencies return `PARENT_MISSING` and remain retryable. A batch may contain independent operations; one failure does not roll back unrelated operations.

### 13.4 Added invariants

- A retried birth creates no duplicate calf, kid or lamb.
- Conflicting birth, parentage, active pregnancy or exclusive assignment is never silently last-write-wins.
- Product, payroll, procurement and journal sources use stable source keys and post once.
- Entitlement and verified-payment results are pulled from the server; clients show pending while offline.
- Revoked support or cross-tenant scope is purged on the next pull using `revokedScopes`.

### 13.5 Added scenarios

| ID | Scenario | Expected |
|---|---|---|
| S11 | Goat kidding with three live offspring is retried after timeout | One birth and three permanent offspring; retry `DUPLICATE` |
| S12 | Two devices record competing lambing events | One accepted or both quarantined per review policy; never summed |
| S13 | Group movement conflicts with an exclusive location | `GROUP_ASSIGNMENT_OVERLAP`; user reconciles |
| S14 | Wool sale retries after server commit | One movement, invoice and journal source |
| S15 | Goods receipt arrives before purchase order pull | `PARENT_MISSING`, dependency retry after pull |
| S16 | Payroll approval created offline | Remains draft/pending; server authorization required to post |
| S17 | Subscription payment attempted offline | No activation; pending until server verification |
| S18 | Platform support grant expires while cached | Next request denied; next pull purges scope |

---

## 14. As Built in B18 (backend)

Where this section is more exact than the sections above, it describes the running server.

### 14.1 What syncs now

| Entity | Push | Pull | Notes |
|---|---|---|---|
| `farm` | INSERT, UPDATE, UPSERT, DELETE | yes | The only entity that can be deleted through the sync |
| `unit` | INSERT, UPDATE, UPSERT, ACTION | yes | `farmId` in the payload. Status: `{ "action": "CHANGE_STATUS", "status", "note" }` |
| `batch` | INSERT, UPDATE, UPSERT | yes | `unitId` in the payload. Closing and adjusting stay online |
| `daily_record` | INSERT, UPDATE, UPSERT | yes | One entry, not the day. `batchId` in the payload |
| `mortality_detail` | INSERT | inside the entry | `entryId` in the payload. `serverVersion` is that of the entry |
| `power_outage` | INSERT, UPDATE, UPSERT | yes | `farmId` in the payload |
| `sample` | INSERT, UPSERT | yes | `batchId` in the payload. Only added, never changed. The row holds what was weighed; age, target and biomass are left to the device, because they follow the batch |
| `supplier`, `inventory_item` | INSERT, UPSERT, UPDATE | yes | Merged field by field. Suppliers go to members with `supplier.view`, items to those with `stock.view` |
| `purchase` | INSERT, UPSERT, ACTION | yes | With its lines in the payload. Only added, or cancelled (B29). Waits (`PARENT_MISSING`) for the farm, the supplier and the items. Pulled with `supplier.view` |
| `stock_lot`, `stock_movement`, `stock_balance` | no | yes | Made by the server from the purchases, the daily entries and the adjustments. The id of a balance is `<itemId>:<farmId>` |
| `stock_adjustment` | INSERT, UPSERT | yes | Waits (`PARENT_MISSING`) for the farm and the item. Approving and rejecting stay online. Pulled with `stock.view` |
| `batch_kpi` | no | yes | Server figures; the id is that of the batch |
| `daily_record_day` | no | yes | The merged day; the id is `<batchId>:<recordDate>` |

The other entities of §3 and §13 join with the step that builds them. Payload fields and checks are those of the REST request of the same record. An op or entity that is not supported is `VALIDATION_FAILED` with `notSupported`. Since B21 a daily entry waits for the items its feed names. An entry with more feed than there is in stock is `REJECTED` with `INSUFFICIENT_STOCK`; the user gives a reason (`negativeStockOverride` in the payload) and the device sends it again. The same field goes with an UPDATE. Since B20 a batch waits for its `sourceSupplierId` as well.

### 14.2 Push results

- **Request.** `deviceId` must be the device of the access token (`401`), and `protocolVersion` must be 1 (`400`). No `X-Tenant-Id`: every op names its tenant and is checked against the user's access there. Each op is also checked on its own, so a malformed op is `REJECTED` and the others go on.
- **Only applied ops are remembered**, in the transaction that saves the record. The same `opId` again is `DUPLICATE`. A rejected op keeps its `opId` and may be sent again. An `opId` used for another record, device or tenant is `VALIDATION_FAILED` with `taken`.
- **The same record under a new `opId`** is `DUPLICATE` too, when its content is the same. Only a `mortality_detail` answers `APPLIED` again; nothing is saved twice.
- **`PARENT_MISSING`** (retryable): the parent, or the record of an UPDATE, DELETE or ACTION, has not arrived. A farm or unit that exists but is not assigned to the user is `FORBIDDEN_FARM`; REST answers 404 there. A deleted parent is `NOT_FOUND`.
- **`TEMPORARY_UNAVAILABLE`** (retryable): an unexpected failure. Nothing of the op was saved.
- **`serverRow`** comes with `MERGED`, `CONFLICT_FLAGGED` and a new batch (its code and template are set by the server). Money is left out without `finance.view`.
- **`serverToken`** marks the end of the feed. It is **not** a pull token: only `nextToken` is.
- **`clientTimeSkew`** is `true` when `clientTime` is more than one day off (S8).

### 14.3 Conflicts, field by field

- An UPDATE applies the fields in `changedFields`. Without it, all payload fields that may change are applied. `reason` is passed on and never compared. `baseVersion: null` means version 1, the one the device's own INSERT made.
- Changes this device made itself since `baseVersion` are no conflict.
- Somebody else changed **other** fields: `MERGED`.
- Somebody else changed the **same** field to a different value: the new value is saved, the status is `CONFLICT_FLAGGED`, and the replaced value is kept in `conflict_log`. There is no endpoint that lists conflicts yet.
- `mortalityDetails` in an edit counts as conflicting when somebody else changed the entry in any way.
- **Daily entries** of several devices for one day stay apart and are added up (§6.2). The second one is `MERGED` with the warning `CONFLICT_FLAGGED`. A late entry carries the warning `LATE_ENTRY`. `enteredBy`, when sent, must be the signed-in user.
- **A correction is judged by the day it was made,** not the day it arrives (owner's decision, 30 Dec 2026). A worker may correct only their own entry, on its own day. The device sends the time of the correction in the payload: `clientEditedAt` with an UPDATE of `daily_record` or `power_outage`, `clientCreatedAt` with a `mortality_detail`. The server believes a time in the last 14 days that is not in the future; otherwise, or without it, the time of arrival counts and a past day is `FORBIDDEN_ROLE` with `pastDay`. **The device must always send it.** It is a remark: never listed in `changedFields`, never compared.
- A correction that arrives late still counts as the last write. When somebody else corrected the same field in between, it is `CONFLICT_FLAGGED` and the replaced value is kept. A closed batch stays closed (`BATCH_CLOSED`).

- **Tasks (B23)** are changed with `op: "ACTION"` and the payload `{ action: "COMPLETE", healthEventId? }`, `{ action: "RESCHEDULE", newDueDate, reason }` or `{ action: "SKIP", reason }`, each with `clientCreatedAt`. The first to finish a task wins; a second one is refused with `alreadyDone`. A vaccination is best sent as one `health_event` with `scheduleTaskId`: then two phones cannot take the vaccine out of the stock twice. `overdue` is not in the row; the device works it out from `dueDate`. A record of an item, or an action with a record, that has not arrived is `PARENT_MISSING`.

### 14.4 Pull

- One pull covers **all tenants** of the user (memberships and vet access), each with the role, farms and units the user has there. There is no `scope` parameter.
- The token is `s_<15 hex digits>.<12 hex digits>`: the position in the feed and a fingerprint of the access. When the access changes, or the database is older than the token, the answer has `fullResync: true` and starts from the beginning. The device then deletes its synced rows, **not the outbox**, and applies the pages.
- `revokedScopes` has the reason `ACCESS_ENDED` (membership or access ended) or `CONSENT_REVOKED`. The second is read from `revocation_marker`, which a revocation writes in the same transaction (B32).
- **Data of consented farms is not in the pull yet.** The step that adds it must put the consents (scopes and farms) into the fingerprint of the access, so a narrowed consent starts a full resync.
- `limit` is 1–500. `seq` is a number. `DELETE` has no `row`.
- **No change is missed.** A row gets its number before it is committed. The pull therefore waits until the writers that were open have ended, at most about 10 seconds; after that it answers `503 TEMPORARY_UNAVAILABLE`.
- Within one bootstrap a child can come before a parent that was edited later. The device should check references only when `hasMore` is `false`.
- For workers and vets, batches closed more than 180 days ago are left out, with their days and figures.
- Prices and weather join with their steps.

### 14.5 Status

`GET /sync/status` returns `serverTime`, `protocolVersion`, `minAppVersion`, `catalogVersion` and `fullResyncRequired`. The last one needs the stored token in `since`.

### 14.6 Not built yet

The rate limits (30 pushes and 60 pulls per device and minute) and the entities of later steps. Since B22 the nightly cleanup deletes processed op ids after 30 days.
