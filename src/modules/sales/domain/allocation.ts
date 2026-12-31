import { DomainError } from '../../../shared/errors/domain-error';
import { type Decimal, sum, toDecimal, toFixedString } from '../../../shared/money';

/** Something a buyer owes. `saleId` null: the opening balance. */
export interface OpenDebt {
  readonly saleId: string | null;
  readonly due: string;
}

/** A part of a payment that settles a debt. Negative: taken back. */
export interface Part {
  readonly saleId: string | null;
  readonly amount: string;
}

/** Settles the debts in the given order until the money is used up. */
export function spread(amount: string, debts: readonly OpenDebt[]): Part[] {
  let left: Decimal = toDecimal(amount);
  const parts: Part[] = [];
  for (const { saleId, due } of debts) {
    const part = left.lessThan(toDecimal(due)) ? left : toDecimal(due);
    if (!part.greaterThan(0)) continue;
    parts.push({ saleId, amount: toFixedString(part, 2) });
    left = left.minus(part);
  }
  return parts;
}

/** The parts the member chose: each debt once, not more than is owed, together not more than was paid. */
export function assertParts(amount: string, wanted: readonly Part[], debts: readonly OpenDebt[]): void {
  const dueOf = new Map(debts.map((d) => [d.saleId, d.due]));
  const seen = new Set<string | null>();
  wanted.forEach((part, i) => {
    const due = dueOf.get(part.saleId);
    if (due === undefined) throw invalid(`allocations.${i}.saleId`, 'nothingDue');
    if (seen.has(part.saleId)) throw invalid(`allocations.${i}.saleId`, 'duplicate');
    seen.add(part.saleId);
    if (toDecimal(part.amount).greaterThan(toDecimal(due))) {
      throw invalid(`allocations.${i}.amount`, 'moreThanDue', { due });
    }
  });
  if (sum(wanted.map((p) => p.amount)).greaterThan(toDecimal(amount))) {
    throw invalid('allocations', 'moreThanAmount', { amount });
  }
}

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);
