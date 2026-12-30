import { type BatchStage } from '../enums/domain';
import { Decimal, type DecimalInput, safeDivide, sum, toDecimal } from '../money/decimal';

/** One day of a batch template curve; a value is null where its source gives none. */
export interface CurveTarget {
  readonly day: number;
  readonly value: DecimalInput | null;
}

/**
 * The template target on a day, on a straight line between the two nearest given days (DomainModel
 * §5.11). Null before the first and after the last given day: a target is never extrapolated.
 */
export function curveTargetAt(points: readonly CurveTarget[], day: number): Decimal | null {
  let before: { day: number; value: Decimal } | null = null;
  const sorted = [...points].sort((a, b) => a.day - b.day);
  for (const p of sorted) {
    if (p.value === null) continue;
    const point = { day: p.day, value: toDecimal(p.value) };
    if (point.day === day) return point.value;
    if (point.day > day) {
      if (before === null) return null;
      const share = new Decimal(day - before.day).dividedBy(point.day - before.day);
      return before.value.plus(point.value.minus(before.value).times(share));
    }
    before = point;
  }
  return null;
}

/** deviationPct = (actual − target) / target × 100 (FR-SMP-02); null without a target above zero. */
export function deviationPct(actual: DecimalInput, target: DecimalInput): Decimal | null {
  const r = safeDivide(toDecimal(actual).minus(toDecimal(target)), target);
  return r === null ? null : r.times(100);
}

export interface FeedPhaseRange {
  readonly code: string;
  readonly fromDay: number;
  readonly toDay: number | null;
}

const STAGE_OF_PHASE: Readonly<Record<string, BatchStage>> = {
  STARTER: 'BROODING',
  GROWER: 'GROWING',
  FINISHER: 'FINISHING',
};

/** The stage on a day (FR-BAT-04), from the feed phases of the batch's template; null without one. */
export function batchStageAt(phases: readonly FeedPhaseRange[], day: number): BatchStage | null {
  const phase = phases.find((p) => day >= p.fromDay && (p.toDay === null || day <= p.toDay));
  return (phase && STAGE_OF_PHASE[phase.code]) ?? null;
}

/** placementCost = initialQty × unitCost + Σ transport and other placement costs (FR-BAT-02). */
export function placementCost(
  initialQty: number,
  unitCost: DecimalInput,
  extraCosts: readonly DecimalInput[] = [],
): Decimal {
  return toDecimal(initialQty).times(toDecimal(unitCost)).plus(sum(extraCosts));
}
