import { type SpeciesGroup } from '@prisma/client';

import {
  avgWeightFromSaleKg,
  batchStageAt,
  biomassKg,
  curveTargetAt,
  epef,
  fcr,
  livabilityPct,
  liveWeightProducedKg,
  mortalityPct,
  population,
} from '../../../shared/calculations';
import { type LocalDate, toDecimal, toFixedString } from '../../../shared/money';
import { type BatchTotals } from './batch.rules';

export interface KpiInput {
  readonly group: SpeciesGroup;
  readonly startDate: LocalDate;
  /** The day the figures are for; the closing day once closed. */
  readonly asOf: LocalDate;
  readonly closed: boolean;
  readonly initialQty: number;
  readonly totals: BatchTotals;
  /** Settlement weight of all sales. */
  readonly soldWeightKg: string;
  /** From the latest weight sample; null before the first. */
  readonly latestAvgWeightKg: string | null;
  readonly costToDate: string;
  readonly template: {
    readonly curves: readonly {
      readonly day: number;
      readonly weightG: string | null;
      readonly cumFcr: string | null;
    }[];
    readonly feedPhases: readonly {
      readonly code: string;
      readonly fromDay: number;
      readonly toDay: number | null;
    }[];
  } | null;
}

/** The figures of FR-BAT-08, as fixed-scale strings. Unknown is null, never zero. */
export interface BatchKpis {
  readonly asOf: string;
  readonly ageDays: number;
  readonly stage: string | null;
  readonly population: number;
  readonly cumMortality: number;
  readonly cumCulls: number;
  readonly lostUnits: number;
  readonly soldUnits: number;
  readonly mortalityPct: string;
  readonly livabilityPct: string;
  readonly cumFeedKg: string;
  readonly latestAvgWeightKg: string | null;
  readonly targetAvgWeightKg: string | null;
  readonly fcr: string | null;
  readonly fcrTarget: string | null;
  readonly epef: string | null;
  readonly biomassKg: string | null;
  readonly costToDate: string;
}

/**
 * KPIs of one batch (DomainModel §5.1). FCR needs a produced weight, so it is null before the first
 * weight sample or sale; EPEF is a closing figure for meat birds. Fish FCR and SGR come with samples.
 */
export function computeKpis(input: KpiInput): BatchKpis {
  const { totals, closed, initialQty } = input;
  const age = Math.max(0, input.startDate.daysUntil(input.asOf));
  const left = population({
    initialQty,
    cumMortality: totals.mortality,
    cumCulls: totals.culls,
    unitsSold: totals.sold,
    lost: totals.lost,
  });
  const isFish = input.group === 'FISH';
  const weight = input.latestAvgWeightKg;
  const produced = liveWeightProducedKg({
    soldSettlementWeightKg: input.soldWeightKg,
    isClosed: closed,
    population: left,
    ...(weight === null ? {} : { latestAvgWeightKg: weight }),
  });
  // Birds still standing without a known weight would make the FCR look too high.
  const hasWeight = weight !== null || (left === 0 && totals.sold > 0);
  const ratio = isFish || !hasWeight ? null : fcr(totals.feedKg, produced);
  const livability = livabilityPct(initialQty, totals.mortality, totals.culls);
  const soldAverage = avgWeightFromSaleKg(input.soldWeightKg, totals.sold);
  const index =
    closed && ratio && livability && soldAverage
      ? epef({ livabilityPct: livability, avgWeightKg: soldAverage, ageDays: age, fcr: ratio })
      : null;
  const curves = input.template?.curves ?? [];
  const targetG = curveTargetAt(
    curves.map((c) => ({ day: c.day, value: c.weightG })),
    age,
  );
  const targetFcr = curveTargetAt(
    curves.map((c) => ({ day: c.day, value: c.cumFcr })),
    age,
  );
  return {
    asOf: input.asOf.toString(),
    ageDays: age,
    stage: batchStageAt(input.template?.feedPhases ?? [], age),
    population: left,
    cumMortality: totals.mortality,
    cumCulls: totals.culls,
    lostUnits: totals.lost,
    soldUnits: totals.sold,
    mortalityPct: toFixedString(mortalityPct(initialQty, totals.mortality, totals.culls) ?? 0, 2),
    livabilityPct: toFixedString(livability ?? 0, 2),
    cumFeedKg: toFixedString(totals.feedKg, 3),
    latestAvgWeightKg: weight === null ? null : toFixedString(weight, 3),
    targetAvgWeightKg: targetG && toFixedString(targetG.dividedBy(1000), 3),
    fcr: ratio && toFixedString(ratio, 2),
    fcrTarget: targetFcr && toFixedString(targetFcr, 2),
    epef: index && toFixedString(index, 1),
    biomassKg: weight === null ? null : toFixedString(biomassKg(left, toDecimal(weight)), 3),
    costToDate: toFixedString(input.costToDate, 2),
  };
}
