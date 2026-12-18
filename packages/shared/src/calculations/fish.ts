import { Decimal, type DecimalInput, safeDivide, sum, toDecimal } from '../money/decimal';

/** survivalPct = finalCount / initialStocked × 100. */
export function survivalPct(finalCount: number, initialStocked: number): Decimal | null {
  const r = safeDivide(finalCount, initialStocked);
  return r === null ? null : r.times(100);
}

/** biomassKg = estimatedPopulation × avgWeightKg. */
export function biomassKg(estimatedPopulation: number, avgWeightKg: DecimalInput): Decimal {
  return toDecimal(estimatedPopulation).times(toDecimal(avgWeightKg));
}

/** Single-species FCR = totalFeedKg / (finalBiomass − initialBiomass); null when there was no gain. */
export function fishFcr(
  totalFeedKg: DecimalInput,
  finalBiomassKg: DecimalInput,
  initialBiomassKg: DecimalInput,
): Decimal | null {
  const gain = toDecimal(finalBiomassKg).minus(toDecimal(initialBiomassKg));
  if (!gain.isPositive() || gain.isZero()) return null;
  return toDecimal(totalFeedKg).dividedBy(gain);
}

/** Specific growth rate, %/day = (ln(finalWeight) − ln(initialWeight)) / days × 100. */
export function sgrPctPerDay(
  initialWeight: DecimalInput,
  finalWeight: DecimalInput,
  days: number,
): Decimal | null {
  const w0 = toDecimal(initialWeight);
  const w1 = toDecimal(finalWeight);
  if (days <= 0 || !w0.isPositive() || !w1.isPositive() || w0.isZero() || w1.isZero()) return null;
  return w1.ln().minus(w0.ln()).dividedBy(days).times(100);
}

/** stockingDensity = count / areaDecimals (fish per decimal). */
export function stockingDensity(count: number, areaDecimals: DecimalInput): Decimal | null {
  return safeDivide(count, areaDecimals);
}

/** dailyFeedKg = biomassKg × feedingRatePct / 100 (rate comes from the expert feed table). */
export function dailyFeedKg(biomass: DecimalInput, feedingRatePct: DecimalInput): Decimal {
  return toDecimal(biomass).times(toDecimal(feedingRatePct)).dividedBy(100);
}

export interface SpeciesStanding {
  readonly key: string;
  readonly population: number;
  readonly avgWeightKg: DecimalInput;
}

/** pondBiomassKg = Σ population_s × avgWeight_s (polyculture). */
export function pondBiomassKg(species: readonly SpeciesStanding[]): Decimal {
  return sum(species.map((s) => biomassKg(s.population, s.avgWeightKg)));
}

/**
 * pondFcr = totalFeedKg / (harvestedKg + currentBiomass − initialBiomass − restockedBiomass);
 * null when the denominator is not positive.
 */
export function pondFcr(input: {
  readonly totalFeedKg: DecimalInput;
  readonly harvestedKg: DecimalInput;
  readonly currentBiomassKg: DecimalInput;
  readonly initialBiomassKg: DecimalInput;
  readonly restockedBiomassKg: DecimalInput;
}): Decimal | null {
  const gain = toDecimal(input.harvestedKg)
    .plus(toDecimal(input.currentBiomassKg))
    .minus(toDecimal(input.initialBiomassKg))
    .minus(toDecimal(input.restockedBiomassKg));
  if (!gain.isPositive() || gain.isZero()) return null;
  return toDecimal(input.totalFeedKg).dividedBy(gain);
}

/** speciesFeedShare_s = biomass_s / pondBiomass at the latest sampling. Shares sum to 1. */
export function speciesFeedShares(species: readonly SpeciesStanding[]): Map<string, Decimal> {
  const total = pondBiomassKg(species);
  const out = new Map<string, Decimal>();
  for (const s of species) {
    const share = safeDivide(biomassKg(s.population, s.avgWeightKg), total);
    out.set(s.key, share ?? new Decimal(0));
  }
  return out;
}

/** rollingPeriodProfit = revenueInPeriod − costsInPeriod ± ΔstandingBiomassValue (optional). */
export function rollingPeriodProfit(
  revenueInPeriod: DecimalInput,
  costsInPeriod: DecimalInput,
  deltaStandingBiomassValue: DecimalInput = 0,
): Decimal {
  return toDecimal(revenueInPeriod)
    .minus(toDecimal(costsInPeriod))
    .plus(toDecimal(deltaStandingBiomassValue));
}
