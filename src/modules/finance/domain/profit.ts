import { type ExpenseCategory, type ItemCategory, type SpeciesGroup } from '@prisma/client';

import { batchProfit, creditMarkup, creditMarkupPct, projectedProfit } from '../../../shared/calculations';
import { sum, toDecimal, toFixedString } from '../../../shared/money';
import { type BatchKpis, type ClosingCost } from '../../batches';

export const PROFIT_MODES = ['FULL', 'DIRECT'] as const;
export type Mode = (typeof PROFIT_MODES)[number];

export interface CostOf<Category extends string = ExpenseCategory> {
  readonly category: Category;
  readonly amount: string;
}

/** Where the costs of a batch come from. Together they are its `costToDate`. */
export interface BatchCosts {
  /** Of the animals, with the category they are bought under. */
  readonly animals: string;
  readonly speciesGroup: SpeciesGroup;
  readonly extra: readonly CostOf[];
  /** Out of the stock. */
  readonly goods: readonly CostOf<ItemCategory>[];
  readonly expenses: readonly CostOf[];
  /** Its shares of common costs; the fuel of power cuts is FUEL. */
  readonly shares: readonly CostOf[];
}

/** Goods bought on credit that this batch used, with what they cost in cash (FR-DLR-09). */
export interface CreditGoods {
  /** In the unit of the item, as the prices. */
  readonly qty: string;
  readonly creditPrice: string;
  readonly cashPrice: string;
}

export const ALLOCATED_OVERHEAD = 'ALLOCATED_OVERHEAD';

/** What goods count as in the profit: everything for the health of the animals is MEDICINE. */
const GOODS: Readonly<Record<ItemCategory, ExpenseCategory>> = {
  FEED: 'FEED',
  MEDICINE: 'MEDICINE',
  VACCINE: 'VACCINE',
  DISINFECTANT: 'MEDICINE',
  PROBIOTIC: 'MEDICINE',
  MINERAL: 'MEDICINE',
  LIME: 'LIME_FERTILIZER',
  FERTILIZER: 'LIME_FERTILIZER',
  LITTER: 'LITTER',
  FUEL: 'FUEL',
  OTHER: 'OTHER',
};

/** Adds up per category, without those that are zero. */
function byCategory(costs: readonly CostOf[]): Record<string, string> {
  const categories = [...new Set(costs.map((c) => c.category))].sort();
  return Object.fromEntries(
    categories.flatMap((category) => {
      const total = sum(costs.filter((c) => c.category === category).map((c) => c.amount));
      return total.isZero() ? [] : [[category, toFixedString(total, 2)]];
    }),
  );
}

/** Amounts as fixed-scale strings; null is not known yet. */
export interface ProfitFigures {
  readonly revenue: string;
  readonly costs: Readonly<Record<string, string>>;
  readonly allocatedOverhead: Readonly<Record<string, string>>;
  readonly totalCost: string;
  readonly profit: string;
  readonly costPerKg: string | null;
  readonly costPerBird: string | null;
  readonly breakEvenPricePerKg: string | null;
  readonly projection: {
    readonly pricePerKg: string;
    readonly biomassKg: string;
    readonly revenue: string;
    readonly profit: string;
  } | null;
}

/** Signed changes since the closing; the four parts add up to `change`. */
export interface CostChange {
  readonly closedAt: string;
  readonly costAtClosing: string;
  readonly change: string;
  readonly feed: string;
  readonly health: string;
  readonly expenses: string;
  readonly overhead: string;
}

type Figures = Pick<
  BatchKpis,
  'revenue' | 'population' | 'soldUnits' | 'soldWeightKg' | 'liveWeightKg' | 'biomassKg'
>;

/**
 * Profit of a batch (FR-FIN-03, AC-02; DomainModel §5.1, §5.9). DIRECT leaves out the common costs. Until
 * it is closed the cost per kg and per animal also count what stands there now, so they are estimates.
 */
export function profitOf(
  mode: Mode,
  costs: BatchCosts,
  figures: Figures,
  running: boolean,
  pricePerKg: string | null,
): ProfitFigures {
  const direct: CostOf[] = [
    { category: costs.speciesGroup === 'FISH' ? 'FINGERLING' : 'DOC', amount: costs.animals },
    ...costs.extra,
    ...costs.goods.map(({ category, amount }) => ({ category: GOODS[category], amount })),
    ...costs.expenses,
  ];
  const shares = mode === 'FULL' ? costs.shares : [];
  const result = batchProfit({
    revenue: figures.revenue,
    mode,
    costs: [
      ...direct.map(({ amount }) => ({ amount, kind: 'DIRECT' as const })),
      ...costs.shares.map(({ amount }) => ({ amount, kind: 'ALLOCATED' as const })),
    ],
    liveWeightSoldKg: figures.liveWeightKg ?? 0,
    units: figures.soldUnits + (running ? figures.population : 0),
  });
  const { totalCost, costPerKg, costPerUnit } = result;
  const { revenue, biomassKg } = figures;
  const atPrice =
    running && pricePerKg !== null && biomassKg !== null
      ? { pricePerKg, biomassKg, ...projectedProfit({ revenue, totalCost, biomassKg, pricePerKg }) }
      : null;
  return {
    revenue,
    costs: {
      ...byCategory(direct),
      [ALLOCATED_OVERHEAD]: toFixedString(sum(shares.map((s) => s.amount)), 2),
    },
    allocatedOverhead: byCategory(shares),
    totalCost: toFixedString(totalCost, 2),
    profit: toFixedString(result.profit, 2),
    costPerKg: costPerKg && toFixedString(costPerKg, 2),
    costPerBird: costPerUnit && toFixedString(costPerUnit, 2),
    breakEvenPricePerKg: result.breakEvenPricePerKg && toFixedString(result.breakEvenPricePerKg, 2),
    projection: atPrice && {
      pricePerKg: toFixedString(atPrice.pricePerKg, 2),
      biomassKg: atPrice.biomassKg,
      revenue: toFixedString(atPrice.revenue, 2),
      profit: toFixedString(atPrice.profit, 2),
    },
  };
}

/** What was paid more because of credit; null when no cash price is known. */
export function markupOf(goods: readonly CreditGoods[]): { amount: string; pct: string } | null {
  const pct = creditMarkupPct(goods);
  return pct && { amount: toFixedString(creditMarkup(goods), 2), pct: toFixedString(pct, 2) };
}

type Parts = Pick<BatchKpis, 'feedCost' | 'healthCost' | 'expenseCost' | 'overheadCost' | 'costToDate'>;

/**
 * What changed in the costs since the batch was closed: a bill entered later, a cancelled one, an expense,
 * or other shares of common costs (owner's decision of 30 Dec 2026).
 */
export function sinceClosing(closing: ClosingCost, now: Parts): CostChange {
  const change = (to: string, from: string | null) => toDecimal(to).minus(from ?? to);
  const [feed, health, expenses, overhead] = [
    change(now.feedCost, closing.feedCost),
    change(now.healthCost, closing.healthCost),
    change(now.expenseCost, closing.expenseCost),
    change(now.overheadCost, closing.overheadCost),
  ];
  const total = sum([feed, health, expenses, overhead]);
  return {
    closedAt: closing.closedAt.toISOString(),
    costAtClosing: toFixedString(toDecimal(now.costToDate).minus(total), 2),
    change: toFixedString(total, 2),
    feed: toFixedString(feed, 2),
    health: toFixedString(health, 2),
    expenses: toFixedString(expenses, 2),
    overhead: toFixedString(overhead, 2),
  };
}
