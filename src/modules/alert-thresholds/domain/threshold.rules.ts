import { type AlertSeverity, type AlertType, type SpeciesGroup } from '@prisma/client';

import { toDecimal } from '../../../shared/money';
import { type SpikeParams } from '../../batches';
import { type AdviceItem, type AlertRule } from '../../catalog';

export type ParamValue = string | number;
export type Params = Readonly<Record<string, ParamValue>>;
export type ThresholdLevel = 'PLATFORM' | 'TEMPLATE' | 'TENANT' | 'FARM' | 'BATCH';

/** What one level says about a type. */
export interface ThresholdLayer {
  readonly level: ThresholdLevel;
  readonly params: Params;
}

/** The rule that applies to a farm or batch, with the thresholds of the most specific level (FR-ALT-13). */
export interface Threshold {
  readonly type: AlertType;
  readonly group: SpeciesGroup | null;
  readonly severity: AlertSeverity;
  readonly dedupeHours: number;
  readonly params: Params;
  /** The most specific level that says something. */
  readonly level: ThresholdLevel;
  /** Every level that says something, the most general first. */
  readonly layers: readonly ThresholdLayer[];
  readonly checklist: readonly AdviceItem[];
  readonly suggestions: readonly AdviceItem[];
}
export type Thresholds = ReadonlyMap<AlertType, Threshold>;

type Check = (value: unknown) => value is ParamValue;

/** A decimal in a string, above 0 and at most `max`. */
const decimal =
  (max: number): Check =>
  (v): v is string =>
    typeof v === 'string' &&
    /^\d{1,3}(\.\d{1,2})?$/.test(v) &&
    toDecimal(v).greaterThan(0) &&
    toDecimal(v).lessThanOrEqualTo(max);
const whole =
  (min: number, max: number): Check =>
  (v): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const time: Check = (v): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/**
 * The types the engine watches, with the parameters that can be set. The limits only keep out nonsense;
 * they are no advice. Types of later steps join here with their evaluator.
 */
const PARAMS: Readonly<Partial<Record<AlertType, Readonly<Record<string, Check>>>>> = {
  MORTALITY_SPIKE: {
    dailyPctAbove: decimal(100),
    averageMultiplier: decimal(100),
    averageDays: whole(1, 14),
  },
  FEED_DEVIATION: { deviationPctAbove: decimal(100) },
  FCR_DRIFT: { aboveTargetBy: decimal(10) },
  WEIGHT_LAG: { belowCurvePct: decimal(100) },
  MISSING_ENTRY: { cutoff: time },
  VACCINATION_DUE: { daysBefore: whole(1, 30) },
  VACCINATION_OVERDUE: { daysAfter: whole(1, 30) },
  SAMPLING_DUE: { daysBefore: whole(0, 14) },
  LOW_STOCK: { feedDaysBelow: decimal(60) },
  EXPIRY: { daysBefore: whole(1, 365) },
  NOTIFIABLE_DISEASE: {},
  WITHDRAWAL_CONFLICT: {},
};

export const isWatched = (type: AlertType): boolean => PARAMS[type] !== undefined;
/** The store is shared by all batches of a farm. */
export const isOfFarm = (type: AlertType): boolean => type === 'LOW_STOCK' || type === 'EXPIRY';
/** Types with something to set. */
export const SETTABLE_TYPES = (Object.keys(PARAMS) as AlertType[]).filter(
  (t) => Object.keys(PARAMS[t] ?? {}).length > 0,
);

/** Why a parameter cannot be saved; null when it can. */
export function paramIssue(type: AlertType, name: string, value: unknown): 'notSupported' | 'invalid' | null {
  const check = Object.hasOwn(PARAMS[type] ?? {}, name) ? PARAMS[type]?.[name] : undefined;
  if (!check) return 'notSupported';
  return check(value) ? null : 'invalid';
}

/** The usable parameters of a stored value; anything else in it is left out. */
export function usableParams(type: AlertType, value: unknown): Params {
  if (value === null || typeof value !== 'object') return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, ParamValue] => paramIssue(type, entry[0], entry[1]) === null,
    ),
  );
}

/**
 * Batch before farm before tenant before template before platform (SRS §8.7), each parameter by itself. A
 * level counts only for parameters the rule of this species has: fish have no average of the days before.
 */
export function resolve(rule: AlertRule, layers: readonly ThresholdLayer[]): Threshold {
  const base = usableParams(rule.type, rule.params);
  const known = layers
    .map(({ level, params }) => ({
      level,
      params: Object.fromEntries(Object.entries(params).filter(([name]) => Object.hasOwn(base, name))),
    }))
    .filter(({ params }) => Object.keys(params).length > 0);
  const { type, group, severity, dedupeHours, checklist, suggestions } = rule;
  return {
    type,
    group,
    severity,
    dedupeHours,
    checklist,
    suggestions,
    params: Object.assign({}, base, ...known.map((l) => l.params)) as Params,
    level: known.at(-1)?.level ?? 'PLATFORM',
    layers: [{ level: 'PLATFORM', params: base }, ...known],
  };
}

/** The rules for a species group: its own before the one for all. Without a group, all of them. */
export function rulesFor(rules: readonly AlertRule[], group: SpeciesGroup | null): AlertRule[] {
  const watched = rules.filter((r) => isWatched(r.type));
  if (group === null) return watched;
  return watched.filter(
    (r) =>
      r.group === group ||
      (r.group === null && !watched.some((own) => own.type === r.type && own.group === group)),
  );
}

export function textOf(threshold: Threshold, name: string): string {
  const value = threshold.params[name];
  if (typeof value !== 'string') throw new Error(`The rule ${threshold.type} has no ${name}`);
  return value;
}

export function countOf(threshold: Threshold, name: string): number {
  const value = threshold.params[name];
  if (typeof value !== 'number') throw new Error(`The rule ${threshold.type} has no ${name}`);
  return value;
}

/** MORTALITY_SPIKE; the rule for fish has no average. */
export function spikeRuleOf(threshold: Threshold): SpikeParams {
  const has = (name: string): boolean => threshold.params[name] !== undefined;
  return {
    dailyPctAbove: textOf(threshold, 'dailyPctAbove'),
    ...(has('averageMultiplier') ? { averageMultiplier: textOf(threshold, 'averageMultiplier') } : {}),
    ...(has('averageDays') ? { averageDays: countOf(threshold, 'averageDays') } : {}),
  };
}
