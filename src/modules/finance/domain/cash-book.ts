import { type Decimal, LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { DomainError } from '../../../shared/errors/domain-error';

export const CASH_LINES = ['BUYER_PAYMENT', 'SUPPLIER_PAYMENT', 'EXPENSE', 'PLACEMENT', 'FUEL'] as const;

/** Money in (above zero) or out (below zero) of an account. */
export interface CashFlow {
  readonly date: string;
  readonly method: string;
  readonly amount: string;
}

export interface CashAmounts {
  readonly opening: string;
  readonly received: string;
  readonly spent: string;
  readonly closing: string;
}

export interface CashBook<Flow extends CashFlow> extends CashAmounts {
  readonly accounts: readonly (CashAmounts & { readonly method: string })[];
  readonly days: readonly (CashAmounts & { readonly date: string })[];
  readonly lines: readonly (Flow & { readonly balanceAfter: string })[];
}

const MAX_DAYS = 31;

/** One day, or the days from `from` to `date`; without a date today. */
export function cashPeriod(
  today: LocalDate,
  date: string | undefined,
  from: string | undefined,
): { readonly from: LocalDate; readonly to: LocalDate } {
  const invalid = (field: string, issue: string, more = {}) =>
    new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);
  const to = date === undefined ? today : LocalDate.parse(date);
  const first = from === undefined ? to : LocalDate.parse(from);
  if (to.isAfter(today)) throw invalid('date', 'inFuture');
  if (first.isAfter(to)) throw invalid('from', 'afterEnd');
  if (first.daysUntil(to) >= MAX_DAYS) throw invalid('from', 'tooLong', { maxDays: MAX_DAYS });
  return { from: first, to };
}

const IN = (flows: readonly CashFlow[]): Decimal =>
  sum(flows.map((f) => toDecimal(f.amount)).filter((a) => a.isPositive()));

function amounts(opening: Decimal, flows: readonly CashFlow[]): CashAmounts {
  const closing = opening.plus(sum(flows.map((f) => f.amount)));
  const received = IN(flows);
  return {
    opening: toFixedString(opening, 2),
    received: toFixedString(received, 2),
    spent: toFixedString(opening.plus(received).minus(closing), 2),
    closing: toFixedString(closing, 2),
  };
}

/**
 * The cash book of a farm (FR-FIN-06; M-90, W-46): what each account had before the period, and every line
 * of it with the balance after it. `flows` come oldest first. With a `method` only that account.
 */
export function cashBook<Flow extends CashFlow>(
  before: ReadonlyMap<string, string>,
  flows: readonly Flow[],
  method: string | null,
): CashBook<Flow> {
  const ofBook = <T extends { readonly method: string }>(all: readonly T[]) =>
    method === null ? all : all.filter((f) => f.method === method);
  const start = sum(ofBook([...before].map(([m, amount]) => ({ method: m, amount }))).map((b) => b.amount));
  const own = ofBook(flows);
  let balance = start;
  const lines = own.map((flow) => {
    balance = balance.plus(flow.amount);
    return { ...flow, balanceAfter: toFixedString(balance, 2) };
  });
  let dayStart = start;
  const days = [...new Set(own.map((f) => f.date))].map((date) => {
    const day = own.filter((f) => f.date === date);
    const result = { date, ...amounts(dayStart, day) };
    dayStart = dayStart.plus(sum(day.map((f) => f.amount)));
    return result;
  });
  const methods = [...new Set([...before.keys(), ...flows.map((f) => f.method)])].sort();
  const accounts = methods.map((m) => ({
    method: m,
    ...amounts(
      toDecimal(before.get(m) ?? 0),
      flows.filter((f) => f.method === m),
    ),
  }));
  return { ...amounts(start, own), accounts, days, lines };
}
