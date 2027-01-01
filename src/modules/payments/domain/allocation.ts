import { DomainError } from '../../../shared/errors/domain-error';
import { type Decimal, sum, toDecimal, toFixedString } from '../../../shared/money';

/** A sale a buyer owes for, or a purchase owed to a supplier. `debtId` null: the opening balance. */
export interface OpenDebt {
  readonly debtId: string | null;
  readonly due: string;
}

/** A part of a payment that settles a debt. Negative: taken back. */
export interface Part {
  readonly debtId: string | null;
  readonly amount: string;
}

/** Settles the debts in the given order until the money is used up. */
export function spread(amount: string, debts: readonly OpenDebt[]): Part[] {
  let left: Decimal = toDecimal(amount);
  const parts: Part[] = [];
  for (const { debtId, due } of debts) {
    const part = left.lessThan(toDecimal(due)) ? left : toDecimal(due);
    if (!part.greaterThan(0)) continue;
    parts.push({ debtId, amount: toFixedString(part, 2) });
    left = left.minus(part);
  }
  return parts;
}

/**
 * The parts the member chose: each debt once, not more than is owed, together not more than was paid.
 * `field`: the name of the debt in the request.
 */
export function assertParts(
  amount: string,
  wanted: readonly Part[],
  debts: readonly OpenDebt[],
  field: string,
): void {
  const dueOf = new Map(debts.map((d) => [d.debtId, d.due]));
  const seen = new Set<string | null>();
  wanted.forEach((part, i) => {
    const due = dueOf.get(part.debtId);
    if (due === undefined) throw invalid(`allocations.${i}.${field}`, 'nothingDue');
    if (seen.has(part.debtId)) throw invalid(`allocations.${i}.${field}`, 'duplicate');
    seen.add(part.debtId);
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
