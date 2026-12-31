import { mortalitySpike } from '../../../shared/calculations';
import { type LocalDate, toFixedString } from '../../../shared/money';
import { populationOn, type Removal } from './batch-presence';

/** What died and was culled on a recorded day; days without a record are missing. */
export interface DayDeaths {
  readonly date: LocalDate;
  readonly mortality: number;
  readonly culls: number;
}

/** The threshold of MORTALITY_SPIKE; fish have no average. */
export interface SpikeParams {
  readonly dailyPctAbove: string;
  readonly averageMultiplier?: string;
  readonly averageDays?: number;
}

export interface Spike {
  readonly date: string;
  readonly mortality: number;
  readonly alive: number;
  /** % of the animals alive that morning. */
  readonly pct: string;
  readonly average: string | null;
  readonly above: readonly ('PCT' | 'AVERAGE')[];
}

/** Whether too many animals died on a day. Culled ones do not count: that was a decision. */
export function spikeOn(
  initialQty: number,
  days: readonly DayDeaths[],
  day: LocalDate,
  rule: SpikeParams,
  sold: readonly Removal[] = [],
): Spike | null {
  const deathsOn = new Map(days.map((d) => [d.date.toString(), d.mortality]));
  const removals = [...sold, ...days.map((d) => ({ date: d.date, count: d.mortality + d.culls }))];
  const alive = populationOn(initialQty, removals, day.addDays(-1));
  const mortality = deathsOn.get(day.toString()) ?? 0;
  const before = Array.from({ length: rule.averageDays ?? 0 }, (_, i) =>
    deathsOn.get(day.addDays(-1 - i).toString()),
  ).filter((n) => n !== undefined);
  const complete = before.length > 0 && before.length === rule.averageDays;
  const spike = mortalitySpike(
    { deaths: mortality, aliveAtStart: alive, daysBefore: complete ? before : null },
    {
      dailyPctAbove: rule.dailyPctAbove,
      ...(rule.averageMultiplier === undefined ? {} : { averageMultiplier: rule.averageMultiplier }),
    },
  );
  return (
    spike && {
      date: day.toString(),
      mortality,
      alive,
      pct: toFixedString(spike.pct, 2),
      average: spike.average && toFixedString(spike.average, 1),
      above: spike.above,
    }
  );
}
