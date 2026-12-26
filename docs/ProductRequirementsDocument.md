# KhamarPro — Product Requirements Document (PRD)

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Product | KhamarPro (খামারপ্রো) |
| PRD version | 1.0.2 (26 Dec 2026: tester codes deferred with the hosted prototype; locally the OTP is logged; no product requirement changed) · 1.0.1 (26 Dec 2026: local build, no hosting — §6 prototype note and dependencies; no product requirement changed) · 1.0 (SRS-aligned baseline) |
| Date | 15 December 2026 |
| Based on | SRS v1.0 (15 Dec 2026), including the consolidated Web and Android scope |
| Status | **Final** — implementation baseline |

> The SRS is the detailed requirement list. This PRD is the product view: why, for whom, what ships when, and how we know it worked. Every feature here traces to SRS IDs so engineers can find the full rule.

---

## 1. Vision

**Every small and medium poultry, fish, cattle, goat, sheep, and mixed-farm operator in Bangladesh knows, every day, what animals and stock they have, what they owe, and whether each activity is profitable—even with no internet.**

KhamarPro replaces the notebook. It is a multi-tenant SaaS with:

- an **offline-first React Native (Expo) Android app** for daily recording (target: under 60 seconds per batch per day),
- a **Next.js web portal** for owners, accountants, vets, dealers, programme managers, and platform admins,
- a **NestJS backend** with sync, alert, price, weather, and reporting services,
- an **SMS channel** for feature-phone owners and co-owners.

---

## 2. Problem

Farmers track production in notebooks or memory. The consequences (SRS §1.2):

| Pain | Business effect |
|---|---|
| Mortality spikes noticed late | Disease spreads; whole batches lost |
| Missed or mistimed vaccinations | Preventable outbreaks |
| No FCR or growth tracking | Feed waste goes unnoticed (feed is ~70% of broiler cost) |
| Profit known only at the end, inaccurately | Farmers cannot decide whether to restock |
| Dealer credit (baki) unclear; markups hidden | Disputes; farmer pays more than they realise |
| Volatile daily prices with no reference | Sells at the wrong time or price |
| Heatwaves, load-shedding, floods | Mass deaths; losses undocumented so no insurance/relief/loan help |
| Fish ponds are polyculture, leased, jointly owned, harvested partially | Simple "batch" tools don't fit |

---

## 3. Target Users and Personas

### 3.1 Beachhead (MVP)

**Broiler and Sonali farms of 500–5,000 birds, reached and onboarded through feed and chick dealers** (SRS §12.0, to be confirmed at the Phase 0 decision gate).

### 3.2 Personas

| Persona | Who | Device | Top jobs-to-be-done | Primary surfaces |
|---|---|---|---|---|
| **Rahim — Farm Owner** | Owns 2 broiler sheds, 2,000 birds; class 8 education | Mid-range Android, Bangla UI | "Am I making money on this batch?", "How much do I owe the dealer?", "Is anything going wrong today?" | Mobile M-16 home, M-89 profit, M-121 dealer ledger; SMS digest |
| **Karim — Farm Worker** | Feeds birds, records deaths | Low-end shared Android | Enter today's deaths and feed in under a minute, offline | Mobile M-40 daily entry |
| **Selim — Dealer** | Feed/chick shop, supplies 60 farmers on credit, buys back birds | Android + shop laptop | "Which farmers are at risk of not paying?", "How much feed will I sell next week?" | Web D-03 portfolio, D-05 ledger; mobile D-11 |
| **Dr. Nasrin — Vet / Consultant** | Upazila vet, private practice | Smartphone + laptop | See batch data and photos before advising; prescribe | Web W-32/W-33, mobile M-60 |
| **Farida — Accountant** | Works for a multi-farm owner | Laptop | Ledgers, cash book, profit per batch | Web W-39–W-46 |
| **Jamal — Field Agent** (R1.0) | NGO staff, 250 smallholders | Android, mostly offline | Visit list ordered by risk; record on behalf of farmers | Mobile M-133–M-136 |
| **Programme Manager** (R1.0) | NGO / donor project | Laptop | Cohort completeness, mortality, donor report | Web P-01–P-05 |
| **Co-owner / Partner** | Shares a pond | Feature phone | "What is my share of profit?" | SMS S-05 |
| **Super Admin / Expert Reviewer** | KhamarPro staff, partner vet | Laptop | Maintain templates, drug data, plans, prices | Web SA-01–SA-21 |

---

## 4. Goals and Non-Goals

### 4.1 Product Goals (pilot)

| Goal | Metric (SRS §17) | Target |
|---|---|---|
| Farmers start using it | Activation: batch + first daily record within 3 days | ≥ 70% |
| Farmers keep recording | Record completeness on active-batch days | ≥ 80% |
| Farmers see value | Batches closed with sale + profit report | ≥ 60% |
| Farmers come back | Next batch started within 30 days of closing | ≥ 60% |
| Business is viable | Paid or sponsored after first closed batch | ≥ 25% |
| Dealers adopt | Pilot dealers using portfolio weekly | ≥ 2 of 3 |
| Daily entry is fast | Median measured daily-entry time | ≤ 60 s |
| Alerts are acted on | Median critical alert → acknowledgment | ≤ 2 h |

**Pilot exit:** completeness, next-batch retention, and paid conversion at/above target for two consecutive cycles.

### 4.2 Non-Goals

- iOS development, testing, deployment and distribution
- Direct equipment actuation or mandatory IoT sensors; optional supported reading import is allowed
- Hatchery, industrial feed-mill, packaged-milk processing and slaughterhouse management
- Public marketplace/order matching between farmers and buyers
- Genomics and embryo-transfer laboratory management
- Livestock species other than cattle, goats and sheep
- Electronic filing with government agencies (we produce configurable records and printable reports)
- Selling farm data to anyone (explicitly prohibited — FR-TEN-08)

---

## 5. Product Principles

1. **Offline is the default, not a fallback.** Every daily workflow works with no network for 14+ days (FR-SYN-01, NFR-AVL-02).
2. **60 seconds or it won't be used.** Pre-fill, steppers, quick buttons, icons; typing is a last resort (UI-02).
3. **Bangla first.** Plain colloquial Bangla, Bangla numerals optional, local units (bag, decimal, maund, hali) (UI-01, §6.8).
4. **The farmer owns the data.** Dealers, programmes, vets, support, and contract companies see only what the farmer consents to, and consent is revocable (FR-TEN-08, BR-10).
5. **Advice is advisory.** Health, water, and disease hints carry disclaimers; withdrawal blocking applies only to expert-approved products (BR-07, FR-HLT-18).
6. **Show the money.** Profit per batch, cost per kg, break-even price, and dealer credit markup are the features that make farmers pay.
7. **Expert data, not code.** Species templates, schedules, ranges, thresholds, and drug data are versioned data maintained by experts (NFR-MNT-04).

---

## 6. Scope by Release

### 6.0 Phase 0 — Discovery and Pilot Preparation (6–8 weeks, before MVP freeze)

Not engineering work, but engineering depends on it: farmer/dealer interviews, clickable prototype test (measures UI-02 and NFR-USB-01), expert owner signed, 2–3 pilot dealers signed, legal setup, **decision gate** on segment/channel/price.

Engineering during Phase 0: repository scaffolds, CI, auth, tenancy, design system, sync skeleton (see the GitWorkflow files, Phase 0–1 steps).

### 6.1 MVP — Release 1.0 (4–5 months after decision gate)

| # | Epic | Key SRS IDs | Mobile | Web |
|---|---|---|---|---|
| E1 | Signup, OTP login, PIN/biometric, login fallback, data-ownership statement, shared-device accounts | FR-TEN-01,07,08; FR-USR-01–05,07,08 | M-01–M-08, M-115–M-117 | W-01–W-03 |
| E2 | Farm & unit setup wizard, team invites, roles | FR-TEN-03,04; FR-FRM-01–05; FR-USR-03 | M-09–M-14, M-24–M-30 | W-08–W-14 |
| E3 | Broiler & Sonali batches: create, KPIs, close | FR-BAT-01–05,07,08,10,14 | M-31–M-35, M-37 | W-15–W-18, W-20 |
| E4 | Daily records (mortality, feed, temp, humidity, power outage), offline | FR-DLY-01–04,06–09,12–14 | M-40, M-42, M-44, M-45, M-123 | W-21–W-23 |
| E5 | Offline sync | FR-SYN-01–08 | M-23, M-108 | — |
| E6 | Growth sampling, FCR, EPEF | FR-SMP-01–03,05,07 | M-72, M-73, M-76 | W-37 |
| E7 | Feed & medicine inventory, purchases (incl. dealer credit), consumption | FR-INV-01–06,08,13 | M-46–M-51 | W-24–W-27, W-29 |
| E8 | Vaccination schedules + reminders; disease/symptom logs with photos | FR-HLT-01–05,07,09,18 | M-54–M-58, M-82 | W-30, W-31 |
| E9 | Sales, buyer ledger, dual scale weights, withdrawal check | FR-SAL-01–09,12,13 | M-81–M-86 | W-39–W-42 |
| E10 | Expenses, supplier ledger, cash book, profit per batch | FR-FIN-01–04,06,08 | M-87–M-90 | W-43–W-46 |
| E11 | **Dealer workspace**: consent link, credit ledger, buy-back, disputes, portfolio, sponsored licences | FR-DLR-01–07,09 | M-118, M-119, M-121, D-11 | D-01–D-10, W-74, W-75 |
| E12 | **Market prices** | FR-ADV-06,07; FR-SAL-09 | M-91, M-104 | W-61, D-10 |
| E13 | **Heat-stress & weather alerts** | FR-RSK-01; FR-ADV-04 | M-102, M-122 | W-61 |
| E14 | Alerts & notifications (push + SMS), alert inbox | FR-ALT-01–04; FR-NOT-01–03,06 | M-18–M-21 | W-07 |
| E15 | Dashboard & core reports, PDF/Excel/CSV export | FR-RPT-01–09 | M-16, M-105, M-106 | W-05, W-06, W-54–W-56, W-58 |
| E16 | Billing: per-batch & monthly plans, bKash/Nagad/SSLCommerz, dealer-collected payment, VAT invoices | FR-BIL-01–06 | M-137, M-138 | W-62–W-65 |
| E17 | In-app help, support tickets, product analytics, churn flags | FR-OPS-01–04 | M-120 | W-76, SA-19–SA-21 |
| E18 | Audit log, data export & deletion | FR-AUD-01–03; FR-TEN-06 | — | W-66, W-67 |
| E19 | Super-admin console: tenants, templates, drug data (expert approval), plans, partner codes, prices, heat thresholds | FR-AUD-04,05 | — | SA-01–SA-14, SA-16–SA-18 |
| E20 | SMS-only owner digest & alerts | FR-NOT-06; FR-ALT-06 | — | S-01, S-04–S-07 |

### 6.2 Internal Workstream — Fish, Layers, Channels and Shared Operations

| Epic | Key SRS IDs |
|---|---|
| Pond fish module: polyculture stocking lines, rolling culture, partial harvest/restock, water quality, feed mixes, leases, co-owners, profit share | FR-BAT-12,13; FR-SMP-08; FR-INV-12; FR-WTR-01–07; FR-FRM-08,09; FR-FIN-12 |
| Layer flock & egg production | FR-BAT-09; FR-EGG-01–06 |
| Field-agent mode & programme dashboard | FR-AGT-01–07; FR-DLY-14 |
| Vet consultation workflow + in-app chat | FR-HLT-10–14; FR-NOT-04 |
| Voice input (online-preferred) | FR-DLY-05 |
| Contract-farming settlement (farmer side) | FR-CNT-01–03,05,06 |
| Knowledge library, context tips, calculators | FR-ADV-01–03 |
| Loan-ready statement, labour & wages | FR-FIN-05,07,09,11,14 |
| Loss events & loss report PDF, extreme weather/flood alerts | FR-RSK-02–04 |
| Inbound SMS daily drafts, WhatsApp delivery | FR-NOT-05,07 |
| Batch transfer/split, comparison, stock transfer, imports | FR-BAT-06,11; FR-INV-07; FR-IMP-01–03 |

### 6.3 Internal Workstream — Institutional, Traceability and Extended Release 1.0 Scope

Contract-company portal (C-01–C-06), traceability codes and public trace page (FR-TRC-01–05, T-01), benchmarking/anonymised outbreak alerts, supported gher features, insurance/lender integrations, barcode scanning, community Q&A and voice IVR are Release 1.0 requirements where specified by the SRS. Optional device reading import remains non-mandatory. iOS and species outside the SRS list remain out of scope.

---

## 7. Key User Stories (MVP, with acceptance)

| ID | As a… | I want to… | So that… | Accepted when (SRS AC) |
|---|---|---|---|---|
| US-01 | Owner | sign up with my mobile number and set up my farm, shed and first batch in one wizard | I can start recording today | AC-14 (≤15 min unassisted) |
| US-02 | Worker | record deaths and feed with steppers, offline | it takes under a minute even with no network | UI-02, AC-03, AC-05 |
| US-03 | Two workers | both record mortality for the same shed offline | nothing is lost or double-counted | AC-04 |
| US-04 | Owner | see FCR, livability, EPEF, cost/kg and profit for the batch | I know if this batch made money | AC-01, AC-02 |
| US-05 | Owner | get a push + SMS when mortality spikes | I can call the vet the same day | AC-08 |
| US-06 | Owner | be reminded of each vaccination a day before and on the day | I don't miss one | AC-07 |
| US-07 | Owner | be stopped from selling birds within a medicine's withdrawal period | I don't sell unsafe meat | AC-06, AC-24 |
| US-08 | Owner | know days of feed left | I reorder in time | AC-10 |
| US-09 | Dealer | invite a farmer and, once they consent, see their batch status and my ledger | I can manage credit risk | AC-17 |
| US-10 | Farmer & dealer | see the same ledger, credit markup and net balance | we stop disputing numbers | AC-16 |
| US-11 | Owner | see today's broiler price in my district | I sell at the right price | AC-20 |
| US-12 | Owner | be warned 12+ hours before a dangerous heat day, with a checklist | I prepare fans, water, generator | AC-19 |
| US-13 | Worker on a shared phone | have my own account with my own PIN | others can't see or change my data | AC-21 |
| US-14 | Owner who reinstalled the app and gets no OTP | log in another way and recover my data | I'm not blocked | AC-22 |
| US-15 | Free-tier user | use daily records and basic alerts | I see value before paying | AC-23 |
| US-16 | Worker | not see any money figures | the owner's finances stay private | AC-12 |
| US-17 | Any user of tenant A | never see tenant B data | data is isolated | AC-11 |

---

## 8. Non-Functional Summary (full list: SRS §6)

| Area | Requirement |
|---|---|
| Performance | p95 API ≤ 500 ms; daily entry opens ≤ 1 s from local DB on 2 GB RAM; 200 pending records sync ≤ 20 s on 3G; cold start ≤ 4 s |
| Offline | 14 days without sync; field agent: 300 farms offline |
| Storage | App + 6 months local data ≤ 150 MB; APK ≤ 40 MB |
| Battery | Background sync pauses below 15% unless forced |
| Availability | 99.5% monthly; RPO 15 min; RTO 4 h |
| Security | OTP ≤ 5 min; JWT 15 min + rotating refresh with device binding; SQLCipher on device; RLS in Postgres; consent revocation effective ≤ 5 min |
| Usability | Tested with ≥ 10 target users incl. low-literacy before MVP; Bangla reviewed by speakers from 2+ regions |
| Quality | ≥ 85% coverage on FCR, EPEF, HDP, cost allocation, stock costing, sync merge |
| Platforms | Android 8+, 2 GB RAM; web 360–1920 px, latest 2 versions of Chrome/Edge/Firefox/Safari |

**Current delivery mode (since 26 Dec 2026):** the product is completed and run locally on the developer's machine; nothing is hosted and GitHub only stores the source. Milestone demos use the local stack. **Prototype phase (deferred, when hosting starts):** the app is hosted on free tiers (`FreeTierDeployment.md`). Availability/backup targets, SMS OTP and SMS alerts, live payments and Play Store distribution are knowingly waived until launch (`FreeTierDeployment.md` §4). All other requirements above still apply; the API p95 target applies while the server is awake.

---

## 9. Monetisation (SRS §16)

| Plan | Who | Notes |
|---|---|---|
| Free | Any farm | Daily records, population, basic alerts, current batch only. No profit, ledgers, PDF, comparison (AC-23) |
| Per-batch | Broiler/Sonali/fish | Paid at batch creation; valid until closure; no charge when units are empty |
| Monthly / annual | Layers, multi-unit | Manual renewal with reminders 7/3/1 days; read-only on expiry, never deleted |
| Sponsored licence | Dealer / NGO / integrator buys in bulk, assigns to farmers | Partner codes with commission |

Prices are **placeholders** until the pilot sets them. Plans are configurable data (SA-10); never hard-code a price.

---

## 10. Dependencies

| Dependency | Needed for | Owner |
|---|---|---|
| Expert owner (vet + fisheries) | Templates, withdrawal data, thresholds — **release blocker** for withdrawal blocking | Business |
| SMS aggregator (masked sender ID) | OTP, alerts, digests — **paid; launch only** (locally the OTP is logged; the deferred hosted prototype uses tester codes) | Backend |
| Voice-OTP provider | Login fallback — **paid; launch only** | Backend |
| bKash, Nagad, SSLCommerz merchant accounts | Billing — prototype uses sandboxes / fake provider | Business + Backend |
| Weather provider (forecast + warnings by district) | Heat-stress alerts — Open-Meteo free (non-commercial) in prototype | Backend |
| Firebase Cloud Messaging | Push (free) | Backend + Mobile |
| Object storage | Photos, documents — local disk now; Supabase Storage free tier when the prototype is hosted | Backend |
| Hosting | None now (local build). Deferred prototype: Vercel Hobby + Render Free + Supabase Free (`FreeTierDeployment.md`); paid plans at launch | Backend + Web |
| Google Play developer account ($25) | Store listing — launch only; now APKs are installed locally on test phones; later via Firebase App Distribution + download link | Mobile |
| Pilot dealers (2–3) | Channel, prices | Business |

---

## 11. Risks (engineering-relevant; full list SRS §14)

| Risk | Mitigation built into the product |
|---|---|
| Farmers stop entering data | 60-s entry, pre-fill, reminders, churn flags to dealers/agents (FR-OPS-06) |
| Connectivity breaks capture | Offline-first, idempotent sync, resumable media |
| Scope too large | Dependency-based workstreams, formal change control and no general release until all retained Must requirements and regression gates pass |
| Wrong biological guidance | Expert-approved, versioned templates; disclaimers |
| Dealers see transparency as a threat | Farmer-controlled scopes; dealer gets portfolio risk and demand forecast |
| SMS cost overruns | Push-first, digests, per-plan quotas tracked (FR-NOT-03) |
| Data-protection law changes hosting | Containerised, cloud-portable (NFR-MNT-03) |
| Free-tier limits or terms change during the prototype | Provider-neutral ports (storage, SMS, PDF, payments); documented upgrade path (`FreeTierDeployment.md` §11); weekly own backups |

---

## 12. Open Questions Blocking Engineering

| # | Question | Blocks | Default until answered |
|---|---|---|---|
| 1 | Beachhead confirmed? | Release tags | Broiler + Sonali via dealers |
| 3 | Who owns drug/withdrawal data? | FR-HLT-18 blocking | Show "not verified" warning only |
| 5/13 | Price points | Plan seed data | Placeholder plans in SA-10 |
| 14 | In-country hosting required? | Infra region | No hosting now (local build); a later prototype in Singapore on free tiers with test data / consenting volunteers only; decide before launch |
| 15 | When do we start hosting, and when do we move off free tiers? | Pilots, SMS login, live payments, backups, Play Store | Hosting starts when the owner decides (deferred since 26 Dec 2026); move off free tiers before the first paying customer or real farm data at scale (`FreeTierDeployment.md` §11) |
| 12 | Public price sources | Price service ingestion | Farmer + dealer reports only |

---

## 13. Glossary

See SRS §1.4 and `DomainModelAndBusinessRules.md` §1. Key terms: Khamar (farm), Batch/Cycle, DOC (day-old chick), FCR, EPEF, SGR, HDP, Baki (credit/due), Dealer, Paikar/Bepari (trader), Aratdar (commission agent), Shotok (decimal), Hali (4 eggs), Maund (~37.32 kg), THI (heat index), Withdrawal period.

---

## 14. SRS v1.0 Consolidated Product Baseline

This section supersedes the release-deferral language in §6. All capabilities below belong to the unified Release 1.0 baseline; sequencing is internal implementation order only.

### 14.1 Product promise

KhamarPro is one multi-tenant, offline-first farm ERP and SaaS platform for Bangladesh. It supports poultry, fish, cattle, goats, sheep, and any mixed combination through shared tenancy, access, inventory, procurement, sales, accounting, workforce, assets, subscription, notification, reporting, audit, and sync infrastructure. Species modules extend shared services and do not become separate applications or databases.

### 14.2 Supported clients and stack

- Responsive Next.js Web application with appropriate IndexedDB/PWA capabilities.
- Android-only React Native/Expo application with SQLite, background synchronization where supported, camera/QR, push, APK/AAB, and Google Play readiness.
- One NestJS modular-monolith backend, REST API, Prisma, PostgreSQL, shared TypeScript package, workers and scheduler.
- iOS is explicitly outside scope.

### 14.3 Unified domain scope

| Domain | Required Release 1.0 outcome |
|---|---|
| Poultry | Broiler, layer, Sonali/local/configurable poultry; batches, daily production, egg inventory, health, feed, sales and profitability |
| Fish | Pond/gher, mono/polyculture, rolling culture, water, sampling, biomass, partial/final harvest, lease/co-ownership and profitability |
| Common livestock | Permanent animal identity, species/breed, parentage, groups/flocks, movement, weight, feeding/grazing, health, reproduction, birth, offspring, weaning, valuation, sale, mortality and lifetime history |
| Cattle | Dairy/reproduction, lactation/milk, beef/fattening, rations/DMI, Eid campaigns, market/cost separation and individual/group profitability |
| Goats | Breeding, kidding/multiple kids, newborn/orphan care, weaning, pedigree warnings, meat/fattening, Eid planning and optional dairy |
| Sheep | Breeding, lambing/multiple lambs, newborn/orphan care, weaning, grazing/pasture, meat/fattening and optional wool/dairy |
| ERP | Warehouses, procurement, customers/sales, receivables/payables, journal/ledger, cash/bank/MFS, loans, budgets, payroll, assets, maintenance and consolidated statements |
| SaaS | Configurable plans/limits/entitlements, trials and billing, verified payments, non-destructive expiry, restricted platform administration and tenant-visible support access |

### 14.4 Added personas and journeys

Add goat/sheep manager, shepherd, inventory manager, supervisor/data-entry operator, platform billing administrator and restricted platform support administrator. Mandatory journeys include goat breeding through kidding and weaning, sheep breeding/grazing/fattening and optional wool, optional small-ruminant dairy, integrated procurement receipt, payroll allocation, asset maintenance, verified subscription activation/expiry and tenant-approved platform support.

### 14.5 Product completion rule

A feature is complete only when its backend authorization and transaction, safe migration, Web and/or Android workflow, offline behavior where applicable, audit, localization, documentation, and relevant unit/integration/E2E/security/regression evidence exist. Fake integrations may be used only in explicit prototype/test states and may never report a production success.
