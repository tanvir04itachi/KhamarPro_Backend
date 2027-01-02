import { type DeductionType, type PricingUnit, type QtyUnit, type RepaymentTerm } from '@prisma/client';
import { type DealerLedgerType } from '@khamarpro/shared';

import { saleGross } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';

/** A reversal is not written by hand: it takes back a line. */
export type EntryType = Exclude<DealerLedgerType, 'REVERSAL'>;
export const ENTRY_TYPES = [
  'CREDIT_SUPPLY',
  'PAYMENT',
  'BUYBACK',
  'DISCOUNT',
  'ADJUSTMENT',
] as const satisfies readonly EntryType[];

/** What the money columns hold with room to add up; more than this is a typing error. */
export const MAX_AMOUNT = '9999999999.99';

export interface SupplyLine {
  readonly itemName: string;
  readonly qty: string;
  readonly unit: QtyUnit;
  readonly creditPrice: string;
  readonly cashPrice: string | null;
}

/** Birds or fish the dealer took back: what was weighed, and how the amount came about. */
export interface BuybackDetails {
  readonly qtyUnits: number | null;
  readonly weightKg: string | null;
  readonly pricingUnit: PricingUnit;
  readonly unitPrice: string;
  readonly grossAmount: string;
  readonly deductions: readonly { readonly type: DeductionType; readonly amount: string }[];
}

export interface EntryData {
  readonly type: EntryType;
  readonly entryDate: string;
  readonly batchId: string | null;
  readonly amount: string;
  readonly note: string | null;
  readonly repayment: RepaymentTerm | null;
  readonly dueDate: string | null;
  readonly lines: readonly SupplyLine[];
  readonly buyback: BuybackDetails | null;
}

export interface EntryInput {
  readonly type: EntryType;
  readonly entryDate: string;
  readonly batchId?: string | null;
  readonly amount?: string;
  readonly note?: string | null;
  readonly repayment?: RepaymentTerm | null;
  readonly dueDate?: string | null;
  readonly lines?: readonly {
    readonly itemName: string;
    readonly qty: string;
    readonly unit: QtyUnit;
    readonly creditPrice: string;
    readonly cashPrice?: string | null;
  }[];
  readonly buyback?: {
    readonly qtyUnits?: number | null;
    readonly weightKg: string;
    readonly unitPrice: string;
    readonly deductions?: readonly { readonly type: DeductionType; readonly amount: string }[];
  } | null;
}

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);

export const lineTotal = (line: SupplyLine): string =>
  toFixedString(toDecimal(line.qty).times(toDecimal(line.creditPrice)), 2);

/** A field that belongs to one kind of line only. */
function onlyFor(type: EntryType, input: EntryInput, fields: readonly (keyof EntryInput)[]): void {
  if (input.type === type) return;
  const field = fields.find((f) => input[f] !== undefined && input[f] !== null);
  if (field) throw invalid(field, 'otherType', { type });
}

/** The amount that follows from the goods or the weight. Sent along, it has to be the same. */
function workedOut(amount: string, sent: string | undefined): string {
  if (toDecimal(amount).greaterThan(toDecimal(MAX_AMOUNT)))
    throw invalid('amount', 'tooHigh', { max: MAX_AMOUNT });
  if (!toDecimal(amount).greaterThan(0)) throw invalid('amount', 'notAboveZero');
  if (sent !== undefined && !toDecimal(sent).equals(toDecimal(amount))) {
    throw invalid('amount', 'doesNotAddUp', { expected: amount });
  }
  return amount;
}

function supplyOf(input: EntryInput): Pick<EntryData, 'amount' | 'lines' | 'repayment' | 'dueDate'> {
  if (!input.lines?.length) throw invalid('lines', 'required');
  const lines = input.lines.map((l) => ({
    itemName: l.itemName.trim(),
    qty: toFixedString(l.qty, 3),
    unit: l.unit,
    creditPrice: toFixedString(l.creditPrice, 2),
    cashPrice: l.cashPrice ? toFixedString(l.cashPrice, 2) : null,
  }));
  const repayment = input.repayment ?? null;
  const dueDate = input.dueDate ?? null;
  if (repayment === 'BY_DATE' && !dueDate) throw invalid('dueDate', 'required');
  if (repayment !== 'BY_DATE' && dueDate) throw invalid('dueDate', 'onlyByDate');
  if (dueDate && LocalDate.parse(dueDate).isBefore(LocalDate.parse(input.entryDate))) {
    throw invalid('dueDate', 'beforeEntry');
  }
  const amount = workedOut(toFixedString(sum(lines.map(lineTotal)), 2), input.amount);
  return { amount, lines, repayment, dueDate };
}

function buybackOf(input: EntryInput): Pick<EntryData, 'amount' | 'buyback'> {
  const { buyback } = input;
  if (!buyback) throw invalid('buyback', 'required');
  const weightKg = toFixedString(buyback.weightKg, 3);
  const { unitPrice } = buyback;
  const pricingUnit = 'PER_KG' as const;
  const gross = saleGross({ pricingUnit, unitPrice, settlementWeightKg: weightKg, qtyUnits: null });
  const grossAmount = toFixedString(gross ?? 0, 2);
  const deductions = (buyback.deductions ?? []).map((d) => ({
    type: d.type,
    amount: toFixedString(d.amount, 2),
  }));
  const net = toDecimal(grossAmount).minus(sum(deductions.map((d) => d.amount)));
  if (net.isNegative()) throw invalid('buyback.deductions', 'moreThanGross');
  return {
    amount: workedOut(toFixedString(net, 2), input.amount),
    buyback: {
      qtyUnits: buyback.qtyUnits ?? null,
      weightKg,
      pricingUnit,
      unitPrice: toFixedString(unitPrice, 2),
      grossAmount,
      deductions,
    },
  };
}

function amountOf(input: EntryInput): string {
  if (input.amount === undefined) throw invalid('amount', 'required');
  const amount = toDecimal(input.amount);
  if (input.type !== 'ADJUSTMENT' && !amount.greaterThan(0)) throw invalid('amount', 'notAboveZero');
  if (amount.isZero()) throw invalid('amount', 'notZero');
  return toFixedString(amount, 2);
}

/** What the dealer writes down, checked and worked out (FR-DLR-03, -04; D-06, D-07). */
export function toEntryData(input: EntryInput): EntryData {
  onlyFor('CREDIT_SUPPLY', input, ['lines', 'repayment', 'dueDate']);
  onlyFor('BUYBACK', input, ['buyback']);
  const note = input.note?.trim() || null;
  if (input.type === 'ADJUSTMENT' && !note) throw invalid('note', 'required');
  const base = {
    type: input.type,
    entryDate: input.entryDate,
    batchId: input.batchId?.toLowerCase() ?? null,
    note,
    repayment: null,
    dueDate: null,
    lines: [],
    buyback: null,
  };
  if (input.type === 'CREDIT_SUPPLY') return { ...base, ...supplyOf(input) };
  if (input.type === 'BUYBACK') return { ...base, ...buybackOf(input) };
  return { ...base, amount: amountOf(input) };
}
