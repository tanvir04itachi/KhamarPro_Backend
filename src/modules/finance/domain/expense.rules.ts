import { type AllocationRule, type ExpenseCategory, type PaymentMethod } from '@prisma/client';

import { defaultAllocationRule, type SharedRule } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, toFixedString } from '../../../shared/money';

/** An expense as it is saved, decimals as fixed-scale strings. */
export interface ExpenseData {
  readonly farmId: string;
  readonly batchId: string | null;
  readonly unitId: string | null;
  readonly category: ExpenseCategory;
  readonly amount: string;
  readonly expenseDate: string;
  readonly allocationRule: AllocationRule;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly reference: string | null;
  readonly notes: string | null;
}

export interface ExpenseInput {
  readonly farmId: string;
  readonly batchId?: string | null;
  readonly unitId?: string | null;
  readonly category: ExpenseCategory;
  readonly amount: string;
  readonly expenseDate: string;
  readonly allocationRule?: SharedRule;
  readonly periodFrom?: string;
  readonly periodTo?: string;
  readonly paymentMethod: PaymentMethod;
  readonly reference?: string | null;
  readonly notes?: string | null;
}

export type ChosenRules = ReadonlyMap<ExpenseCategory, SharedRule>;

/** Ten years: a longer period is a typing error. */
const MAX_PERIOD_DAYS = 3660;

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}) =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);

/** The rule of a category on this account: what the owner chose, else the default. */
export const ruleOf = (category: ExpenseCategory, chosen: ChosenRules): SharedRule =>
  chosen.get(category) ?? defaultAllocationRule(category);

/**
 * With a batch it is a direct cost of that batch; without one it is shared (FR-FIN-01, -02). Without a
 * period it is for the month it was paid in.
 */
export function toExpenseData(input: ExpenseInput, rule: SharedRule, today: LocalDate): ExpenseData {
  const date = LocalDate.parse(input.expenseDate);
  if (date.isAfter(today)) throw invalid('expenseDate', 'inFuture');
  const base = {
    farmId: input.farmId.toLowerCase(),
    category: input.category,
    amount: toFixedString(input.amount, 2),
    expenseDate: date.toString(),
    paymentMethod: input.paymentMethod,
    reference: input.reference?.trim() || null,
    notes: input.notes?.trim() || null,
  };
  if (input.batchId) {
    for (const field of ['unitId', 'allocationRule', 'periodFrom', 'periodTo'] as const) {
      if (input[field]) throw invalid(field, 'onlyWithoutBatch');
    }
    const batchId = input.batchId.toLowerCase();
    return { ...base, batchId, unitId: null, allocationRule: 'DIRECT', periodFrom: null, periodTo: null };
  }
  if (!input.periodFrom !== !input.periodTo) {
    throw invalid(input.periodFrom ? 'periodTo' : 'periodFrom', 'required');
  }
  const [from, to] =
    input.periodFrom && input.periodTo
      ? [LocalDate.parse(input.periodFrom), LocalDate.parse(input.periodTo)]
      : monthOf(date);
  if (to.isBefore(from)) throw invalid('periodTo', 'beforeStart');
  if (from.daysUntil(to) >= MAX_PERIOD_DAYS)
    throw invalid('periodTo', 'tooLong', { maxDays: MAX_PERIOD_DAYS });
  return {
    ...base,
    batchId: null,
    unitId: input.unitId?.toLowerCase() ?? null,
    allocationRule: rule,
    periodFrom: from.toString(),
    periodTo: to.toString(),
  };
}

function monthOf(date: LocalDate): [LocalDate, LocalDate] {
  const first = LocalDate.parse(`${date.toString().slice(0, 7)}-01`);
  // Day 32 is always in the next month.
  const next = LocalDate.parse(`${first.addDays(31).toString().slice(0, 7)}-01`);
  return [first, next.addDays(-1)];
}
