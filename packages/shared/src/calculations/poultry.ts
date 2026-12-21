import { type LocalDate } from '../dates/local-date';
import { Decimal, type DecimalInput, safeDivide, toDecimal } from '../money/decimal';

/** Counts that change a batch's population (DomainModel INV-01). All are whole numbers ≥ 0. */
export interface PopulationInput {
  readonly initialQty: number;
  readonly restockedQty?: number;
  readonly cumMortality: number;
  readonly cumCulls: number;
  readonly unitsSold: number;
  readonly transferredOut?: number;
  readonly transferredIn?: number;
  readonly lost?: number;
}

function count(name: string, value: number | undefined): number {
  const v = value ?? 0;
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`${name} must be a whole number ≥ 0, got ${v}`);
  return v;
}

/**
 * population = initialQty + restocked − mortality − culls − sold − transferredOut + transferredIn − lost
 * (INV-01). Derived, never stored as an editable field. May be negative here: callers enforce BR-01.
 */
export function population(input: PopulationInput): number {
  return (
    count('initialQty', input.initialQty) +
    count('restockedQty', input.restockedQty) -
    count('cumMortality', input.cumMortality) -
    count('cumCulls', input.cumCulls) -
    count('unitsSold', input.unitsSold) -
    count('transferredOut', input.transferredOut) +
    count('transferredIn', input.transferredIn) -
    count('lost', input.lost)
  );
}

/** mortalityPct = (cumMortality + cumCulls) / initialQty × 100; null when initialQty is 0. */
export function mortalityPct(initialQty: number, cumMortality: number, cumCulls: number): Decimal | null {
  const dead = new Decimal(count('cumMortality', cumMortality) + count('cumCulls', cumCulls));
  const r = safeDivide(dead, count('initialQty', initialQty));
  return r === null ? null : r.times(100);
}

/** livabilityPct = 100 − mortalityPct. */
export function livabilityPct(initialQty: number, cumMortality: number, cumCulls: number): Decimal | null {
  const m = mortalityPct(initialQty, cumMortality, cumCulls);
  return m === null ? null : new Decimal(100).minus(m);
}

/**
 * Live weight produced: sold settlement weight, plus standing weight (population × latest average)
 * while the batch is open (DomainModel §5.1).
 */
export function liveWeightProducedKg(input: {
  readonly soldSettlementWeightKg: DecimalInput;
  readonly isClosed: boolean;
  readonly population?: number;
  readonly latestAvgWeightKg?: DecimalInput;
}): Decimal {
  const sold = toDecimal(input.soldSettlementWeightKg);
  if (input.isClosed) return sold;
  const standing = toDecimal(input.latestAvgWeightKg ?? 0).times(count('population', input.population));
  return sold.plus(standing);
}

/** fcr = cumFeedKg / liveWeightProducedKg; null when no weight has been produced. */
export function fcr(cumFeedKg: DecimalInput, liveWeightProducedKg: DecimalInput): Decimal | null {
  return safeDivide(cumFeedKg, liveWeightProducedKg);
}

/** Average weight of sold birds on a closed batch: liveWeightSoldKg / unitsSold. */
export function avgWeightFromSaleKg(liveWeightSoldKg: DecimalInput, unitsSold: number): Decimal | null {
  return safeDivide(liveWeightSoldKg, count('unitsSold', unitsSold));
}

/** EPEF = (livabilityPct × avgWeightKg × 100) / (ageDays × fcr); null when age or FCR is zero. */
export function epef(input: {
  readonly livabilityPct: DecimalInput;
  readonly avgWeightKg: DecimalInput;
  readonly ageDays: number;
  readonly fcr: DecimalInput;
}): Decimal | null {
  const numerator = toDecimal(input.livabilityPct).times(toDecimal(input.avgWeightKg)).times(100);
  return safeDivide(numerator, toDecimal(count('ageDays', input.ageDays)).times(toDecimal(input.fcr)));
}

/** dailyGainG = (avgWeightEnd − avgWeightStart) × 1000 / days; null when days is 0. */
export function dailyGainG(
  avgWeightStartKg: DecimalInput,
  avgWeightEndKg: DecimalInput,
  days: number,
): Decimal | null {
  const gainG = toDecimal(avgWeightEndKg).minus(toDecimal(avgWeightStartKg)).times(1000);
  return safeDivide(gainG, count('days', days));
}

/** costPerKg = totalCost / liveWeightSoldKg; also the break-even price per kg. */
export function costPerKg(totalCost: DecimalInput, liveWeightSoldKg: DecimalInput): Decimal | null {
  return safeDivide(totalCost, liveWeightSoldKg);
}

/**
 * Age in days on `recordDate`. The day of placement is day 0 unless the template counts it as day 1
 * (DomainModel §5.1).
 */
export function ageDays(startDate: LocalDate, recordDate: LocalDate, placementDay: 0 | 1 = 0): number {
  return startDate.daysUntil(recordDate) + placementDay;
}
