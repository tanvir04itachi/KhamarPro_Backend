import { feedLineKg, type FeedUnit, mergeDailyMortality } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { sum, toFixedString } from '../../../shared/money';

export interface FeedLine {
  /** The feed in stock it was taken from; null: only written down. */
  readonly itemId: string | null;
  readonly feedName: string | null;
  readonly qty: string;
  readonly qtyUnit: FeedUnit;
  /** Weight of one bag or scoop; null for kg and g. */
  readonly kgPerUnit: string | null;
  readonly kg: string;
}

export interface CauseCount {
  readonly causeId: string;
  readonly count: number;
}

/** What a person enters for a day, decimals as fixed-scale strings. */
export interface EntryData {
  readonly mortality: number;
  readonly culls: number;
  readonly feed: readonly FeedLine[];
  readonly waterL: string | null;
  readonly tempC: string | null;
  readonly humidityPct: string | null;
  readonly tasksDone: readonly string[];
  readonly notes: string | null;
}

export const feedTotalKg = (feed: readonly FeedLine[]): string =>
  toFixedString(sum(feed.map((f) => f.kg)), 3);

export interface FeedLineInput {
  readonly itemId?: string | null;
  readonly feedName?: string | null;
  readonly qty: string;
  readonly qtyUnit: FeedUnit;
  readonly kgPerUnit?: string | null;
}

/** Name and bag weight that a line may leave out. */
export interface FeedDefaults {
  readonly feedName: string | null;
  readonly kgPerUnit: string | null;
}

/** Kilograms per item in stock, zeros left out. */
export function feedByItem(feed: readonly FeedLine[]): Map<string, string> {
  const ids = [...new Set(feed.flatMap((f) => (f.itemId ? [f.itemId] : [])))];
  return new Map(
    ids
      .map((id) => [id, feedTotalKg(feed.filter((f) => f.itemId === id))] as const)
      .filter(([, kg]) => kg !== '0.000'),
  );
}

export function toFeedLine(line: FeedLineInput, defaults?: FeedDefaults): FeedLine {
  const fixedWeight = line.qtyUnit === 'KG' || line.qtyUnit === 'G';
  const given = line.kgPerUnit ?? (line.qtyUnit === 'BAG' ? defaults?.kgPerUnit : null) ?? null;
  if (fixedWeight === (given !== null)) {
    throw new DomainError('VALIDATION_FAILED', [
      { field: 'feed.kgPerUnit', issue: fixedWeight ? 'onlyForBagOrScoop' : 'required' },
    ]);
  }
  return {
    itemId: line.itemId?.toLowerCase() ?? null,
    feedName: line.feedName ?? defaults?.feedName ?? null,
    qty: toFixedString(line.qty, 3),
    qtyUnit: line.qtyUnit,
    kgPerUnit: given === null ? null : toFixedString(given, 3),
    kg: toFixedString(feedLineKg({ qty: line.qty, qtyUnit: line.qtyUnit, kgPerUnit: given }), 3),
  };
}

/** Causes explain deaths of the same entry, so they never add up to more. */
export function assertExplained(details: readonly CauseCount[], mortality: number): void {
  const explained = details.reduce((n, d) => n + d.count, 0);
  if (explained > mortality) {
    throw new DomainError('VALIDATION_FAILED', [
      { field: 'mortalityDetails', issue: 'moreThanMortality', explained, mortality },
    ]);
  }
}

/** One count per cause, zeros left out, in a stable order. */
export function sumByCause(details: readonly CauseCount[]): CauseCount[] {
  const counts = new Map<string, number>();
  for (const d of details) counts.set(d.causeId, (counts.get(d.causeId) ?? 0) + d.count);
  return [...counts]
    .filter(([, count]) => count !== 0)
    .map(([causeId, count]) => ({ causeId, count }))
    .sort((a, b) => (a.causeId < b.causeId ? -1 : 1));
}

/** The photos taken for one cause. */
export interface CausePhotos {
  readonly causeId: string;
  readonly mediaIds: readonly string[];
}

/** One list per cause, each photo once, causes without photos left out, in a stable order. */
export function photosByCause(details: readonly CausePhotos[]): CausePhotos[] {
  const photos = new Map<string, Set<string>>();
  for (const d of details) {
    if (d.mediaIds.length === 0) continue;
    photos.set(d.causeId, new Set([...(photos.get(d.causeId) ?? []), ...d.mediaIds]));
  }
  return [...photos]
    .map(([causeId, ids]) => ({ causeId, mediaIds: [...ids].sort() }))
    .sort((a, b) => (a.causeId < b.causeId ? -1 : 1));
}

/** The signed rows that turn `from` into `to`; details are append-only. */
export function causeCorrections(from: readonly CauseCount[], to: readonly CauseCount[]): CauseCount[] {
  return sumByCause([...to, ...from.map((d) => ({ causeId: d.causeId, count: -d.count }))]);
}

export interface CountedEntry {
  readonly deviceId: string;
  readonly authorName: string | null;
  readonly mortality: number;
  readonly culls: number;
  readonly feedKg: string;
  readonly waterL: string | null;
  readonly tempC: string | null;
  readonly humidityPct: string | null;
  readonly tasksDone: readonly string[];
  readonly notes: string | null;
}

export interface Day {
  readonly mortality: number;
  readonly culls: number;
  readonly feedKg: string;
  readonly waterL: string | null;
  readonly tempC: string | null;
  readonly humidityPct: string | null;
  readonly tasksDone: string[];
  readonly notes: string | null;
  readonly entryCount: number;
  readonly conflictFlag: boolean;
}

/**
 * Merges the counted entries of one day, given in the order they were last written (SyncProtocol §6.2):
 * deaths, culls and feed add up, the last reading of water and climate wins, tasks are united, and notes
 * are joined under their author when there are several. Two devices flag the day for review.
 */
export function mergeDay(entries: readonly CountedEntry[]): Day {
  const merged = mergeDailyMortality(entries.map((e) => ({ device: e.deviceId, mortality: e.mortality })));
  const last = (field: 'waterL' | 'tempC' | 'humidityPct'): string | null =>
    entries.reduce<string | null>((value, e) => e[field] ?? value, null);
  const noted = entries.filter((e) => e.notes !== null);
  return {
    mortality: merged.dailyMortality,
    culls: entries.reduce((n, e) => n + e.culls, 0),
    feedKg: toFixedString(sum(entries.map((e) => e.feedKg)), 3),
    waterL: last('waterL'),
    tempC: last('tempC'),
    humidityPct: last('humidityPct'),
    tasksDone: [...new Set(entries.flatMap((e) => e.tasksDone))].sort(),
    notes:
      noted.length === 0
        ? null
        : entries.length === 1
          ? (noted[0]?.notes ?? null)
          : noted.map((e) => (e.authorName ? `${e.authorName}: ${e.notes}` : e.notes)).join('\n'),
    entryCount: entries.length,
    conflictFlag: merged.conflictFlag,
  };
}
