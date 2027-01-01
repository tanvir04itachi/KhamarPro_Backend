import { type SpeciesGroup } from '@prisma/client';

import {
  avgWeightFromSaleKg,
  batchStageAt,
  biomassKg,
  costPerKg,
  curveTargetAt,
  dailyGainG,
  epef,
  fcr,
  livabilityPct,
  liveWeightProducedKg,
  mortalityPct,
  pondFcr,
  population,
  sgrPctPerDay,
} from '../../../shared/calculations';
import { type LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { type BatchTotals } from './batch.rules';

export interface KpiInput {
  readonly group: SpeciesGroup;
  readonly startDate: LocalDate;
  /** The day the figures are for; the closing day once closed. */
  readonly asOf: LocalDate;
  readonly closed: boolean;
  readonly initialQty: number;
  readonly totals: BatchTotals;
  /** At placement; null when it was not weighed. */
  readonly initialAvgWeightKg: string | null;
  /** From the latest weight sample; null before the first. */
  readonly latestAvgWeightKg: string | null;
  readonly latestSampleDate: LocalDate | null;
  readonly placementCost: string;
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
  /** The day of that weight; it may be older than the feed the FCR counts. */
  readonly latestSampleDate: string | null;
  readonly targetAvgWeightKg: string | null;
  readonly fcr: string | null;
  readonly fcrTarget: string | null;
  readonly epef: string | null;
  /** Average gain since placement, up to the latest sample. */
  readonly dailyGainG: string | null;
  /** Fish: specific growth rate, % per day over the same time. */
  readonly sgr: string | null;
  readonly biomassKg: string | null;
  /** The last day blocked by approved withdrawal data; may be past (FR-HLT-07). */
  readonly withdrawalBlockedUntil: string | null;
  readonly feedCost: string;
  readonly healthCost: string;
  readonly expenseCost: string;
  readonly overheadCost: string;
  /** Of the sales, after deductions; and what the buyers still owe of it. */
  readonly revenue: string;
  readonly salesDue: string;
  /** Placement, feed, medicine, its own expenses and its share of the common ones. */
  readonly costToDate: string;
  /** Of the animals sold. */
  readonly soldWeightKg: string;
  /** Sold, and while the batch runs also what stands there now; null while that is not known. */
  readonly liveWeightKg: string | null;
  /** costToDate per kg of that weight (DomainModel §5.1); an estimate until the batch is closed. */
  readonly breakEvenPricePerKg: string | null;
}

/**
 * KPIs of one batch (DomainModel §5.1, §5.2). FCR needs a produced weight, so it is null before the first
 * weight sample or sale; EPEF is a closing figure for meat birds. The FCR of fish counts only the weight
 * they gained, so it also needs the weight at placement, as daily gain and SGR do.
 */
export function computeKpis(input: KpiInput): BatchKpis {
  const { totals, closed, initialQty } = input;
  const soldWeightKg = totals.sales?.weightKg ?? '0';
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
    soldSettlementWeightKg: soldWeightKg,
    isClosed: closed,
    population: left,
    ...(weight === null ? {} : { latestAvgWeightKg: weight }),
  });
  // Birds still standing without a known weight would make the FCR look too high.
  const hasWeight = weight !== null || (left === 0 && totals.sold > 0);
  const start = input.initialAvgWeightKg;
  const standing = closed || weight === null ? toDecimal(0) : biomassKg(left, weight);
  const fishRatio = (initial: string) =>
    pondFcr({
      totalFeedKg: totals.feedKg,
      harvestedKg: soldWeightKg,
      currentBiomassKg: standing,
      initialBiomassKg: biomassKg(initialQty, initial),
      restockedBiomassKg: 0,
    });
  const birdRatio = () => fcr(totals.feedKg, produced);
  const ratio = !hasWeight ? null : !isFish ? birdRatio() : start === null ? null : fishRatio(start);
  const grown = input.latestSampleDate ? input.startDate.daysUntil(input.latestSampleDate) : 0;
  const growing = start !== null && weight !== null && grown > 0 ? { start, weight } : null;
  const gain = growing && dailyGainG(growing.start, growing.weight, grown);
  const growthRate = growing && isFish ? sgrPctPerDay(growing.start, growing.weight, grown) : null;
  const livability = livabilityPct(initialQty, totals.mortality, totals.culls);
  const soldAverage = avgWeightFromSaleKg(soldWeightKg, totals.sold);
  const index =
    closed && !isFish && ratio && livability && soldAverage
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
  const costToDate = sum([
    input.placementCost,
    totals.feedCost,
    totals.healthCost,
    totals.expenseCost,
    totals.overheadCost,
  ]);
  const breakEven = hasWeight ? costPerKg(costToDate, produced) : null;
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
    latestSampleDate: input.latestSampleDate?.toString() ?? null,
    targetAvgWeightKg: targetG && toFixedString(targetG.dividedBy(1000), 3),
    fcr: ratio && toFixedString(ratio, 2),
    fcrTarget: targetFcr && toFixedString(targetFcr, 2),
    epef: index && toFixedString(index, 1),
    dailyGainG: gain && toFixedString(gain, 2),
    sgr: growthRate && toFixedString(growthRate, 2),
    biomassKg: weight === null ? null : toFixedString(biomassKg(left, toDecimal(weight)), 3),
    feedCost: toFixedString(totals.feedCost, 2),
    withdrawalBlockedUntil: totals.withdrawalBlockedUntil ?? null,
    healthCost: toFixedString(totals.healthCost, 2),
    expenseCost: toFixedString(totals.expenseCost, 2),
    overheadCost: toFixedString(totals.overheadCost, 2),
    revenue: totals.sales?.revenue ?? '0.00',
    salesDue: totals.sales?.due ?? '0.00',
    costToDate: toFixedString(costToDate, 2),
    soldWeightKg: toFixedString(soldWeightKg, 3),
    liveWeightKg: hasWeight ? toFixedString(produced, 3) : null,
    breakEvenPricePerKg: breakEven && toFixedString(breakEven, 2),
  };
}
