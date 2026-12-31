# KhamarPro — Localization Guide (Bangla-first)

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.2 (31 Dec 2026) — §8 the text for a sale within a withdrawal period (B28) (1.1 (31 Dec 2026) — §8 where the texts are, and the texts B27 added (1.0 (12 Dec 2026))) |
| Source | SRS UI-01, FR-TEN-07, NFR-USB-02, NFR-USB-07, §6.8, Appendix D/E/F; Wireframe X-03, X-04, X-08 |
| Applies to | Mobile, Web, Backend (SMS, PDFs, error messages) |

---

## 1. Principles

1. **Bangla is the default language.** English is the second language. Every user-visible string exists in both.
2. **Plain, colloquial Bangla.** Write how a farmer speaks, not textbook Bangla. "আজ কয়টা মারা গেছে?" beats "অদ্যকার মৃত্যুসংখ্যা".
3. **Native-speaker review** from at least two regions before release (NFR-USB-07).
4. **No string concatenation** to build sentences. Use ICU message format with placeholders and plurals.
5. **Icons + numbers first.** Core flows must work for low-literacy users (NFR-USB-04); labels support icons, not replace them.
6. **Never translate data.** Farm names, buyer names, notes stay as typed.

---

## 2. Locale Settings (per user)

| Setting | Values | Default | Stored in |
|---|---|---|---|
| `language` | `bn`, `en` | `bn` | `user.language` |
| `numerals` | `BN` (০-৯), `LATN` (0-9) | `BN` when language = bn | `user.numerals` |
| `moneyGrouping` | `LAKH` (১২,৩৪,৫৬৭), `INTL` (1,234,567) | `LAKH` | `user.money_grouping` |
| `areaUnit` | `DECIMAL`, `BIGHA`, `SQFT`, `SQM` | `DECIMAL` (ponds), `SQFT` (sheds) | `user.prefs` |
| `weightUnit` | `KG`, `MAUND` | `KG` | `user.prefs` |
| `calendar` | `GREGORIAN`, `BANGLA` (display only, optional) | `GREGORIAN` | `user.prefs` |
| Time zone | Always `Asia/Dhaka` for display | — | — |

Numerals and language are independent: an English UI with Bangla numerals is allowed (X-08).

---

## 3. Number and Money Formatting

### 3.1 Digits

| Latin | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|---|
| Bangla | ০ | ১ | ২ | ৩ | ৪ | ৫ | ৬ | ৭ | ৮ | ৯ |

### 3.2 BDT (X-04)

| Value | LAKH + BN | LAKH + LATN | INTL + LATN |
|---|---|---|---|
| 223400 | ৳ ২,২৩,৪০০ | ৳ 2,23,400 | ৳ 223,400 |
| 12345678.5 | ৳ ১,২৩,৪৫,৬৭৮.৫০ | ৳ 1,23,45,678.50 | ৳ 12,345,678.50 |

- Symbol `৳` before the number with a thin space.
- Whole taka shown without decimals in cards; 2 dp in ledgers, invoices, and PDFs.
- Short form for dashboards: `৳ ২.২৩ লাখ`, `৳ ১.২৩ কোটি` (lakh = 1,00,000; crore = 1,00,00,000).
- Negative: `−৳ ৫,০০০` (use U+2212) and red + "বাকি" label, never colour alone.

### 3.3 Input

- **Inputs accept both** Bangla and Latin digits; normalise to Latin before parsing.
- Decimal separator is `.` in both languages.
- Never parse money/weight into binary floats; parse to decimal.

### 3.4 Implementation

| Platform | Approach |
|---|---|
| All (source) | `formatMoney()`, `formatNumber()`, `formatKg()`, `toBnDigits()`, `parseLocalizedDecimal()` in **`@khamarpro/shared/format`** (`SharedPackage.md`). Lakh/crore grouping and digit mapping are done by hand — no `Intl.NumberFormat`, because Hermes (React Native) does not fully support `en-IN`/`bn-BD` — so every platform prints exactly the same string |
| Mobile (React Native) | Thin wrappers in `src/core/i18n/format.ts` that add the user's numeral preference |
| Next.js | Thin wrappers in `lib/format` that add the user's numeral preference |
| Backend (PDF/SMS) | `common/i18n/format.ts` re-exports the shared helpers; PDFs use Noto Sans Bengali / Hind Siliguri embedded |

---

## 4. Dates and Times

| Context | Bangla | English |
|---|---|---|
| Short date | ১০ ডিসে ২০২৬ | 10 Dec 2026 |
| Relative | আজ, গতকাল, ৩ দিন আগে | Today, Yesterday, 3 days ago |
| Batch age | বয়স: ১৮ দিন | Age: 18 days |
| Time | সকাল ৬:৩০, দুপুর ২:০০, রাত ৯:০০ | 6:30 AM, 2:00 PM, 9:00 PM |

- Bangla time-of-day words: ভোর (4–6), সকাল (6–12), দুপুর (12–3), বিকাল (3–6), সন্ধ্যা (6–8), রাত (8–4).
- Month short names (bn): জানু, ফেব্রু, মার্চ, এপ্রি, মে, জুন, জুলা, আগ, সেপ্টে, অক্টো, নভে, ডিসে.
- Optional Bangla calendar (বঙ্গাব্দ) is display-only, never stored.

---

## 5. Local Units (X-03; SRS Appendix D)

| Unit | Bangla | Conversion (default; configurable) |
|---|---|---|
| Decimal | শতক / শতাংশ | 40.4686 m² |
| Bigha | বিঘা | 33 decimals (varies by region — configurable per tenant) |
| Maund | মণ | 37.3242 kg |
| Seer | সের | 0.9331 kg |
| Dozen | ডজন | 12 |
| Hali | হালি | 4 |
| Tray | ট্রে | 30 eggs |
| Bag | বস্তা | item pack size (25 / 50 kg) |
| Scoop | মগ / স্কুপ | item-defined |

Always show the converted metric value next to a local unit in reports: `২.৫ বস্তা (৬২.৫ কেজি)`.

---

## 6. String Keys and Files

### 6.1 Key naming

`<area>.<screen>.<element>[.<variant>]` — lowercase, dot-separated, stable (never rename a shipped key; add a new one).

```
daily.entry.mortality.label          → "আজ মৃত্যু" / "Deaths today"
daily.entry.save                     → "সংরক্ষণ করুন" / "Save"
error.population_exceeded            → "মৃত্যুর সংখ্যা জীবিত সংখ্যার চেয়ে বেশি হতে পারে না।"
alert.heat_stress.title              → "গরমের ঝুঁকি: {band}"
common.offline_pending               → "{count, plural, =0{সব জমা হয়েছে} other{# টি জমা আছে}}"
```

### 6.2 Files

| Platform | Location | Format |
|---|---|---|
| Mobile | `messages/bn.json`, `messages/en.json` | ICU JSON for `use-intl` — **same keys and format as web** |
| Web | `messages/bn.json`, `messages/en.json` | ICU JSON for `next-intl` |
| Backend | `src/common/i18n/bn.json`, `en.json` | ICU JSON for error messages, SMS, PDFs |

Error codes are shared: backend sends `code` + localised `message`; clients may override with their own `error.<code>` keys for consistent tone.

### 6.3 Rules

- No hard-coded user-facing string anywhere in code (lint rule on both clients).
- Bangla strings may be ~30% longer than English; design for it (no fixed-width buttons).
- Plurals: Bangla uses `other` mostly; still write ICU plural syntax so English plurals work.
- Gender-neutral wording.

---

## 7. Fonts and Rendering

| Platform | Font | Notes |
|---|---|---|
| Mobile | Noto Sans Bengali (bundled, subset) + Roboto for Latin | Bundle to avoid missing-glyph issues on cheap phones |
| Web | Hind Siliguri or Noto Sans Bengali via `next/font` (self-hosted) | `font-display: swap` |
| PDF / printable documents | Noto Sans Bengali (`@font-face` in the print HTML) | Prototype: the browser (web) or Android WebView via `expo-print` (mobile) shapes the text; launch: headless Chromium. All three use HarfBuzz shaping — test ক্ষ, জ্ঞ, ন্ত্র, র‍্যা in each |

Minimum body size: 16 sp mobile; large-font mode scales by 1.3 (X-09).

---

## 8. SMS (SRS Appendix E; BTRC rules)

- Bangla SMS uses UCS-2: **70 chars per segment** (67 when concatenated). English GSM-7: 160 (153).
- Keep critical alerts to **one segment** in Bangla where possible; templates in S-01 show segment count.
- Masked sender ID `KhamarPro`. Promotional (dealer broadcast) messages include opt-out text.

| Event | Bangla template (≤ 70 chars target) |
|---|---|
| Vaccination due | `{farm}: {batch} এ {vaccine} টিকা {date}। অ্যাপে চিহ্ন দিন।` |
| Mortality alert | `সতর্ক! {unit}: আজ {count}টি মারা গেছে ({pct}%)। ডাক্তার ডাকুন।` |
| Missing entry | `{batch}: আজকের হিসাব দেওয়া হয়নি। দয়া করে লিখুন।` |
| Low stock | `{farm}: ফিড আর প্রায় {days} দিন চলবে। অর্ডার দিন।` |
| Vaccination overdue (B27) | `{farm}: {batch} এ {vaccine} বাকি ({date})। অ্যাপে চিহ্ন দিন।` |
| Feed off target (B27) | `{unit}: {date} খাবার {kg} কেজি, লক্ষ্য {target} কেজি। দেখুন।` |
| FCR drift (B27) | `{unit}: এফসিআর {fcr}, লক্ষ্য {target}। অ্যাপে দেখুন।` |
| Low weight (B27) | `{unit}: গড় ওজন লক্ষ্যের চেয়ে {pct}% কম। অ্যাপে দেখুন।` |
| Weighing due (B27) | `{batch}: ওজন মাপার দিন {date}। মেপে অ্যাপে লিখুন।` |
| Notifiable disease (B27) | `সতর্ক! {unit}: গুরুতর রোগের সন্দেহ। এখনই ডাক্তার ডাকুন।` |
| Sale within a withdrawal period (B28) | `সতর্ক! {unit}: ওষুধ বিরতি {date} পর্যন্ত। এর আগে বিক্রি করবেন না।` |
| Stock expiring (B27) | `{farm}: {count}টি পণ্যের মেয়াদ শেষের পথে। মজুদ দেখুন।` |
| Nobody reacted (B27) | `সতর্ক! {farm} {unit}: {title}। কেউ সাড়া দেয়নি। এখনই অ্যাপ দেখুন।` |
| Heat alert | `গরম সতর্কতা {date}: ঝুঁকি {band}। পানি, ফ্যান, জেনারেটর প্রস্তুত রাখুন।` |
| Price reply (DAM) | `{district} আজ: ব্রয়লার ৳{p1}/কেজি, সোনালি ৳{p2}, ডিম ৳{p3}/১০০` |

**As built (B27).** The backend writes the texts of push, SMS and the list in the app (`modules/notifications/domain/templates.ts`). `{vaccine}` already holds the word টিকা, as the schedule names it. Dates are আজ, আগামীকাল, গতকাল or day and month. In an SMS a farm name is cut after 15 and a shed or batch name after 12 characters. The texts of B27 still need the review of a native speaker.

---

## 9. Glossary (UI terms — use consistently)

| English | Bangla (use this) | Avoid |
|---|---|---|
| Farm | খামার | ফার্ম |
| Shed | শেড | ঘর (ambiguous) |
| Pond | পুকুর | |
| Batch | ব্যাচ | চক্র |
| Daily record | দৈনিক হিসাব | |
| Deaths / Mortality | মৃত্যু | মৃত্যুহার (only for %) |
| Feed | ফিড / খাবার | |
| Vaccine | টিকা | ভ্যাকসিন (OK in secondary text) |
| Medicine | ওষুধ | |
| Stock | মজুদ | স্টক (OK in nav) |
| Sale | বিক্রি | |
| Buyer | ক্রেতা | |
| Dealer | ডিলার | |
| Due / Credit | বাকি | |
| Profit | লাভ | মুনাফা |
| Loss | লোকসান | ক্ষতি (use for disaster loss) |
| Alert | সতর্কতা | |
| Save | সংরক্ষণ করুন | সেভ |
| Sync | জমা দিন / পাঠানো | সিঙ্ক (OK in technical screens) |
| Offline | অফলাইন | |
| Market price | বাজার দর | |
| Withdrawal period | ওষুধ বিরতি | |
| Heat stress | গরমের চাপ | |

### 9.1 SRS v1.0 livestock and ERP glossary additions

| English concept | Preferred Bangla / guidance |
|---|---|
| Goat | ছাগল |
| Doe / buck / kid | মা ছাগল / পাঁঠা বা প্রজনন পুরুষ / ছাগলের বাচ্চা; validate regional wording |
| Sheep | ভেড়া |
| Ewe / ram / lamb | মা ভেড়া / প্রজনন পুরুষ ভেড়া / ভেড়ার বাচ্চা; validate regional wording |
| Kidding / lambing | ছাগল/ভেড়ার বাচ্চা প্রসব; retain species context |
| Litter / multiple birth | এক প্রসবে বাচ্চাগুলো / একাধিক বাচ্চা |
| Orphan care | মা-হারা বাচ্চার যত্ন |
| Weaning | দুধ ছাড়ানো |
| Herd / flock / group | পশুর দল / পাল; select by species and regional review |
| Grazing / pasture rotation | চরানো / চারণভূমি পালাবদল |
| Shearing / wool lot | পশম কাটা / পশমের লট |
| Procurement / goods receipt | ক্রয় ব্যবস্থাপনা / মাল গ্রহণ |
| Payroll / wage advance | বেতন তালিকা / মজুরি অগ্রিম |
| Asset maintenance | সম্পদ রক্ষণাবেক্ষণ |
| Journal / ledger | জার্নাল / খতিয়ান; accountant review required |
| Subscription entitlement | প্যাকেজে অন্তর্ভুক্ত সুবিধা |
| Payment pending verification | পেমেন্ট যাচাই চলছে; never translate as paid/active |

Species, purpose, reproductive, pregnancy, lactation, health and lifecycle statuses are separate labels. Bangla strings must not imply one status from another. Gestation and market values must use “আনুমানিক” when estimated.
