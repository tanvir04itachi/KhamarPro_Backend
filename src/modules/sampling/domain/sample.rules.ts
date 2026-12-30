import { cvPct, dailyGainG, deviationPct } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { type Decimal, LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';

/** One weighing, decimals as fixed-scale strings. */
export interface SampleData {
  readonly sampleDate: string;
  readonly sampleCount: number;
  readonly totalWeightKg: string;
  /** Empty when only the total was weighed. */
  readonly individualWeightsKg: readonly string[];
  readonly notes: string | null;
}

export interface SampleFigures {
  /** Six decimals: fry weigh only a few grams. */
  readonly avgWeightKg: string;
  /** Null below two individual weights (DomainModel §5.4). */
  readonly cvPct: string | null;
}

const invalid = (detail: Record<string, unknown> & { readonly field: string; readonly issue: string }) =>
  new DomainError('VALIDATION_FAILED', [detail]);

/** The weights of a sample must fit together; the total may be left out when every animal was weighed. */
export function toSampleData(input: {
  readonly sampleDate: string;
  readonly sampleCount: number;
  readonly totalWeightKg?: string;
  readonly individualWeightsKg?: readonly string[];
  readonly notes?: string | null;
}): SampleData {
  const weights = (input.individualWeightsKg ?? []).map((w) => toFixedString(w, 3));
  if (weights.length > 0 && weights.length !== input.sampleCount) {
    throw invalid({ field: 'individualWeightsKg', issue: 'countMismatch', count: weights.length });
  }
  const added = weights.length > 0 ? toFixedString(sum(weights), 3) : null;
  const total = input.totalWeightKg === undefined ? added : toFixedString(input.totalWeightKg, 3);
  if (total === null) throw invalid({ field: 'totalWeightKg', issue: 'required' });
  if (added !== null && added !== total) {
    throw invalid({ field: 'totalWeightKg', issue: 'notSumOfWeights', sum: added });
  }
  return {
    sampleDate: input.sampleDate,
    sampleCount: input.sampleCount,
    totalWeightKg: total,
    individualWeightsKg: weights,
    notes: input.notes?.trim() || null,
  };
}

/** Average weight and uniformity (FR-SMP-01). */
export function sampleFigures(data: SampleData): SampleFigures {
  const average = toDecimal(data.totalWeightKg).dividedBy(data.sampleCount);
  const avgWeightKg = toFixedString(average, 6);
  if (toDecimal(avgWeightKg).isZero()) throw invalid({ field: 'totalWeightKg', issue: 'tooLight' });
  const cv = cvPct(data.individualWeightsKg);
  return { avgWeightKg, cvPct: cv && toFixedString(cv, 2) };
}

/** Nobody can weigh more animals than were alive that morning. */
export function assertAlive(sampleCount: number, population: number): void {
  if (sampleCount > population) {
    throw invalid({ field: 'sampleCount', issue: 'moreThanPopulation', population });
  }
}

export interface GrowthPoint {
  readonly sampleId: string | null;
  readonly sampleDate: string;
  readonly ageDays: number;
  readonly avgWeightG: string;
  readonly targetWeightG: string | null;
  /** Weight above (+) or below (−) the target; null without a target for that age. */
  readonly deviationPct: string | null;
  /** Since the point before; null for the first. */
  readonly dailyGainG: string | null;
}

export const grams = (kg: string): Decimal => toDecimal(kg).times(1000);

/** Weight against the target of an age, both in grams (FR-SMP-02). */
export function againstTarget(
  avgWeightKg: string,
  targetG: Decimal | null,
): { readonly targetWeightG: string | null; readonly deviationPct: string | null } {
  const deviation = targetG && deviationPct(grams(avgWeightKg), targetG);
  return {
    targetWeightG: targetG && toFixedString(targetG, 3),
    deviationPct: deviation && toFixedString(deviation, 2),
  };
}

/**
 * The growth of a batch (M-73): the weight at placement when it is known, then one point per day. When a
 * day was weighed again the later sample counts, as in the batch figures. Samples come in the order they
 * were saved.
 */
export function growthPoints(input: {
  readonly startDate: LocalDate;
  readonly initialAvgWeightKg: string | null;
  readonly samples: readonly {
    readonly id: string;
    readonly sampleDate: string;
    readonly avgWeightKg: string;
  }[];
  readonly targetAt: (ageDays: number) => Decimal | null;
}): GrowthPoint[] {
  const byDay = new Map<string, { readonly id: string | null; readonly avgWeightKg: string }>();
  if (input.initialAvgWeightKg !== null) {
    byDay.set(input.startDate.toString(), { id: null, avgWeightKg: input.initialAvgWeightKg });
  }
  for (const s of input.samples) byDay.set(s.sampleDate, s);
  const days = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1));
  return days.map(([date, { id, avgWeightKg }], i) => {
    const ageDays = input.startDate.daysUntil(LocalDate.parse(date));
    const before = days[i - 1];
    const gain =
      before &&
      dailyGainG(
        before[1].avgWeightKg,
        avgWeightKg,
        LocalDate.parse(before[0]).daysUntil(LocalDate.parse(date)),
      );
    return {
      sampleId: id,
      sampleDate: date,
      ageDays,
      avgWeightG: toFixedString(grams(avgWeightKg), 3),
      ...againstTarget(avgWeightKg, input.targetAt(ageDays)),
      dailyGainG: gain ? toFixedString(gain, 2) : null,
    };
  });
}
