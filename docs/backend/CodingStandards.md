# KhamarPro Backend — Coding Standards

<!-- SRS-BASELINE:START -->
> **Authoritative baseline:** KhamarPro SRS v1.0 (`Poultry_Fish_Farm_SRS.md`) dated 15 December 2026. The unified Release 1.0 scope includes poultry, fish, cattle, goats, sheep, mixed farms, the common livestock engine, ERP operations, subscriptions, and platform administration. Supported clients are responsive Web and Android only; iOS is out of scope. Any legacy MVP or earlier release/document-version label in this file is an implementation-sequencing note and cannot defer or remove an SRS v1.0 requirement.
<!-- SRS-BASELINE:END -->

| Field | Value |
|---|---|
| Version | 1.0 (12 Dec 2026) |
| Applies to | `khamarpro-backend` |
| Enforced by | ESLint, Prettier, TypeScript strict, commitlint, PR review |

---

## 1. TypeScript

- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `exactOptionalPropertyTypes`, `noFallthroughCasesInSwitch`.
- No `any`. Use `unknown` + narrowing. `// eslint-disable` needs a reason comment and reviewer approval.
- Explicit return types on exported functions and public class methods.
- Prefer `type` for unions and data shapes, `interface` for ports/contracts.
- Branded IDs for domain types: `type BatchId = Brand<string, 'BatchId'>`.
- `readonly` for DTO response properties and value objects.
- Enums: TS string enums mirroring Prisma enums; never numeric enums.
- No default exports (except Nest config files that require them).

## 2. Money, Weight, Dates

| Do | Don't |
|---|---|
| `new Decimal(a).plus(b)` | `a + b` with numbers |
| Store/return decimal strings | Return `number` for money/weight |
| `toDhakaDate(clock.now())` for business dates | `new Date().toISOString().slice(0,10)` (UTC date bug at 00:00–06:00 Dhaka) |
| Inject `Clock` | Call `Date.now()` in services |
| Round with `ROUND_HALF_UP` at the boundary (persist/display) | Round intermediate values |

## 3. NestJS Patterns

- **Controllers** are thin: map DTO → service call → response DTO. No business logic, no Prisma.
- **Services** own transactions. One public method = one use case. Name methods by intent: `recordDailyEntry`, `closeBatch`, `offsetBuyback`.
- **Domain functions** are pure, synchronous where possible, and live in `domain/` or come from `@khamarpro/shared` (formulas are never written in this repo).
- **Repositories** return domain-friendly objects (not raw Prisma models leaking everywhere); accept a transaction client param.
- Use constructor injection; no `ModuleRef.get` service-locator calls in business code.
- Cross-module calls via the other module's public `index.ts`.
- Use `@nestjs/event-emitter` only through `DomainEvents` wrapper (publish after commit).

```ts
// Good: service method
async closeBatch(ctx: RequestContext, batchId: BatchId, dto: CloseBatchDto): Promise<BatchResponse> {
  return this.tx.run(ctx, async (db) => {
    const batch = await this.batches.getForUpdate(db, batchId);
    assertCanClose(batch, await this.kpi.population(db, batchId));   // pure rule → DomainError
    const closed = await this.batches.markClosed(db, batchId, this.clock.now(), dto.note);
    this.events.afterCommit(new BatchClosedEvent(ctx.tenantId, batchId));
    return BatchResponse.from(closed);
  });
}
```

## 4. Errors

- Throw `DomainError(ErrorCode.X, details?)` for business rule violations. The filter maps it to the HTTP status in the catalogue.
- Never throw raw `Error` for expected conditions. Never return `null` to mean "forbidden".
- Never expose stack traces, SQL, or provider responses to clients.
- Every `ErrorCode` has `bn` and `en` messages in `common/i18n`.

## 5. DTOs and Validation

- Request DTOs: `class-validator` decorators on every property; `@ApiProperty` with example.
- Use custom validators: `@IsDecimalString`, `@IsBdMobile`, `@IsLocalDate`, `@IsUuidV7`.
- Response DTOs have a static `from(model)` mapper; mark money with `@FinanceField()`.
- Optional means optional: `exactOptionalPropertyTypes` — do not send `undefined` explicitly.
- Field names camelCase; enums UPPER_SNAKE_CASE.

## 6. Database Access

- All access through `TenantPrismaService.run(ctx, fn)` — never the bare client in request paths.
- Avoid N+1: use `include`/`select` or batched queries; review query count in e2e logs (`PRISMA_LOG_QUERIES=true`).
- `SELECT … FOR UPDATE` (via `$queryRaw`) when changing stock lots, balances, or population-sensitive rows.
- Raw SQL only with `Prisma.sql` template tags. Never string-concatenate SQL.
- Long-running reports use the read-replica client (`ReadDb`); in the prototype it is bound to the primary because `DATABASE_REPLICA_URL` is unset. Always inject `ReadDb` for reports so launch needs no code change.
- Migrations: see `DatabaseSchema.md` §22.

## 7. Logging

- Use the injected `PinoLogger`; include `{ tenantId, batchId, … }` context fields, not string interpolation.
- Levels: `error` (needs action), `warn` (unexpected but handled), `info` (business events, one per request max), `debug` (dev only).
- Never log: OTP, password, tokens, PIN, full mobile, full request bodies of finance endpoints.

## 8. Async and Jobs

- Every job handler is idempotent and safe to retry.
- Use deterministic job IDs; enqueue via outbox inside the business transaction.
- No `setTimeout`/`setInterval` for business scheduling — use the scheduler.
- Always `await` promises; ESLint `no-floating-promises` is an error.

## 9. Naming

| Thing | Style | Example |
|---|---|---|
| Variables, functions | camelCase, verbs for functions | `computeFcr`, `populationAfter` |
| Booleans | `is/has/can/should` prefix | `isLate`, `hasPendingOps` |
| Constants | UPPER_SNAKE_CASE | `MAX_SYNC_OPS` |
| Files | kebab-case with role suffix | `daily-records.service.ts` |
| Domain terms | Use the ubiquitous language (`../DomainModelAndBusinessRules.md` §1) | `batch`, not `cycle`/`flock` in code |

## 10. Comments and Docs

- Comment **why**, not what. Reference requirement IDs: `// BR-04: owner may override with a reason`.
- Public service methods: one-line TSDoc with SRS reference.
- Swagger decorators on every endpoint (`@ApiOperation({ summary, description })`, responses incl. error codes).
- Update `docs/APIEndpoint.md` in the same PR as endpoint changes.

## 11. Formatting and Lint

- Prettier: `printWidth 110`, `singleQuote`, `trailingComma all`, `semi true`.
- ESLint: `@typescript-eslint/recommended-type-checked`, `eslint-plugin-boundaries` (module boundaries), `eslint-plugin-import` (ordering), `no-restricted-syntax` for `Date.now`, `new Date()` in `src/modules/**/services`, and `parseFloat` / `Number(` on money fields.
- `lint-staged` runs ESLint + Prettier on staged files in pre-commit.

## 12. Commits and PRs

- Conventional Commits: `feat(daily-records): add late-entry approval queue`.
- Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
- Scope = module name or `infra`, `deps`, `docs`.
- PR ≤ ~400 changed lines where possible; one concern per PR.
- PR description: SRS IDs, endpoints, migration notes, test evidence, screenshots of Swagger if useful.
- See `GitWorkflow.md` for branch strategy and the step-by-step push plan.

## 13. Review Checklist

- [ ] Business rules referenced and implemented once (shared by REST + sync)
- [ ] Decimal used for money/weight; dates via Dhaka helpers
- [ ] Tenant + consent + capability enforced; 404 for foreign resources
- [ ] Transactions wrap multi-table writes; locks where needed
- [ ] Idempotency for creates (client ID / Idempotency-Key)
- [ ] Tests at the right levels; ACs covered
- [ ] Errors from the catalogue with bn/en messages
- [ ] Docs updated (API, schema, ADR if decision changed)
