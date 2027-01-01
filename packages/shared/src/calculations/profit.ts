import { type ProfitMode } from '../enums/domain';
import { type Decimal, type DecimalInput, safeDivide, sum, toDecimal } from '../money/decimal';

/** Revenue of a sale priced per kg: settlement weight × price per kg. */
export function saleRevenue(settlementWeightKg: DecimalInput, pricePerKg: DecimalInput): Decimal {
  return toDecimal(settlementWeightKg).times(toDecimal(pricePerKg));
}

export interface CostLine {
  readonly amount: DecimalInput;
  /** DIRECT costs are assigned to the batch; ALLOCATED costs are its share of shared overheads. */
  readonly kind: 'DIRECT' | 'ALLOCATED';
}

export interface BatchProfit {
  readonly totalCost: Decimal;
  readonly profit: Decimal;
  /** totalCost / liveWeightSoldKg; null until something has been sold (or weighed, see below). */
  readonly costPerKg: Decimal | null;
  /** Equal to costPerKg (DomainModel §5.1). */
  readonly breakEvenPricePerKg: Decimal | null;
  /** totalCost / units: per bird or fish (FR-FIN-03); null without units. */
  readonly costPerUnit: Decimal | null;
}

/**
 * Batch profit in DIRECT mode (direct costs only) or FULL mode (direct + allocated overhead),
 * DomainModel §5.9 and AC-02. For a batch that still runs, give what was sold and what stands there now
 * together: then the cost per kg is an estimate for all of it.
 */
export function batchProfit(input: {
  readonly revenue: DecimalInput;
  readonly costs: readonly CostLine[];
  readonly mode: ProfitMode;
  readonly liveWeightSoldKg: DecimalInput;
  readonly units?: number;
}): BatchProfit {
  const included = input.mode === 'FULL' ? input.costs : input.costs.filter((c) => c.kind === 'DIRECT');
  const totalCost = sum(included.map((c) => c.amount));
  const perKg = safeDivide(totalCost, input.liveWeightSoldKg);
  return {
    totalCost,
    profit: toDecimal(input.revenue).minus(totalCost),
    costPerKg: perKg,
    breakEvenPricePerKg: perKg,
    costPerUnit: safeDivide(totalCost, input.units ?? 0),
  };
}

/** A running batch sold today at this price: what it would bring in all, and the profit (W-45). */
export function projectedProfit(input: {
  readonly revenue: DecimalInput;
  readonly totalCost: DecimalInput;
  /** Of the animals that stand there now. */
  readonly biomassKg: DecimalInput;
  readonly pricePerKg: DecimalInput;
}): { readonly revenue: Decimal; readonly profit: Decimal } {
  const revenue = toDecimal(input.revenue).plus(saleRevenue(input.biomassKg, input.pricePerKg));
  return { revenue, profit: revenue.minus(toDecimal(input.totalCost)) };
}

/** Partner's share: periodProfit × sharePct / 100 (DomainModel §5.6). */
export function partnerProfit(periodProfit: DecimalInput, sharePct: DecimalInput): Decimal {
  return toDecimal(periodProfit).times(toDecimal(sharePct)).dividedBy(100);
}

/** partnerPayable = partnerProfit + capitalReturned − drawings. */
export function partnerPayable(
  partnerProfitAmount: DecimalInput,
  capitalReturned: DecimalInput,
  drawings: DecimalInput,
): Decimal {
  return toDecimal(partnerProfitAmount).plus(toDecimal(capitalReturned)).minus(toDecimal(drawings));
}
