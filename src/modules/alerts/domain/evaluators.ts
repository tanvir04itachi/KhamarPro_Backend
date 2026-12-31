import { type AlertType } from '@prisma/client';

import { curveTargetAt, deviationPct, fcr, pondFcr } from '../../../shared/calculations';
import { type Decimal, type LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { countOf, spikeRuleOf, textOf, type Threshold } from '../../alert-thresholds';
import { populationOn, spikeOn } from '../../batches';
import { type BatchFacts, type TaskFact } from './batch-facts';

/** Something worth an alert. */
export interface Signal {
  /** What exactly: the same occasion is the same news. Parts are joined by a comma. */
  readonly occasion: string | null;
  /** The figures for the screen, never money. */
  readonly params: Readonly<Record<string, unknown>>;
}

/** `openOccasion`: what the unresolved alert of this type is about, if there is one. */
export type Evaluate = (
  facts: BatchFacts,
  threshold: Threshold,
  openOccasion: string | null,
) => Signal | null;

export interface Evaluator {
  /**
   * RECORD: a new record may raise it at any time. MORNING: a reminder; a record in between can only end
   * it, so that nobody is reminded at night.
   */
  readonly raisedBy: 'RECORD' | 'MORNING';
  readonly evaluate: Evaluate;
}

/** Entries reach the server days later; older days are history, not an alert. */
const WATCHED_DAYS = 3;
/** A disease that was reported longer ago needs no alert on its first check. */
const SUSPICION_DAYS = 14;

const removals = (f: BatchFacts) => [
  ...f.sold,
  ...f.days.map((d) => ({ date: d.date, count: d.mortality + d.culls })),
];

const targetAt = (
  f: BatchFacts,
  field: 'weightG' | 'feedGPerDay' | 'cumFcr',
  day: LocalDate,
): Decimal | null =>
  curveTargetAt(
    f.curves.map((c) => ({ day: c.day, value: c[field] })),
    f.startDate.daysUntil(day),
  );

/** The latest day with too many deaths. The day of an open alert stays in view until it is corrected. */
const mortalitySpike: Evaluate = (f, threshold, openOccasion) => {
  const rule = spikeRuleOf(threshold);
  const since = f.today.addDays(-WATCHED_DAYS);
  const watched = f.days.filter((d) => !d.date.isBefore(since) || d.date.toString() === openOccasion);
  for (const { date } of [...watched].reverse()) {
    const spike = spikeOn(f.initialQty, f.days, date, rule, f.sold);
    if (spike) return { occasion: spike.date, params: { ...spike } };
  }
  return null;
};

/**
 * The last day that is over against the target for its age. Today is not: more feed may follow. A day
 * without any feed tells nothing, because a record may hold deaths only.
 */
const feedDeviation: Evaluate = (f, threshold) => {
  const day = f.days.filter((d) => d.date.isBefore(f.today)).at(-1);
  if (!day || day.date.isBefore(f.today.addDays(-WATCHED_DAYS)) || toDecimal(day.feedKg).isZero())
    return null;
  const perAnimal = targetAt(f, 'feedGPerDay', day.date);
  const alive = populationOn(f.initialQty, removals(f), day.date.addDays(-1));
  if (!perAnimal || alive <= 0) return null;
  const target = perAnimal.times(alive).dividedBy(1000);
  const off = deviationPct(day.feedKg, target);
  if (!off || off.abs().lessThanOrEqualTo(toDecimal(textOf(threshold, 'deviationPctAbove')))) return null;
  const date = day.date.toString();
  return {
    occasion: date,
    params: {
      date,
      feedKg: day.feedKg,
      targetKg: toFixedString(target, 3),
      deviationPct: toFixedString(off, 1),
    },
  };
};

/**
 * Feed and weight as of the last weighing: feed eaten since then would make the FCR look worse. What was
 * sold until then counts as grown.
 */
const fcrDrift: Evaluate = (f, threshold) => {
  const { sample } = f;
  if (!sample) return null;
  const target = targetAt(f, 'cumFcr', sample.date);
  const feedKg = sum(f.days.filter((d) => !d.date.isAfter(sample.date)).map((d) => d.feedKg));
  const alive = populationOn(f.initialQty, removals(f), sample.date);
  if (!target || alive <= 0 || feedKg.isZero()) return null;
  const standing = toDecimal(sample.avgWeightKg).times(alive);
  const harvested = sum(f.sold.filter((s) => !s.date.isAfter(sample.date)).map((s) => s.weightKg));
  const start = f.initialAvgWeightKg;
  const ratio =
    f.group !== 'FISH'
      ? fcr(feedKg, standing.plus(harvested))
      : start === null
        ? null
        : pondFcr({
            totalFeedKg: feedKg,
            harvestedKg: harvested,
            currentBiomassKg: standing,
            initialBiomassKg: toDecimal(start).times(f.initialQty),
            restockedBiomassKg: 0,
          });
  if (!ratio?.minus(target).greaterThan(toDecimal(textOf(threshold, 'aboveTargetBy')))) return null;
  const date = sample.date.toString();
  return {
    occasion: date,
    params: { date, sampleId: sample.id, fcr: toFixedString(ratio, 2), targetFcr: toFixedString(target, 2) },
  };
};

const weightLag: Evaluate = (f, threshold) => {
  const { sample } = f;
  const target = sample && targetAt(f, 'weightG', sample.date);
  if (!sample || !target) return null;
  const off = deviationPct(toDecimal(sample.avgWeightKg).times(1000), target);
  if (!off?.negated().greaterThan(toDecimal(textOf(threshold, 'belowCurvePct')))) return null;
  const date = sample.date.toString();
  return {
    occasion: date,
    params: {
      date,
      sampleId: sample.id,
      avgWeightKg: toFixedString(sample.avgWeightKg, 3),
      targetKg: toFixedString(target.dividedBy(1000), 3),
      belowPct: toFixedString(off.negated(), 1),
    },
  };
};

const isGiven = (t: TaskFact): boolean => t.kind === 'VACCINATION' || t.kind === 'TREATMENT';

const taskParams = (tasks: readonly TaskFact[]): Signal['params'] => ({
  tasks: tasks.map((t) => ({
    taskId: t.id,
    kind: t.kind,
    nameBn: t.nameBn,
    nameEn: t.nameEn,
    dueDate: t.dueDate.toString(),
  })),
});

/** New when a task comes into view, again the day before it is due, and on the day (AC-07). */
const vaccinationDue: Evaluate = (f, threshold) => {
  const last = f.today.addDays(countOf(threshold, 'daysBefore'));
  const due = f.tasks.filter((t) => isGiven(t) && !t.dueDate.isBefore(f.today) && !t.dueDate.isAfter(last));
  if (due.length === 0) return null;
  const phase = (t: TaskFact): string => {
    const days = f.today.daysUntil(t.dueDate);
    return days === 0 ? 'TODAY' : days === 1 ? 'TOMORROW' : 'SOON';
  };
  return { occasion: due.map((t) => `${t.id}:${phase(t)}`).join(','), params: taskParams(due) };
};

const vaccinationOverdue: Evaluate = (f, threshold) => {
  const last = f.today.addDays(-countOf(threshold, 'daysAfter'));
  const late = f.tasks.filter((t) => isGiven(t) && !t.dueDate.isAfter(last));
  if (late.length === 0) return null;
  return { occasion: late.map((t) => `${t.id}:${t.dueDate.toString()}`).join(','), params: taskParams(late) };
};

/**
 * Only the newest of a weighing that repeats: nobody can make up for last week's. Weighing on the day or
 * later is enough, also when nobody ticked the task.
 */
const samplingDue: Evaluate = (f, threshold) => {
  const last = f.today.addDays(countOf(threshold, 'daysBefore'));
  const weighed = (t: TaskFact): boolean => f.sample !== null && !f.sample.date.isBefore(t.dueDate);
  const due = f.tasks.filter((t) => t.kind === 'SAMPLING' && !t.dueDate.isAfter(last) && !weighed(t));
  const newest = [...new Map(due.map((t) => [t.itemKey, t])).values()];
  if (newest.length === 0) return null;
  return { occasion: newest.map((t) => t.id).join(','), params: taskParams(newest) };
};

const notifiableDisease: Evaluate = ({ suspicion, today }, _threshold, openOccasion) => {
  if (!suspicion) return null;
  const old = suspicion.date.isBefore(today.addDays(-SUSPICION_DAYS));
  if (old && suspicion.eventId !== openOccasion) return null;
  return {
    occasion: suspicion.eventId,
    params: { date: suspicion.date.toString(), healthEventId: suspicion.eventId },
  };
};

/** The rules about a batch. A step that builds another one adds it here and to the thresholds. */
export const BATCH_EVALUATORS: ReadonlyMap<AlertType, Evaluator> = new Map<AlertType, Evaluator>([
  ['MORTALITY_SPIKE', { raisedBy: 'RECORD', evaluate: mortalitySpike }],
  ['FEED_DEVIATION', { raisedBy: 'RECORD', evaluate: feedDeviation }],
  ['FCR_DRIFT', { raisedBy: 'RECORD', evaluate: fcrDrift }],
  ['WEIGHT_LAG', { raisedBy: 'RECORD', evaluate: weightLag }],
  ['NOTIFIABLE_DISEASE', { raisedBy: 'RECORD', evaluate: notifiableDisease }],
  ['VACCINATION_DUE', { raisedBy: 'MORNING', evaluate: vaccinationDue }],
  ['VACCINATION_OVERDUE', { raisedBy: 'MORNING', evaluate: vaccinationOverdue }],
  ['SAMPLING_DUE', { raisedBy: 'MORNING', evaluate: samplingDue }],
]);
