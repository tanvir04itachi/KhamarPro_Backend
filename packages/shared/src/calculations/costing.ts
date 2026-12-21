import { Decimal, type DecimalInput, sum, toDecimal } from '../money/decimal';
import { allocateProportional } from './allocation';

/**
 * Weighted-average cost after a purchase (FR-INV-08, DomainModel §5.8):
 * avgCost = (qtyOnHand × avgCost + qtyIn × unitCostIn) / (qtyOnHand + qtyIn).
 */
export function wavgAfterPurchase(input: {
  readonly qtyOnHand: DecimalInput;
  readonly avgCost: DecimalInput;
  readonly qtyIn: DecimalInput;
  readonly unitCostIn: DecimalInput;
}): Decimal {
  const onHand = Decimal.max(toDecimal(input.qtyOnHand), 0);
  const qtyIn = toDecimal(input.qtyIn);
  const totalQty = onHand.plus(qtyIn);
  if (totalQty.isZero() || totalQty.isNegative()) return toDecimal(input.unitCostIn);
  return onHand
    .times(toDecimal(input.avgCost))
    .plus(qtyIn.times(toDecimal(input.unitCostIn)))
    .dividedBy(totalQty);
}

/** Cost of consuming `qty` at the current weighted-average cost. */
export function wavgConsumptionCost(qty: DecimalInput, avgCost: DecimalInput): Decimal {
  return toDecimal(qty).times(toDecimal(avgCost));
}

export interface StockLotBalance {
  readonly lotId: string;
  readonly qtyRemaining: DecimalInput;
  readonly unitCost: DecimalInput;
}

export interface FifoResult {
  readonly takes: readonly { readonly lotId: string; readonly qty: Decimal; readonly cost: Decimal }[];
  readonly totalCost: Decimal;
  /** Quantity that could not be covered by stock (BR-03: needs an override with a reason). */
  readonly shortfall: Decimal;
}

/**
 * FIFO consumption: take from the oldest lot with stock first, splitting across lots.
 * `lots` must be ordered oldest → newest. cost = Σ lotQty × lotUnitCost.
 */
export function consumeFifo(lots: readonly StockLotBalance[], qty: DecimalInput): FifoResult {
  let remaining = toDecimal(qty);
  if (remaining.isNegative()) throw new RangeError('Quantity must be ≥ 0');
  const takes: { lotId: string; qty: Decimal; cost: Decimal }[] = [];
  for (const lot of lots) {
    if (remaining.isZero()) break;
    const available = toDecimal(lot.qtyRemaining);
    if (!available.greaterThan(0)) continue;
    const take = Decimal.min(available, remaining);
    takes.push({ lotId: lot.lotId, qty: take, cost: take.times(toDecimal(lot.unitCost)) });
    remaining = remaining.minus(take);
  }
  return { takes, totalCost: sum(takes.map((t) => t.cost)), shortfall: remaining };
}

export interface PurchaseLine {
  readonly key: string;
  readonly qty: DecimalInput;
  readonly lineValue: DecimalInput;
}

/**
 * Landed unit cost per line: the line's value plus its share of transport, minus its share of the
 * discount, shared by line value, divided by quantity (DomainModel §5.8).
 */
export function landedUnitCosts(
  lines: readonly PurchaseLine[],
  transport: DecimalInput = 0,
  discount: DecimalInput = 0,
): Map<string, Decimal> {
  const shares = lines.map((l) => ({ key: l.key, weight: l.lineValue }));
  const transportShare = new Map(allocateProportional(transport, shares).map((a) => [a.key, a.amount]));
  const discountShare = new Map(allocateProportional(discount, shares).map((a) => [a.key, a.amount]));
  const out = new Map<string, Decimal>();
  for (const l of lines) {
    const qty = toDecimal(l.qty);
    if (qty.isZero()) throw new RangeError(`Line "${l.key}" has zero quantity`);
    const landed = toDecimal(l.lineValue)
      .plus(transportShare.get(l.key) ?? 0)
      .minus(discountShare.get(l.key) ?? 0);
    out.set(l.key, landed.dividedBy(qty));
  }
  return out;
}
