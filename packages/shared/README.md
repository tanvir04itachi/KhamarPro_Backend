# @khamarpro/shared

Pure TypeScript used by the KhamarPro backend, web portal and Android app (docs/SharedPackage.md). It runs on Node, in browsers and on Hermes: no Node, NestJS or Prisma imports, no `Intl`, no clock reads. Its only dependency is `decimal.js`.

| Area                 | Exports                                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Money and quantities | `Decimal`, `toDecimal`, `roundHalfUp`, `Money` (2 dp), `Kg` (3 dp), `Percent`, `sum`, `safeDivide`                                                          |
| Dates                | `LocalDate` (Asia/Dhaka business dates), `dhakaDate`, `dhakaToday(nowUtc)`, `daysBetween`                                                                   |
| Enums                | Every DomainModel §2 enum as a const object plus a union type; `isEnumValue`, `decodeEnum`                                                                  |
| Errors               | `ERROR_CATALOGUE` / `WARNING_CATALOGUE` with HTTP status and Bangla/English text; `errorMessage(code, lang)`                                                |
| Calculations         | Poultry, fish, layer, uniformity, heat stress (THI), feed days, withdrawal, profit, dealer credit, allocation, costing (FIFO/WAVG, landed cost), sync merge |
| Sync                 | Protocol limits, entity names, op types, result statuses, merge classes, `isRetryableRejection`                                                             |
| Formatting           | Bangla digits, lakh/crore grouping, `formatMoney`, `formatKg`, `parseLocalizedDecimal`                                                                      |

Money and weights are never JS floats: pass decimal strings or `Decimal`, and round half-up only for display.

## Install (web and mobile)

```jsonc
"dependencies": {
  "@khamarpro/shared": "git+https://github.com/<you>/khamarpro-backend.git#shared-v0.14.0"
}
```

A `shared-v*` tag holds only this package with `dist/` built. If the backend repo is private, run `gh auth setup-git` once on your machine so npm can read it (docs/SharedPackage.md §3); no CI or hosting token is needed while everything is built locally. The backend uses the workspace copy directly.

## Develop (inside the backend repo)

```bash
npm run build:shared       # tsup → dist/index.cjs, dist/index.mjs, dist/index.d.ts
npm run test:shared        # Vitest with coverage; calculations must stay ≥ 95%
npm run typecheck -w @khamarpro/shared
```

Test vectors TV-01…TV-08 live in `test/fixtures/calculations` and match `DomainModelAndBusinessRules.md` §7. A formula change updates that doc, the vector JSON and the code in one PR, then a local shared release (docs/SharedPackage.md §4) tags a new version (SemVer: breaking signature change = major, new export = minor, fix = patch).
