import { type Decimal, type DecimalInput, safeDivide, toDecimal } from '../money/decimal';

function pct(part: DecimalInput, whole: DecimalInput): Decimal | null {
  const r = safeDivide(part, whole);
  return r === null ? null : r.times(100);
}

/** Hen-day production % = eggsToday / hensAliveAtStartOfDay × 100 (DomainModel §5.3). */
export function hdpPct(eggsToday: number, hensAliveAtStartOfDay: number): Decimal | null {
  return pct(eggsToday, hensAliveAtStartOfDay);
}

/** Hen-housed % = cumEggs / hensHoused × 100 for the period. */
export function henHousedPct(cumEggs: number, hensHoused: number): Decimal | null {
  return pct(cumEggs, hensHoused);
}

/** Feed per dozen eggs (kg) = feedKg / (eggs / 12). */
export function feedPerDozenKg(feedKg: DecimalInput, eggs: number): Decimal | null {
  const dozens = safeDivide(eggs, 12);
  return dozens === null ? null : safeDivide(feedKg, dozens);
}

/** Egg mass (g per hen-day) = eggsPerHenPerDay × avgEggWeightG. */
export function eggMassGPerHenDay(eggsPerHenPerDay: DecimalInput, avgEggWeightG: DecimalInput): Decimal {
  return toDecimal(eggsPerHenPerDay).times(toDecimal(avgEggWeightG));
}

/** Cost per dozen = periodCost / (eggs / 12). */
export function costPerDozen(periodCost: DecimalInput, eggs: number): Decimal | null {
  const dozens = safeDivide(eggs, 12);
  return dozens === null ? null : safeDivide(periodCost, dozens);
}
