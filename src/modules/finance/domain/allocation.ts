import { allocateProportional, popDays, type SharedRule } from '../../../shared/calculations';
import { type Decimal, type LocalDate, toDecimal, toFixedString } from '../../../shared/money';
import { type BatchPresence, dailyPopulations } from '../../batches';

/** A cost of a farm, or of one of its units, for the days `from` to `to`. */
export interface SharedCost {
  readonly amount: string;
  readonly rule: SharedRule;
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** What a batch carries of a cost; the weight is in days, population-days, or m² times days. */
export interface Share {
  readonly batchId: string;
  readonly amount: string;
  readonly weight: string;
}

const IDLE = 'idle';
const ZERO = toDecimal(0);

/**
 * Shares a cost between the batches that stand on the farm or unit (FR-FIN-02, DomainModel §5.9). It is
 * carried day by day: until the period is over, only the part of the days so far is shared, so a rent paid
 * for a year does not fall on the batch of the first month.
 *
 * DAYS: every day costs the same and is shared equally by the batches of that day; a day without a batch is
 * idle and nobody carries it. AREA and POP_DAYS: the days so far together, by the area of the unit times
 * the days, or by the animals times the days; here an empty day falls on the batches of the other days.
 */
export function sharesOf(
  cost: SharedCost,
  batches: readonly BatchPresence[],
  areaSqmOf: ReadonlyMap<string, string>,
  today: LocalDate,
): Share[] {
  const until = cost.to.isAfter(today) ? today : cost.to;
  if (until.isBefore(cost.from)) return [];
  const length = cost.from.daysUntil(cost.to) + 1;
  const passed = cost.from.daysUntil(until) + 1;
  const present = batches
    .map((batch) => ({ batch, populations: dailyPopulations(batch, cost.from, until) }))
    .filter((p) => p.populations.length > 0);
  if (cost.rule === 'DAYS') {
    const days = dayShares(cost.from, present);
    const used = [...days.values()].reduce((all, d) => all.plus(d), ZERO);
    const idle = toDecimal(length).minus(used);
    return inProportion(cost.amount, new Map([...days, [IDLE, idle.isNegative() ? ZERO : idle]]));
  }
  const weights = present.map(({ batch, populations }): [string, Decimal] => [
    batch.id,
    cost.rule === 'AREA'
      ? toDecimal(areaSqmOf.get(batch.unitId) ?? 0).times(populations.length)
      : toDecimal(popDays(populations)),
  ]);
  const soFar = toDecimal(cost.amount).times(passed).dividedBy(length);
  return inProportion(toFixedString(soFar, 2), new Map(weights));
}

/** The days of each batch; a day with two batches counts half for each. */
function dayShares(
  from: LocalDate,
  present: readonly { readonly batch: BatchPresence; readonly populations: readonly number[] }[],
): Map<string, Decimal> {
  const ranges = present.map(({ batch, populations }) => {
    const first = Math.max(0, from.daysUntil(batch.startDate));
    return { id: batch.id, first, last: first + populations.length - 1 };
  });
  const together = new Map<number, number>();
  for (const r of ranges) {
    for (let day = r.first; day <= r.last; day++) together.set(day, (together.get(day) ?? 0) + 1);
  }
  return new Map(
    ranges.map((r) => {
      let days = ZERO;
      for (let day = r.first; day <= r.last; day++) {
        days = days.plus(toDecimal(1).dividedBy(together.get(day) ?? 1));
      }
      return [r.id, days];
    }),
  );
}

/** The parts add up to the amount; who gets nothing is left out. */
function inProportion(amount: string, weights: ReadonlyMap<string, Decimal>): Share[] {
  const shares = [...weights].map(([key, weight]) => ({ key, weight }));
  return allocateProportional(amount, shares).flatMap(({ key, amount: part }) =>
    key === IDLE || part.isZero()
      ? []
      : [{ batchId: key, amount: toFixedString(part, 2), weight: weightText(weights.get(key) ?? ZERO) }],
  );
}

/** Kept with 3 decimals, for people to check; the amounts come from the exact weight. */
const weightText = (weight: Decimal): string =>
  toFixedString(weight.lessThan('0.001') ? toDecimal('0.001') : weight, 3);
