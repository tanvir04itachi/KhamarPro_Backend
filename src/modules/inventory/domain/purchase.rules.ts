import { type PaymentMethod, type PaymentStatus, type QtyUnit, type StockUnit } from '@prisma/client';

import { landedUnitCosts, PACK_UNITS, toStockUnit } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';

export interface PurchaseLineData {
  readonly itemId: string;
  readonly qty: string;
  readonly qtyUnit: QtyUnit;
  readonly unitPrice: string;
  readonly cashUnitPrice: string | null;
  readonly lineTotal: string;
  readonly batchNo: string | null;
  readonly expiryDate: string | null;
}

/** A bill as it is saved, decimals as fixed-scale strings. */
export interface PurchaseData {
  readonly farmId: string;
  readonly supplierId: string;
  readonly purchaseDate: string;
  readonly lines: readonly PurchaseLineData[];
  readonly discount: string;
  readonly transportCost: string;
  readonly total: string;
  readonly paid: string;
  readonly due: string;
  readonly dueDate: string | null;
  readonly paymentStatus: PaymentStatus;
  readonly paymentMethod: PaymentMethod | null;
  readonly notes: string | null;
}

export interface PurchaseInput {
  readonly farmId: string;
  readonly supplierId: string;
  readonly purchaseDate: string;
  readonly lines: readonly {
    readonly itemId: string;
    readonly qty: string;
    readonly qtyUnit: QtyUnit;
    readonly unitPrice: string;
    readonly cashUnitPrice?: string | null;
    readonly batchNo?: string | null;
    readonly expiryDate?: string | null;
  }[];
  readonly discount?: string;
  readonly transportCost?: string;
  readonly paymentStatus: PaymentStatus;
  readonly paidAmount?: string;
  readonly paymentMethod?: PaymentMethod | null;
  readonly dueDate?: string | null;
  readonly notes?: string | null;
}

/** What the money columns hold with room to add up; more than this is a typing error. */
const MAX_TOTAL = '9999999999.99';
const MAX_UNIT_COST = '99999999';

const invalid = (field: string, issue: string, more: Record<string, unknown> = {}) =>
  new DomainError('VALIDATION_FAILED', [{ field, issue, ...more }]);
const money = (value: string | undefined): string => toFixedString(value ?? 0, 2);

/** Works out the sums of a bill and checks that they fit the way it was paid (FR-INV-02). */
export function toPurchaseData(input: PurchaseInput, today: LocalDate): PurchaseData {
  const date = LocalDate.parse(input.purchaseDate);
  if (date.isAfter(today)) throw invalid('purchaseDate', 'inFuture');
  const lines = input.lines.map((l, i): PurchaseLineData => {
    if (l.expiryDate && LocalDate.parse(l.expiryDate).isBefore(date)) {
      throw invalid(`lines.${i}.expiryDate`, 'beforePurchase');
    }
    return {
      itemId: l.itemId.toLowerCase(),
      qty: toFixedString(l.qty, 3),
      qtyUnit: l.qtyUnit,
      unitPrice: money(l.unitPrice),
      cashUnitPrice: l.cashUnitPrice ? money(l.cashUnitPrice) : null,
      lineTotal: toFixedString(toDecimal(l.qty).times(toDecimal(l.unitPrice)), 2),
      batchNo: l.batchNo ?? null,
      expiryDate: l.expiryDate ?? null,
    };
  });
  const goods = sum(lines.map((l) => l.lineTotal));
  const discount = money(input.discount);
  const transportCost = money(input.transportCost);
  if (goods.lessThan(toDecimal(discount))) throw invalid('discount', 'moreThanLines');
  // The transport is shared by value, so something must have one.
  if (goods.isZero() && !toDecimal(transportCost).isZero()) throw invalid('transportCost', 'noLineValue');
  const total = goods.minus(toDecimal(discount)).plus(toDecimal(transportCost));
  if (total.greaterThan(toDecimal(MAX_TOTAL))) throw invalid('lines', 'totalTooHigh', { max: MAX_TOTAL });

  const { paymentStatus } = input;
  const paid = toDecimal(input.paidAmount ?? (paymentStatus === 'PAID' ? total : 0));
  const due = total.minus(paid);
  const fits = {
    PAID: due.isZero(),
    PARTIAL: paid.greaterThan(0) && due.greaterThan(0),
    CREDIT: paid.isZero() && due.greaterThan(0),
  }[paymentStatus];
  if (!fits) {
    throw invalid('paidAmount', 'notMatchingStatus', { paymentStatus, total: toFixedString(total, 2) });
  }
  const paymentMethod = input.paymentMethod ?? null;
  if (paid.greaterThan(0) !== (paymentMethod !== null)) {
    throw invalid('paymentMethod', paymentMethod ? 'nothingPaid' : 'required');
  }
  const dueDate = input.dueDate ?? null;
  if (dueDate && due.isZero()) throw invalid('dueDate', 'nothingDue');
  if (dueDate && LocalDate.parse(dueDate).isBefore(date)) throw invalid('dueDate', 'beforePurchase');
  return {
    farmId: input.farmId.toLowerCase(),
    supplierId: input.supplierId.toLowerCase(),
    purchaseDate: date.toString(),
    lines,
    discount,
    transportCost,
    total: toFixedString(total, 2),
    paid: toFixedString(paid, 2),
    due: toFixedString(due, 2),
    dueDate,
    paymentStatus,
    paymentMethod,
    notes: input.notes?.trim() || null,
  };
}

/**
 * Nothing paid yet. What is paid and due of a bill follows the payments: the money that came with it is the
 * first of them.
 */
export const unpaid = (data: PurchaseData): PurchaseData => ({
  ...data,
  paid: '0.00',
  due: data.total,
  paymentStatus: toDecimal(data.total).isZero() ? 'PAID' : 'CREDIT',
});

/** A bill the way it was written down, with `paid` at that time. */
export function asWritten(data: PurchaseData, paid: string): PurchaseData {
  const due = toDecimal(data.total).minus(toDecimal(paid));
  const open = toDecimal(paid).isZero() ? 'CREDIT' : 'PARTIAL';
  return { ...data, paid, due: toFixedString(due, 2), paymentStatus: due.isZero() ? 'PAID' : open };
}

export interface ItemMeasure {
  readonly unit: StockUnit;
  readonly packSizeKg: string | null;
  readonly dosesPerVial: number | null;
}

/** What one line puts into stock. */
export interface LineStock {
  readonly qtyBase: string;
  /** With its share of transport and discount; the values of all lines add up to the total of the bill. */
  readonly value: string;
  readonly unitCost: string;
}

/** Quantities in the units of the items, and the landed cost (DomainModel §5.8). */
export function stockOfLines(
  data: Pick<PurchaseData, 'lines' | 'discount' | 'transportCost'>,
  items: ReadonlyMap<string, ItemMeasure>,
): LineStock[] {
  const quantities = data.lines.map(({ itemId, qty, qtyUnit }, i) => {
    const item = items.get(itemId);
    if (!item) throw invalid(`lines.${i}.itemId`, 'notFound', { itemId });
    const base = toStockUnit(qty, qtyUnit, item.unit, item.packSizeKg ?? item.dosesPerVial);
    if (!base) {
      const issue = qtyUnit === PACK_UNITS[item.unit] ? 'packSizeMissing' : 'unitDoesNotFit';
      throw invalid(`lines.${i}.qtyUnit`, issue, { itemId, unit: item.unit });
    }
    const qtyBase = toFixedString(base, 3);
    if (toDecimal(qtyBase).isZero()) throw invalid(`lines.${i}.qty`, 'tooSmall');
    return qtyBase;
  });
  const costs = landedUnitCosts(
    data.lines.map((l, i) => ({ key: String(i), qty: quantities[i] ?? '0', lineValue: l.lineTotal })),
    data.transportCost,
    data.discount,
  );
  return quantities.map((qtyBase, i) => {
    const cost = costs.get(String(i)) ?? toDecimal(0);
    if (cost.greaterThan(toDecimal(MAX_UNIT_COST))) {
      throw invalid(`lines.${i}.unitPrice`, 'costTooHigh', { max: MAX_UNIT_COST });
    }
    return {
      qtyBase,
      value: toFixedString(cost.times(toDecimal(qtyBase)), 2),
      unitCost: toFixedString(cost, 6),
    };
  });
}
