import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  avgWeightFromSaleKg,
  batchProfit,
  Decimal,
  type DecimalInput,
  epef,
  fcr,
  livabilityPct,
  mortalityPct,
  population,
  saleRevenue,
  toDecimal,
} from './index';

/**
 * B07 smoke test: TV-01 values come back unchanged through the src/shared re-export. The vector file is
 * read from packages/shared (the only copy, TestingStrategy §4); the full suite runs there with Vitest.
 */
interface Tv01 {
  input: {
    initialQty: number;
    docUnitCost: string;
    cumMortality: number;
    cumCulls: number;
    unitsSold: number;
    liveWeightSoldKg: string;
    ageDays: number;
    cumFeedKg: string;
    feedCost: string;
    medicineCost: string;
    labourCost: string;
    otherCost: string;
    salePricePerKg: string;
  };
  expected: Record<string, string | number>;
}

const tv01 = JSON.parse(
  readFileSync(
    join(__dirname, '../../packages/shared/test/fixtures/calculations/tv-01-broiler-batch.json'),
    'utf8',
  ),
) as Tv01;

function rounded(value: DecimalInput | null, expected: string | number | undefined): string {
  if (value === null) return 'null';
  const text = String(expected);
  const dp = text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
  return toDecimal(value).toFixed(dp, Decimal.ROUND_HALF_UP);
}

describe('B07: calculations through src/shared (TV-01)', () => {
  const i = tv01.input;
  const e = tv01.expected;

  it('population, mortality and livability', () => {
    expect(population(i)).toBe(e['population']);
    expect(rounded(mortalityPct(i.initialQty, i.cumMortality, i.cumCulls), e['mortalityPct'])).toBe(
      e['mortalityPct'],
    );
    expect(rounded(livabilityPct(i.initialQty, i.cumMortality, i.cumCulls), e['livabilityPct'])).toBe(
      e['livabilityPct'],
    );
  });

  it('FCR, average weight and EPEF', () => {
    const f = fcr(i.cumFeedKg, i.liveWeightSoldKg);
    const avg = avgWeightFromSaleKg(i.liveWeightSoldKg, i.unitsSold);
    const liv = livabilityPct(i.initialQty, i.cumMortality, i.cumCulls);
    expect(rounded(f, e['fcr'])).toBe(e['fcr']);
    expect(rounded(avg, e['avgWeightKg'])).toBe(e['avgWeightKg']);
    if (f === null || avg === null || liv === null) throw new Error('unexpected null');
    expect(
      rounded(epef({ livabilityPct: liv, avgWeightKg: avg, ageDays: i.ageDays, fcr: f }), e['epef']),
    ).toBe(e['epef']);
  });

  it('revenue, total cost and profit (FULL mode)', () => {
    const revenue = saleRevenue(i.liveWeightSoldKg, i.salePricePerKg);
    const result = batchProfit({
      revenue,
      mode: 'FULL',
      liveWeightSoldKg: i.liveWeightSoldKg,
      costs: [
        { amount: toDecimal(i.docUnitCost).times(i.initialQty), kind: 'DIRECT' },
        { amount: i.feedCost, kind: 'DIRECT' },
        { amount: i.medicineCost, kind: 'DIRECT' },
        { amount: i.labourCost, kind: 'ALLOCATED' },
        { amount: i.otherCost, kind: 'ALLOCATED' },
      ],
    });
    expect(rounded(revenue, e['revenue'])).toBe(e['revenue']);
    expect(rounded(result.totalCost, e['totalCost'])).toBe(e['totalCost']);
    expect(rounded(result.profit, e['profit'])).toBe(e['profit']);
    expect(rounded(result.costPerKg, e['costPerKg'])).toBe(e['costPerKg']);
  });
});
