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
  /** totalCost / liveWeightSoldKg; null until something has been sold. */
  readonly costPerKg: Decimal | null;
  /** Equal to costPerKg (DomainModel §5.1). */
  readonly breakEvenPricePerKg: Decimal | null;
}

/**
 * Batch profit in DIRECT mode (direct costs only) or FULL mode (direct + allocated overhead),
 * DomainModel §5.9 and AC-02.
 */
export function batchProfit(input: {
  readonly revenue: DecimalInput;
  readonly costs: readonly CostLine[];
  readonly mode: ProfitMode;
  readonly liveWeightSoldKg: DecimalInput;
}): BatchProfit {
  const included = input.mode === 'FULL' ? input.costs : input.costs.filter((c) => c.kind === 'DIRECT');
  const totalCost = sum(included.map((c) => c.amount));
  const perKg = safeDivide(totalCost, input.liveWeightSoldKg);
  return {
    totalCost,
    profit: toDecimal(input.revenue).minus(totalCost),
    costPerKg: perKg,
    breakEvenPricePerKg: perKg,
  };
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
