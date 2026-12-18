/**
 * Runs every calculation vector TV-01…TV-08 (DomainModelAndBusinessRules §7). The JSON files in
 * test/fixtures/calculations are THE copy used by backend, web and Android (TestingStrategy §4).
 */
import { describe, expect, it } from 'vitest';

import tv01 from './fixtures/calculations/tv-01-broiler-batch.json';
import tv02 from './fixtures/calculations/tv-02-tilapia-pond.json';
import tv03 from './fixtures/calculations/tv-03-dealer-credit.json';
import tv04 from './fixtures/calculations/tv-04-feed-days.json';
import tv05 from './fixtures/calculations/tv-05-withdrawal.json';
import tv06 from './fixtures/calculations/tv-06-sync-merge.json';
import tv07 from './fixtures/calculations/tv-07-thi.json';
import tv08 from './fixtures/calculations/tv-08-hdp.json';
import { expectRounded } from './helpers';
import {
  avgWeightFromSaleKg,
  batchProfit,
  biomassKg,
  costPerKg,
  creditMarkup,
  creditMarkupPct,
  dealerNetBalance,
  epef,
  fcr,
  feedDaysRemaining,
  fishFcr,
  hdpPct,
  isLowStock,
  livabilityPct,
  LocalDate,
  mergeDailyMortality,
  mortalityPct,
  owedBy,
  population,
  saleRevenue,
  stockingDensity,
  survivalPct,
  thi,
  toDecimal,
  withdrawalStatus,
  withdrawalUntil,
  type DealerLedgerType,
} from '../src';

describe('TV-01 broiler batch (AC-01, AC-02)', () => {
  const i = tv01.input;
  const e = tv01.expected;

  it('derives population, mortality and livability', () => {
    expect(population(i)).toBe(e.population);
    expectRounded(mortalityPct(i.initialQty, i.cumMortality, i.cumCulls), e.mortalityPct);
    expectRounded(livabilityPct(i.initialQty, i.cumMortality, i.cumCulls), e.livabilityPct);
  });

  it('computes FCR, average weight and EPEF (closed batch)', () => {
    const f = fcr(i.cumFeedKg, i.liveWeightSoldKg);
    const avg = avgWeightFromSaleKg(i.liveWeightSoldKg, i.unitsSold);
    const liv = livabilityPct(i.initialQty, i.cumMortality, i.cumCulls);
    expectRounded(f, e.fcr);
    expectRounded(avg, e.avgWeightKg);
    expectRounded(epef({ livabilityPct: liv!, avgWeightKg: avg!, ageDays: i.ageDays, fcr: f! }), e.epef);
  });

  it('computes revenue, total cost, profit, cost per kg and break-even (FULL mode)', () => {
    const revenue = saleRevenue(i.liveWeightSoldKg, i.salePricePerKg);
    const docCost = toDecimal(i.docUnitCost).times(i.initialQty);
    const result = batchProfit({
      revenue,
      mode: 'FULL',
      liveWeightSoldKg: i.liveWeightSoldKg,
      costs: [
        { amount: docCost, kind: 'DIRECT' },
        { amount: i.feedCost, kind: 'DIRECT' },
        { amount: i.medicineCost, kind: 'DIRECT' },
        { amount: i.labourCost, kind: 'ALLOCATED' },
        { amount: i.otherCost, kind: 'ALLOCATED' },
      ],
    });
    expectRounded(revenue, e.revenue);
    expectRounded(result.totalCost, e.totalCost);
    expectRounded(result.profit, e.profit);
    expectRounded(result.costPerKg, e.costPerKg);
    expectRounded(result.breakEvenPricePerKg, e.breakEvenPricePerKg);
    expectRounded(costPerKg(result.totalCost, i.liveWeightSoldKg), e.costPerKg);
  });
});

describe('TV-02 tilapia pond (SRS §8.4)', () => {
  const i = tv02.input;
  const e = tv02.expected;

  it('computes biomass, survival, FCR and density', () => {
    const initial = biomassKg(i.stocked, i.initialAvgWeightKg);
    const harvest = biomassKg(i.finalCount, i.finalAvgWeightKg);
    expectRounded(initial, e.initialBiomassKg);
    expectRounded(harvest, e.harvestKg);
    expectRounded(survivalPct(i.finalCount, i.stocked), e.survivalPct);
    expectRounded(fishFcr(i.feedKg, harvest, initial), e.fcr);
    expectRounded(stockingDensity(i.stocked, i.areaDecimals), e.stockingDensity);
  });

  it('computes revenue, profit and cost per kg', () => {
    const harvest = biomassKg(i.finalCount, i.finalAvgWeightKg);
    const revenue = saleRevenue(harvest, i.pricePerKg);
    const result = batchProfit({
      revenue,
      mode: 'FULL',
      liveWeightSoldKg: harvest,
      costs: [{ amount: i.totalCost, kind: 'DIRECT' }],
    });
    expectRounded(revenue, e.revenue);
    expectRounded(result.profit, e.profit);
    expectRounded(result.costPerKg, e.costPerKg);
  });
});

describe('TV-03 dealer credit (AC-16)', () => {
  const entries = tv03.input.entries;
  const e = tv03.expected;

  it('computes credit markup, markup % and net balance owed by the farmer', () => {
    const lines = entries
      .filter((x) => x.type === 'CREDIT_SUPPLY')
      .map((x) => ({ qty: x.qty!, creditPrice: x.creditPrice!, cashPrice: x.cashPrice ?? null }));
    const balance = dealerNetBalance(
      entries.map((x) => ({ type: x.type as DealerLedgerType, amount: x.amount })),
    );
    expectRounded(creditMarkup(lines), e.creditMarkup);
    expectRounded(creditMarkupPct(lines), e.creditMarkupPct);
    expectRounded(balance, e.netBalance);
    expect(owedBy(balance)).toBe(e.owedBy);
  });
});

describe('TV-04 feed days remaining (AC-10)', () => {
  it('computes 2.8 days and raises LOW_STOCK at the 3-day platform default (DomainModel §6)', () => {
    const days = feedDaysRemaining(tv04.input.qtyOnHandKg, tv04.input.last3DaysFeedKg);
    expectRounded(days, tv04.expected.feedDaysRemaining);
    expect(isLowStock(days, 3)).toBe(tv04.expected.lowStockAlert);
  });
});

describe('TV-05 withdrawal (AC-06)', () => {
  it('computes withdrawalUntil and blocks a sale inside a verified period', () => {
    const i = tv05.input;
    const until = withdrawalUntil(LocalDate.parse(i.treatmentDate), i.durationDays, i.withdrawalDays);
    expect(until.toString()).toBe(tv05.expected.withdrawalUntil);
    const status = withdrawalStatus({
      withdrawalUntil: until,
      verified: i.verified,
      saleDate: LocalDate.parse(i.saleDate),
    });
    expect(status.blocked).toBe(tv05.expected.blocked);
  });
});

describe('TV-06 sync merge (AC-04)', () => {
  it('adds mortality from two devices and flags the day', () => {
    const r = mergeDailyMortality(tv06.input.entries);
    expect(r.dailyMortality).toBe(tv06.expected.dailyMortality);
    expect(r.conflictFlag).toBe(tv06.expected.conflictFlag);
  });
});

describe('TV-07 THI (illustrative)', () => {
  it('computes 88.30 at 34 °C and 75 % RH', () => {
    expectRounded(thi(tv07.input.tempC, tv07.input.rhPct), tv07.expected.thi);
  });
});

describe('TV-08 hen-day production', () => {
  it('computes 92.00 %', () => {
    expectRounded(hdpPct(tv08.input.eggs, tv08.input.hensAliveStartOfDay), tv08.expected.hdpPct);
  });
});
