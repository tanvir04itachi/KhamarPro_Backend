# KhamarPro — Domain Model and Business Rules

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.9 (1 Jan 2027) — §5.1 and §5.9 profit as built in B30 (1.8 (1 Jan 2027) — §5.9 cost allocation as built: day by day (B29); §5.8 a cancelled purchase (1.7 (31 Dec 2026) — §6 `WITHDRAWAL_CONFLICT` and sold animals in the alerts (B28) (1.6 (31 Dec 2026) — §6 escalation as built in B27 (1.5 (31 Dec 2026) — §6 how the alerts of B26 are judged; `NOTIFIABLE_DISEASE`, `SAMPLING_DUE` (1.4 (30 Dec 2026) — `SymptomSeverity` and `OfficeKind` as built in B25 (1.3 (30 Dec 2026) — `TaskStatus` and `HealthRoute` as built in B23 (1.2 (30 Dec 2026) — §5.8 costing as built in B21 (1.1 (28 Dec 2026) — §2 `SpeciesGroup`, `TemplateStatus`, `ScheduleItemType` (B13) (1.0 (SRS-aligned baseline, 15 Dec 2026)))))))))) |
| Source | SRS v1.0 §1.4, §7, §8 and the consolidated domain requirements |
| Used by | Backend (source of truth for computed values), Mobile (local recomputation for instant feedback), Web (display only) |

> The backend computes the authoritative value for every KPI. The mobile app recomputes the same values locally so the farmer sees them offline (SRS §10.3). Both use **one implementation**: the `@khamarpro/shared` TypeScript package (`SharedPackage.md`), which must pass the test vectors in §7. The web app never re-implements formulas; it shows server values.

> All biological numbers (targets, thresholds, bands) are configurable defaults that must be reviewed by the expert owner. Do not hard-code them.

---

## 1. Ubiquitous Language

| Term (code name) | Bangla | Meaning |
|---|---|---|
| Tenant (`tenant`) | — | A customer account: a farm owner/company, a dealer shop, a programme, a contract company, or the platform |
| Farm (`farm`) | খামার | A physical site with units |
| Unit (`unit`) | শেড / পুকুর / ঘের | Shed (poultry house), pond, or gher |
| Batch (`batch`) | ব্যাচ | One production cycle in a unit, placement/stocking to final sale. Layers: long-lived flock. Fish rolling culture: never auto-closed |
| Stocking line (`stocking_line`) | — | One species stocked into a batch. Poultry batches have exactly one; polyculture ponds have several |
| Daily record (`daily_record`) | দৈনিক হিসাব | Mortality, culls, feed, water, temperature, humidity, notes for one batch on one date |
| Sample (`sample`) | ওজন নমুনা | Weighing of N animals to get average weight |
| Population (`population`) | জীবিত | Derived: never stored as an editable field |
| DOC | বাচ্চা | Day-old chick |
| Fingerling | পোনা | Young fish |
| Baki | বাকি | Credit balance / due |
| Dealer link (`dealer_link`) | — | Consented relationship between a dealer tenant and a farmer tenant |
| Consent (`consent`) | সম্মতি | Farmer-granted, revocable, scoped access for another tenant |
| Withdrawal period | ওষুধ বিরতি | Days after medicine during which the product must not be sold |
| Agent entry | — | A record entered by a field agent or dealer on a farmer's behalf; unconfirmed until confirmed or 7 days pass (BR-15) |

---

## 2. Enumerations (shared across all apps)

```text
TenantType        FARM | DEALER | PROGRAMME | CONTRACT_COMPANY | PLATFORM
Role              OWNER | MANAGER | WORKER | VET | ACCOUNTANT | CONTRACT_OFFICER | SUPPLIER | CO_OWNER
                  | DEALER_ADMIN | DEALER_STAFF | FIELD_AGENT | PROGRAMME_MANAGER
                  | SUPPORT_AGENT | SUPER_ADMIN | EXPERT_REVIEWER
FarmType          POULTRY | FISH | MIXED
UnitType          SHED | POND | GHER
UnitStatus        EMPTY | PREPARING | ACTIVE | CLEANING | RESTING | MAINTENANCE
AreaUnit          DECIMAL | BIGHA | SQFT | SQM | HECTARE
SpeciesCategory   BROILER | SONALI | LAYER | DUCK | QUAIL | FISH | SHRIMP
SpeciesGroup      POULTRY | FISH (SHRIMP belongs to FISH)
TemplateStatus    DRAFT | SUBMITTED | APPROVED | RETIRED
ScheduleItemType  VACCINATION | TREATMENT | SAMPLING | CHECK
BatchStatus       ACTIVE | CLOSED | CANCELLED
CultureMode       SINGLE_CYCLE | ROLLING
FundingType       CASH | DEALER_CREDIT | CONTRACT
BatchStage        BROODING | GROWING | FINISHING | PRE_LAY | LAYING | POST_PEAK | CULLING
                  | NURSING | GROW_OUT | HARVEST
EntrySource       OWNER_APP | WORKER_APP | WEB | AGENT | DEALER | SMS | IMPORT
QtyUnit           KG | G | BAG | SCOOP | LITRE | ML | PIECE | DOZEN | HALI | TRAY | MAUND | SEER | VIAL | DOSE
ItemCategory      FEED | MEDICINE | VACCINE | DISINFECTANT | LIME | FERTILIZER | LITTER | FUEL | PROBIOTIC | MINERAL | OTHER
MovementType      PURCHASE | CONSUME | TRANSFER_OUT | TRANSFER_IN | ADJUST | MIX_PRODUCE | MIX_CONSUME | OPENING
CostingMethod     WAVG | FIFO
HealthEventType   VACCINATION | TREATMENT | DISEASE | POST_MORTEM | LAB | PREVENTIVE
TaskStatus        PENDING | DONE | SKIPPED        (moved = PENDING with a new date; overdue is worked out)
HealthRoute       DRINKING_WATER | FEED | EYE_DROP | NOSE_DROP | SPRAY | INJECTION | WING_WEB | POND_WATER | OTHER
SymptomSeverity   MILD | MODERATE | SEVERE
OfficeKind        LIVESTOCK | FISHERIES
ProductType       LIVE_BIRD | LIVE_FISH | EGG | SPENT_HEN | LITTER | FEED_BAG | OTHER
PricingUnit       PER_KG | PER_PIECE | PER_DOZEN | PER_HUNDRED | PER_MAUND
SaleChannel       DIRECT | DEALER_BUYBACK | ARATDAR | CONTRACT
DeductionType     SHRINKAGE | COMMISSION | TOLL | TRANSPORT | OTHER
BuyerType         PAIKAR | ARATDAR | DEALER | COMPANY | RETAIL | OTHER
PaymentMethod     CASH | BKASH | NAGAD | BANK | CARD | DEALER_OFFSET
ExpenseCategory   DOC | FINGERLING | FEED | MEDICINE | VACCINE | LABOUR | ELECTRICITY | FUEL | WATER | LIME_FERTILIZER
                  | LITTER | LEASE | REPAIR | TRANSPORT | INSURANCE | INTEREST | OTHER
AllocationRule    DIRECT | DAYS | AREA | POP_DAYS
DealerLedgerType  CREDIT_SUPPLY | PAYMENT | BUYBACK | DISCOUNT | ADJUSTMENT | REVERSAL
DisputeStatus     NONE | OPEN | RESOLVED
ConsentScope      BATCH_STATUS | MORTALITY | ALERTS | DAILY_RECORDS | HEALTH | PROFIT | LEDGER_SELF
                  | RECORD_ON_BEHALF | SUPPORT_SCREENS
AlertSeverity     INFO | WARNING | CRITICAL
AlertStatus       OPEN | ACKNOWLEDGED | SNOOZED | RESOLVED
HeatBand          NORMAL | ALERT | DANGER | EMERGENCY
LossType          HEATWAVE | FLOOD | CYCLONE | DISEASE | THEFT | POWER_FAILURE | OTHER
SubscriptionState TRIAL | ACTIVE | GRACE | READ_ONLY | CANCELLED
PlanType          FREE | PER_BATCH | MONTHLY | ANNUAL | SPONSORED
```

Enum changes are API changes: add values only (never rename or remove in v1), and clients must handle unknown values gracefully (show "অন্যান্য / Other").

---

## 3. Entity Map (summary)

Full columns: `Backend/DatabaseSchema.md`.

```
Tenant 1─* Farm 1─* Unit 1─* Batch 1─* StockingLine
Batch 1─* DailyRecord 1─* MortalityDetail
Batch 1─* Sample, WaterReading(unit), EggRecord, HealthEvent, ScheduleTask, Sale, Expense(direct)
InventoryItem 1─* StockLot 1─* StockMovement        Purchase 1─* StockLot; Purchase *─1 Supplier
Sale *─1 Buyer;  Payment ─ allocations → Sale | Purchase | DealerLedgerEntry
Dealer(Tenant) 1─* DealerLink *─1 Farmer(Tenant);  DealerLink 1─* DealerLedgerEntry
Programme(Tenant) 1─* ProgrammeEnrolment *─1 Farmer(Tenant)
Tenant 1─* Consent (grantee: dealer | programme | contract company | vet | support)
Farm 1─* PowerOutage, LossEvent, Worker;  Unit 1─* Lease;  Farm|Unit 1─* Ownership
Sale 1─0..1 TraceCode
Every write ─→ AuditLog
```

---

## 4. Invariants (enforced server-side; mirrored on mobile)

| ID | Invariant | Where enforced |
|---|---|---|
| INV-01 | `population = initialQty + restockedQty − Σmortality − Σculls − Σsold − ΣtransferredOut + ΣtransferredIn − Σlost ≥ 0` | Service + DB check on write (BR-01, §7.3) |
| INV-02 | A batch cannot close while population > 0 (BR-02) | `BatchService.close` |
| INV-03 | One `ACTIVE` batch per unit unless `unit.allowMultipleActiveBatches` (FR-BAT-05) | Partial unique index |
| INV-04 | Stock levels are derived from lots and movements; movements are append-only | No UPDATE/DELETE on `stock_movement` |
| INV-05 | Consumption ≤ stock unless `negativeStockOverride` with reason (BR-03) | `StockService.consume` |
| INV-06 | Sale within approved withdrawal period → blocked or owner override with reason (BR-04, FR-HLT-18) | `SalesService` |
| INV-07 | Dealer ledger entries are append-only; correction = `REVERSAL` entry (BR-11) | DB trigger rejects UPDATE/DELETE |
| INV-08 | Ownership shares total exactly 100.00 (§7.3) | `OwnershipService.replace` |
| INV-09 | Closed batch is read-only except authorized adjustments with audit (AC-13) | Guard on all batch child writes |
| INV-10 | Template copied into the batch at creation; later template changes need owner acceptance (BR-06) | `batch.template_snapshot` JSONB |
| INV-11 | Money `NUMERIC(15,2)`; weight `NUMERIC(12,3)` kg; counts integer; no floats for money anywhere | Schema + DTO validation |
| INV-12 | All timestamps stored UTC; business dates are Asia/Dhaka dates | Conventions |
| INV-13 | Daily record uniqueness: one per (batch, date, source entry). Multiple workers' mortality entries merge by addition (FR-SYN-05) | Sync merge rules |

---

## 5. Formulas

Decimal arithmetic everywhere (`decimal.js` through `@khamarpro/shared` in backend, web and mobile; Postgres NUMERIC in the database). Round only for display, using **half-up**. Persist full precision for intermediate values; round persisted money to 2 dp.

### 5.1 Poultry (SRS §8.1)

```text
population            = initialQty − cumMortality − cumCulls − unitsSold (± transfers, losses)
mortalityPct          = (cumMortality + cumCulls) / initialQty × 100
livabilityPct         = 100 − mortalityPct
cumFeedKg             = Σ daily feedKg
liveWeightProducedKg  = Σ sale settlementWeightKg + (population × latestAvgWeightKg)       [open batch]
                      = Σ sale settlementWeightKg                                          [closed batch]
fcr                   = cumFeedKg / liveWeightProducedKg
epef                  = (livabilityPct × avgWeightKg × 100) / (ageDays × fcr)
dailyGainG            = (avgWeightEnd − avgWeightStart) × 1000 / days
costPerKg             = totalCost / liveWeightSoldKg
breakEvenPricePerKg   = costPerKg
ageDays               = recordDate − startDate   (day of placement = 0; configurable to 1 per template)
```
`avgWeightKg` for EPEF on a closed batch = `liveWeightSoldKg / unitsSold`.

**While a batch runs (B30)** `costPerKg` is `totalCost / liveWeightProducedKg` and the cost per animal is `totalCost / (unitsSold + population)`. Both are estimates; after closing only what was sold counts.

### 5.2 Fish (SRS §8.3, §8.6a)

```text
survivalPct           = finalCount / initialStocked × 100
biomassKg             = estimatedPopulation × avgWeightKg
fcr (single species)  = totalFeedKg / (finalBiomass − initialBiomass)
SGR (%/day)           = (ln(finalWeight) − ln(initialWeight)) / days × 100
stockingDensity       = count / areaDecimals
dailyFeedKg           = biomassKg × feedingRatePct / 100        (rate from feed table by species, size, temp)
pondBiomassKg         = Σ_s (population_s × avgWeight_s)
pondFcr               = totalFeedKg / (harvestedKg + currentBiomass − initialBiomass − restockedBiomass)
speciesFeedShare_s    = biomass_s / pondBiomass   (at latest sampling)
rollingPeriodProfit   = revenueInPeriod − costsInPeriod ± ΔstandingBiomassValue (optional)
```

### 5.3 Layers (SRS §8.5)

```text
hdpPct                = eggsToday / hensAliveAtStartOfDay × 100
henHousedPct          = cumEggs / hensHoused × 100   (per period)
feedPerDozenKg        = feedKg / (eggs / 12)
eggMassGPerHenDay     = eggsPerHenPerDay × avgEggWeightG
costPerDozen          = periodCost / (eggs / 12)
```

### 5.4 Uniformity

```text
mean                  = Σw / n
cvPct                 = stddev_sample(w) / mean × 100       (n ≥ 2; null otherwise)
```

### 5.5 Dealer Credit (SRS §8.6a)

```text
creditMarkup          = Σ (creditPrice − cashPrice) × qty         (only lines with cashPrice)
creditMarkupPct       = creditMarkup / Σ (cashPrice × qty) × 100
dealerNetBalance      = Σ CREDIT_SUPPLY − Σ PAYMENT − Σ BUYBACK − Σ DISCOUNT ± Σ ADJUSTMENT ∓ REVERSAL
                        (positive = farmer owes dealer)
```

### 5.6 Profit Share

```text
partnerProfit         = periodProfit × sharePct / 100   (or per agreed fixed terms)
partnerPayable        = partnerProfit + capitalReturned − drawings
```

### 5.7 Heat Stress (placeholder; expert-owned, SRS §8.6b)

```text
THI = 0.8 × T + (RH / 100) × (T − 14.4) + 46.4        T °C, RH %
band = first band in config[species][ageBand] where THI ≥ band.min   → NORMAL | ALERT | DANGER | EMERGENCY
forecastRisk = max THI over next 24–72 h → band
```
The formula itself is configurable (SA-17); implement it as a strategy keyed by `formulaId`.

### 5.8 Inventory Costing (FR-INV-08)

- **WAVG:** on each purchase, `avgCost = (qtyOnHand × avgCost + qtyIn × unitCostIn) / (qtyOnHand + qtyIn)`; consumption costed at current `avgCost`.
- **FIFO:** consume from oldest lot with `qtyRemaining > 0`; split across lots; cost = Σ lotQty × lotUnitCost.
- Lot unit cost includes the line's share of transport and discount, allocated by line value.
- `feedDaysRemaining = qtyOnHandKg / avg(daily feedKg over last 3 recorded days)`.
- **As built in B21:** both methods use up the oldest lot first; the method decides only the cost. The average is computed from the exact value of the stock, and the last consumption takes the whole rest, so the values of all movements add up to the value of the stock.
- **Used without stock (BR-03):** costed at the last known average. The next goods cover it, oldest use first, and it gets their cost.
- **Cancelled purchase (B29):** the history of the item on the farm is worked out again without its goods, and only the differences are booked. Old movements stay.

### 5.9 Cost Allocation (SRS §8.6)

| Category default | Rule | Formula for batch b |
|---|---|---|
| Direct (DOC, feed, medicine) | `DIRECT` | Assigned to the batch |
| Electricity, salaries | `POP_DAYS` | `cost × popDays_b / Σ popDays` within the period |
| Lease | `DAYS` | `cost × activeDays_b / leaseDays` (unit empty days → idle cost) |
| Rent shared across units | `AREA` | `cost × area_unit(b) / Σ area` |
| Generator fuel (outage) | `POP_DAYS` | Across batches active on that farm on outage days |
| Polyculture shared pond cost | by biomass share | `speciesFeedShare_s` |

**As built (B29):**
- A cost has a period, by default the month it was paid in. Only its days up to today are shared: `cost × days passed / days of the period`.
- `DAYS`: a day costs `cost / days of the period`, shared equally by the batches of that day. A day without a batch is idle cost.
- `AREA`: `area_unit(b) × activeDays_b` instead of the area alone, so that a batch of ten days does not pay for a month.
- `POP_DAYS` is the default for every category but `LEASE`. With it and with `AREA` the days without animals fall on the batches of the other days.
- The parts are rounded to the paisa and add up exactly (TV-18). Polyculture waits for B48.

`popDays_b = Σ_days population_b(day)`. Profit modes: `DIRECT` (direct costs only) and `FULL` (incl. allocated overhead). Direct is everything recorded for the batch itself: animals, goods from the stock and its own expenses. **Closing (B30):** the costs at closing are kept, the share of common costs as soon as it is worked out. The profit always uses the costs of today and shows the difference.

### 5.10 Unit Conversions (SRS Appendix D; configurable per item/region)

| From | To | Factor |
|---|---|---|
| 1 decimal (shotok) | m² | 40.4686 |
| 100 decimals | hectare | 0.404686 |
| 1 bigha (default, configurable by region) | decimals | 33 |
| 1 maund | kg | 37.3242 |
| 1 seer | kg | 0.9331 |
| 1 dozen | pieces | 12 |
| 1 hali | pieces | 4 |
| 1 tray | pieces | 30 |
| Feed bag | kg | item `packSizeKg` (25 or 50) |
| 1 sqft | m² | 0.092903 |

---

## 6. Alert Rules (defaults; SRS §8.7)

Rules are data: `{ type, speciesCategory, parameter, comparator, value, window, severity, dedupeWindowHours }`.

| Type | Default trigger | Severity |
|---|---|---|
| `MORTALITY_SPIKE` (poultry) | daily mortality > 0.5% of population **or** > 2 × 3-day avg | CRITICAL |
| `MORTALITY_SPIKE` (fish) | any mass-mortality entry or > 0.3% in a day | CRITICAL |
| `FEED_DEVIATION` | daily feed differs > 15% from template target for age | WARNING |
| `FCR_DRIFT` | cumulative FCR > target + 0.1 | WARNING |
| `WEIGHT_LAG` | avg weight < curve by > 8% | WARNING |
| `EGG_DROP` | HDP falls > 5 points vs 3-day avg | WARNING |
| `WATER_OUT_OF_RANGE` | any parameter outside species range; DO below min | CRITICAL for DO, else WARNING |
| `MISSING_ENTRY` | no daily record by cutoff (default 20:00 Asia/Dhaka) | WARNING |
| `VACCINATION_DUE` | due within 2 days and on due date | INFO |
| `VACCINATION_OVERDUE` | 1 day after due, not done | WARNING → escalate |
| `SAMPLING_DUE` | the day of a weighing in the schedule, until somebody has weighed | INFO |
| `NOTIFIABLE_DISEASE` | a disease record that may have to be reported (FR-HLT-17) | CRITICAL |
| `LOW_STOCK` | feed < 3 days remaining | WARNING |
| `EXPIRY` | medicine/vaccine expires within 30 days | INFO |
| `WITHDRAWAL_CONFLICT` | sale attempted within withdrawal: refused, or a preflight that finds one (B28). Ends when no approved period runs any more | CRITICAL |
| `HEAT_STRESS` | forecast/recorded THI ≥ ALERT band; DANGER/EMERGENCY = critical | WARNING / CRITICAL |
| `POWER_OUTAGE` | outage > 2 h in hot season (poultry) or at night for ponds with aerators | CRITICAL |
| `EXTREME_WEATHER` | official cyclone/heavy-rain/flood warning for district | CRITICAL |
| `PRICE_MOVE` | price for active species moves > 10% vs 7-day avg | INFO |
| `DEALER_CREDIT_DUE` | due within 3 days or balance > farmer-set limit | WARNING |
| `LEASE_RENEWAL` / `REGISTRATION_RENEWAL` | within 30 days | INFO |

Threshold resolution order: **batch override → farm override → tenant override → template default → platform default**. Duplicate open alerts of the same `(type, batchId)` are suppressed within `dedupeWindowHours` (default 24).

**How B26 judges them** (the owner may change these choices):
- **Sold animals (B28)** no longer count as alive, and what was sold up to the weighing counts as weight produced in `FCR_DRIFT`.
- **`MORTALITY_SPIKE`:** percentage of the animals alive that morning; the last three days are looked at. The comparison with the average counts only when all three days before were recorded and the average is at least one death a day: otherwise a single death would be an alert. Culled animals do not count. The mark "mass mortality" for fish does not exist in the entries yet, so only the percentage is used.
- **`FEED_DEVIATION`:** the last day that is over, not today; a day without any feed is not judged.
- **`FCR_DRIFT`, `WEIGHT_LAG`:** as of the last weighing, with the feed eaten until then.
- **`MISSING_ENTRY`:** looked at every full hour after the cutoff; not on the day of the placement.
- **`VACCINATION_DUE`:** new two days before, the day before and on the day.
- **`NOTIFIABLE_DISEASE`:** not for a record that is older than 14 days when it is first seen. It stays when the batch is closed.
- **One alert at a time** of a type for a batch or farm. News within the window joins an alert nobody has seen; else the old one is replaced. It ends by itself when it is no longer so, and with the batch. What a person has resolved is not raised again for the same day or task; low stock comes again after the window.

Critical alerts ignore quiet hours and escalate to OWNER/MANAGER if unacknowledged after 2 h (FR-ALT-05). As built (B27): once per alert; a snooze starts the 2 hours again when it is over, because putting it off is not taking care of it.

---

## 7. Test Vectors (must pass in `@khamarpro/shared`, used by backend AND mobile)

Store these as JSON fixtures in one place: `khamarpro-backend/packages/shared/test/fixtures/calculations/*.json`. The backend uses that package directly and mobile installs it from a `shared-vX.Y.Z` tag, so there are no copies to keep identical.

### TV-01 Broiler batch (AC-01, AC-02)
```json
{
  "input": {
    "initialQty": 1000, "docUnitCost": "40.00", "cumMortality": 38, "cumCulls": 2,
    "unitsSold": 960, "liveWeightSoldKg": "1920.000", "ageDays": 35, "cumFeedKg": "2880.000",
    "feedCost": "158400.00", "medicineCost": "8000.00", "labourCost": "10000.00", "otherCost": "7000.00",
    "salePricePerKg": "135.00"
  },
  "expected": {
    "population": 0, "mortalityPct": "4.00", "livabilityPct": "96.00",
    "fcr": "1.50", "avgWeightKg": "2.000", "epef": "365.7",
    "totalCost": "223400.00", "revenue": "259200.00", "profit": "35800.00",
    "costPerKg": "116.35", "breakEvenPricePerKg": "116.35"
  }
}
```

### TV-02 Tilapia pond (SRS §8.4)
```json
{
  "input": { "stocked": 8000, "initialAvgWeightKg": "0.005", "finalCount": 6800, "finalAvgWeightKg": "0.500",
             "feedKg": "4760.000", "areaDecimals": "50", "totalCost": "560000.00", "pricePerKg": "190.00" },
  "expected": { "initialBiomassKg": "40.000", "harvestKg": "3400.000", "survivalPct": "85.00", "fcr": "1.42",
                "stockingDensity": "160.00", "revenue": "646000.00", "profit": "86000.00", "costPerKg": "164.71" }
}
```

### TV-03 Dealer credit (AC-16)
```json
{
  "input": {
    "entries": [
      { "type": "CREDIT_SUPPLY", "qty": "50", "creditPrice": "3000.00", "cashPrice": "2850.00", "amount": "150000.00" },
      { "type": "BUYBACK", "amount": "140000.00" },
      { "type": "PAYMENT", "amount": "5000.00" }
    ]
  },
  "expected": { "creditMarkup": "7500.00", "creditMarkupPct": "5.26", "netBalance": "5000.00", "owedBy": "FARMER" }
}
```

### TV-04 Feed days remaining (AC-10)
```json
{ "input": { "qtyOnHandKg": "280.000", "last3DaysFeedKg": ["100.000", "100.000", "100.000"] },
  "expected": { "feedDaysRemaining": "2.8", "lowStockAlert": true } }
```

### TV-05 Withdrawal (AC-06)
```json
{ "input": { "treatmentDate": "2026-12-10", "durationDays": 0, "withdrawalDays": 7, "verified": true, "saleDate": "2026-12-15" },
  "expected": { "withdrawalUntil": "2026-12-17", "blocked": true } }
```

### TV-06 Sync merge (AC-04)
```json
{ "input": { "entries": [ { "device": "A", "mortality": 3 }, { "device": "B", "mortality": 2 } ] },
  "expected": { "dailyMortality": 5, "conflictFlag": true } }
```

### TV-07 THI (illustrative)
```json
{ "input": { "tempC": "34.0", "rhPct": "75" },
  "expected": { "thi": "88.30" } }
```
`0.8×34 + 0.75×(34−14.4) + 46.4 = 27.2 + 14.7 + 46.4 = 88.30`. Keep the computation unrounded; round to 2 dp only for display.

### TV-08 HDP
```json
{ "input": { "eggs": 1840, "hensAliveStartOfDay": 2000 }, "expected": { "hdpPct": "92.00" } }
```

---

## 8. Business Rules Quick Reference

| ID | Rule |
|---|---|
| BR-01 | Mortality cannot exceed current population |
| BR-02 | No close while population remains (unless recorded sold/culled/transferred/lost) |
| BR-03 | Consumption ≤ stock unless negative-stock override with reason |
| BR-04 | Sale within withdrawal period blocked or owner override with reason |
| BR-05 | Entries older than back-date window (default 3 days) need manager approval |
| BR-06 | Template updates don't change active batches without owner confirmation |
| BR-07 | Water/disease suggestions show advisory disclaimer; serious signs → contact professional |
| BR-08 | Contract settlement formulas versioned; changes apply to future batches unless both approve |
| BR-09 | Benchmark/outbreak data anonymised and opt-in only |
| BR-10 | Dealer/programme/support see farmer data only within active consent scope |
| BR-11 | Dealer ledger entries visible immediately to farmer; disputable, never deletable |
| BR-12 | Withdrawal blocking only for expert-approved products |
| BR-13 | Rolling-culture fish batches never auto-close; profit per accounting period |
| BR-14 | Show a market price only with ≥ 3 independent reports or 1 verified dealer/public source |
| BR-15 | Agent entries count for completeness; unconfirmed until owner confirms or 7 days pass |

### 8.1 Role-Based Edit Windows

| Role | Daily record edit |
|---|---|
| WORKER | Create; update own entries on the same farm-local date only |
| MANAGER | Past days with reason |
| OWNER | Past days with reason; closed batch only via adjustment |
| VET, ACCOUNTANT, CONTRACT_OFFICER | Read only |

---

## 9. SRS v1.0 Multi-Species and ERP Extension

### 9.1 Additional ubiquitous language and enums

Add `LivestockAnimal`, `LivestockGroup`, `AnimalParentage`, `AnimalMovement`, `BirthEvent`, `BirthOffspring`, `NewbornCare`, `WeaningRecord`, `GrazingRecord`, `Pasture`, `ShearingRecord`, `WoolLot`, `PurchaseOrder`, `GoodsReceipt`, `SalesInvoice`, `Account`, `JournalEntry`, `Employee`, `Payroll`, `FarmAsset`, `SubscriptionPlan`, `FeatureEntitlement`, and `SupportAccessGrant`.

Shared enums must be additive and version tolerant:

- `Species`: `CATTLE`, `GOAT`, `SHEEP` plus existing poultry/fish catalogue references.
- `ProductionPurpose`: dairy, breeding female/male, replacement, meat, fattening, wool, sale, household and configurable other.
- `BirthType`: `CALVING`, `KIDDING`, `LAMBING`; `BirthOutcome`: live, stillborn, early death, unknown.
- Independent `ReproductiveStatus`, `PregnancyStatus`, `LactationStatus`, `HealthStatus`, `CastrationStatus`, and `LifecycleStatus`.
- `ProductMovementType` covers milk, eggs, harvested fish, wool, manure and compost without merging incompatible products or lots.
- `SubscriptionState`, `PaymentVerificationState`, `EntitlementDecision`, `JournalStatus`, and `SupportAccessState` are server authoritative.

### 9.2 Entity and aggregate rules

- `LivestockAnimal` is the permanent aggregate identity for cattle, goats and sheep. Cattle compatibility models or views reference it; they do not create a second animal.
- Groups/flocks and population totals are derived from effective memberships and lifecycle events, never independent editable stock.
- One birth command owns the dam, pregnancy outcome, every offspring outcome, permanent IDs for live offspring, population delta, newborn valuation, tasks and audit transaction.
- Pedigree permits external/unknown parents but prohibits self-parentage and ancestry cycles. Relationship warnings expose missing pedigree and never claim genomic certainty.
- Live animals are biological assets, not duplicate inventory items. Products produced by animals use the shared stock movement ledger.
- Procurement, sales, payroll, asset and livestock operations post through stable source IDs to balanced journal entries exactly once.
- Subscription expiry changes entitlement state but never deletes operational, financial, file or audit data.

### 9.3 Multi-species formulas

```text
conceptionRatePct = confirmedPregnancies / validServices * 100
birthRatePct = femalesGivingBirth / femalesExposed * 100
averageLitterSize = offspringBorn / femalesGivingBirth
liveBirthRatePct = liveBorn / totalBorn * 100
offspringSurvivalPct = aliveAtMilestone / liveBorn * 100
weaningRatePct = weaned / liveBorn * 100
reproductiveIntervalDays = currentBirthDate - previousBirthDate
animalADG = (currentValidWeight - previousValidWeight) / elapsedDays
feedCostPerKgGain = attributableFeedCost / positiveWeightGain
woolClosingKg = opening + shearingIn + transferIn - sale - processingOut - transferOut - waste +/- reversal
woolProfit = netWoolRevenue - attributableShearing - processing - storage - selling - husbandry - overhead
```

Gestation profile seed values are approximately cattle 283 days, goat 150 days and sheep 147 days. They are configurable estimates with uncertainty windows and professional correction, not guaranteed dates. Missing inputs or a zero denominator return unavailable, never a fabricated zero.

### 9.4 Additional normative test vectors

| Vector | Required invariant |
|---|---|
| TV-09–TV-14 | Existing dairy, cattle reproduction, beef, milk, newborn valuation and generic livestock conflict vectors remain authoritative |
| TV-15 | Goat multiple-birth/kidding and weaning create the correct IDs, parentage, population and denominators once |
| TV-16 | Sheep lambing, survival and weaning use disclosed cohorts and denominators |
| TV-17 | Wool shearing, lot, waste, processing and sale quantities reconcile |
| TV-18 | Group feed/cost allocations plus deterministic rounding residue equal the source exactly |
| TV-19 | Operational posting creates a balanced journal once; retry is duplicate and correction is reversal |
| TV-20 | Only verified server payment activates entitlement; expiry is non-destructive |

### 9.5 Additional business invariants

1. A female cannot have overlapping active pregnancies; conflicting offline outcomes require reconciliation.
2. Every live calf, kid or lamb receives one permanent ID in the atomic birth transaction; stillbirth never increases active population.
3. Optional goat dairy, sheep wool and sheep dairy requirements are mandatory whenever the activity is enabled.
4. Product and financial movements are append-only after posting and corrected through linked reversals.
5. Internal farm/unit/group/stock/asset transfers produce no external revenue or profit.
6. Platform administrators have no implicit access to tenant-private data; an exceptional grant is explicit, scoped, expiring and tenant-visible.
