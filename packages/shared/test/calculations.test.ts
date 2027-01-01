import { describe, expect, it } from 'vitest';

import { expectRounded } from './helpers';
import {
  ageDays,
  allocateByDays,
  allocateProportional,
  defaultAllocationRule,
  batchProfit,
  projectedProfit,
  consumeFifo,
  costPerDozen,
  cvPct,
  dailyFeedKg,
  dailyGainG,
  dealerNetBalance,
  eggMassGPerHenDay,
  epef,
  fcr,
  feedDaysRemaining,
  feedPerDozenKg,
  fishFcr,
  heatBand,
  henHousedPct,
  isLowStock,
  landedUnitCosts,
  liveWeightProducedKg,
  LocalDate,
  maxThi,
  meanWeight,
  mergeDailyMortality,
  mortalityPct,
  livabilityPct,
  owedBy,
  partnerPayable,
  partnerProfit,
  pondBiomassKg,
  pondFcr,
  popDays,
  population,
  rollingPeriodProfit,
  sgrPctPerDay,
  speciesFeedShares,
  stockingDensity,
  sum,
  survivalPct,
  thi,
  creditMarkupPct,
  wavgAfterPurchase,
  wavgConsumptionCost,
  withdrawalStatus,
  withdrawalUntil,
  hdpPct,
  avgWeightFromSaleKg,
  costPerKg,
} from '../src';

describe('poultry', () => {
  it('includes restocks, transfers and losses in population (INV-01)', () => {
    expect(
      population({
        initialQty: 1000,
        restockedQty: 50,
        cumMortality: 10,
        cumCulls: 5,
        unitsSold: 100,
        transferredOut: 20,
        transferredIn: 30,
        lost: 5,
      }),
    ).toBe(940);
  });

  it('rejects fractional or negative counts', () => {
    expect(() => population({ initialQty: 10.5, cumMortality: 0, cumCulls: 0, unitsSold: 0 })).toThrow(
      RangeError,
    );
    expect(() => population({ initialQty: 10, cumMortality: -1, cumCulls: 0, unitsSold: 0 })).toThrow(
      RangeError,
    );
  });

  it('returns null instead of a fabricated zero when a denominator is zero', () => {
    expect(mortalityPct(0, 0, 0)).toBeNull();
    expect(livabilityPct(0, 0, 0)).toBeNull();
    expect(fcr('100', '0')).toBeNull();
    expect(avgWeightFromSaleKg('10', 0)).toBeNull();
    expect(epef({ livabilityPct: '96', avgWeightKg: '2', ageDays: 0, fcr: '1.5' })).toBeNull();
    expect(dailyGainG('1', '2', 0)).toBeNull();
    expect(costPerKg('100', '0')).toBeNull();
  });

  it('adds standing weight on an open batch only', () => {
    expectRounded(
      liveWeightProducedKg({
        soldSettlementWeightKg: '100.000',
        isClosed: false,
        population: 50,
        latestAvgWeightKg: '1.500',
      }),
      '175.000',
    );
    expectRounded(liveWeightProducedKg({ soldSettlementWeightKg: '100.000', isClosed: true }), '100.000');
    expectRounded(liveWeightProducedKg({ soldSettlementWeightKg: '0', isClosed: false }), '0.000');
  });

  it('computes daily gain in grams and age with placement day 0 or 1', () => {
    expectRounded(dailyGainG('1.200', '1.550', 7), '50');
    const start = LocalDate.parse('2026-11-05');
    const day = LocalDate.parse('2026-12-10');
    expect(ageDays(start, day)).toBe(35);
    expect(ageDays(start, day, 1)).toBe(36);
  });
});

describe('fish', () => {
  it('handles no gain and invalid SGR inputs', () => {
    expect(fishFcr('100', '50', '50')).toBeNull();
    expect(fishFcr('100', '40', '50')).toBeNull();
    expect(sgrPctPerDay('0', '1', 10)).toBeNull();
    expect(sgrPctPerDay('1', '0', 10)).toBeNull();
    expect(sgrPctPerDay('1', '2', 0)).toBeNull();
    expectRounded(sgrPctPerDay('0.005', '0.500', 150), '3.07');
    expect(survivalPct(10, 0)).toBeNull();
    expect(stockingDensity(100, '0')).toBeNull();
  });

  it('computes daily feed, pond biomass, pond FCR and feed shares (polyculture)', () => {
    expectRounded(dailyFeedKg('400', '3'), '12.000');
    const species = [
      { key: 'rui', population: 1000, avgWeightKg: '0.300' },
      { key: 'tilapia', population: 2000, avgWeightKg: '0.150' },
    ];
    expectRounded(pondBiomassKg(species), '600.000');
    const shares = speciesFeedShares(species);
    expectRounded(shares.get('rui'), '0.50');
    expectRounded(shares.get('tilapia'), '0.50');
    expect(
      speciesFeedShares([{ key: 'x', population: 0, avgWeightKg: '0' }])
        .get('x')
        ?.isZero(),
    ).toBe(true);
    expectRounded(
      pondFcr({
        totalFeedKg: '900',
        harvestedKg: '400',
        currentBiomassKg: '600',
        initialBiomassKg: '300',
        restockedBiomassKg: '100',
      }),
      '1.50',
    );
    expect(
      pondFcr({
        totalFeedKg: '900',
        harvestedKg: '0',
        currentBiomassKg: '300',
        initialBiomassKg: '300',
        restockedBiomassKg: '0',
      }),
    ).toBeNull();
    expectRounded(rollingPeriodProfit('1000', '700'), '300.00');
    expectRounded(rollingPeriodProfit('1000', '700', '-50'), '250.00');
  });
});

describe('layers and uniformity', () => {
  it('computes layer KPIs and handles zero denominators', () => {
    expectRounded(henHousedPct(1800, 2000), '90.00');
    expectRounded(feedPerDozenKg('230', 1840), '1.50');
    expectRounded(eggMassGPerHenDay('0.92', '60'), '55.20');
    expectRounded(costPerDozen('11500', 1840), '75.00');
    expect(hdpPct(10, 0)).toBeNull();
    expect(feedPerDozenKg('10', 0)).toBeNull();
    expect(costPerDozen('10', 0)).toBeNull();
  });

  it('computes mean and sample CV %, null below two weights or zero mean', () => {
    expect(meanWeight([])).toBeNull();
    expectRounded(meanWeight(['1.9', '2.0', '2.1']), '2.000');
    expectRounded(cvPct(['1.9', '2.0', '2.1']), '5.00');
    expect(cvPct(['2.0'])).toBeNull();
    expect(cvPct(['0', '0'])).toBeNull();
  });
});

describe('heat stress', () => {
  const bands = [
    { band: 'ALERT' as const, min: '80' },
    { band: 'EMERGENCY' as const, min: '95' },
    { band: 'DANGER' as const, min: '88' },
  ];

  it('resolves bands from configuration regardless of order', () => {
    expect(heatBand('79.9', bands)).toBe('NORMAL');
    expect(heatBand('80', bands)).toBe('ALERT');
    expect(heatBand(thi('34', '75'), bands)).toBe('DANGER');
    expect(heatBand('99', bands)).toBe('EMERGENCY');
  });

  it('refuses unknown formulas and takes the forecast maximum', () => {
    expect(() => thi('30', '50', 'NOPE')).toThrow(RangeError);
    expect(maxThi([])).toBeNull();
    expectRounded(maxThi(['80.1', '88.3', '79']), '88.30');
  });
});

describe('feed days and withdrawal', () => {
  it('uses only the last three recorded days', () => {
    expectRounded(feedDaysRemaining('300', ['500', '100', '100', '100']), '3.0');
    expect(feedDaysRemaining('300', [])).toBeNull();
    expect(feedDaysRemaining('300', ['0', '0'])).toBeNull();
    expect(isLowStock(null, 3)).toBe(false);
    expect(isLowStock('3', 3)).toBe(false);
  });

  it('treats the last withdrawal day as inside the period and only warns for unverified products', () => {
    const until = withdrawalUntil(LocalDate.parse('2026-12-10'), 2, 7);
    expect(until.toString()).toBe('2026-12-19');
    expect(withdrawalStatus({ withdrawalUntil: until, verified: true, saleDate: until })).toEqual({
      inPeriod: true,
      blocked: true,
      needsVetConfirmation: false,
    });
    expect(withdrawalStatus({ withdrawalUntil: until, verified: false, saleDate: until })).toEqual({
      inPeriod: true,
      blocked: false,
      needsVetConfirmation: true,
    });
    expect(
      withdrawalStatus({ withdrawalUntil: until, verified: true, saleDate: until.addDays(1) }).inPeriod,
    ).toBe(false);
    expect(() => withdrawalUntil(LocalDate.parse('2026-12-10'), -1, 7)).toThrow(RangeError);
  });
});

describe('profit and partners', () => {
  it('DIRECT mode leaves out allocated overhead', () => {
    const r = batchProfit({
      revenue: '1000',
      mode: 'DIRECT',
      liveWeightSoldKg: '0',
      costs: [
        { amount: '600', kind: 'DIRECT' },
        { amount: '100', kind: 'ALLOCATED' },
      ],
    });
    expectRounded(r.totalCost, '600.00');
    expectRounded(r.profit, '400.00');
    expect(r.costPerKg).toBeNull();
  });

  it('cost per animal, and a running batch sold today', () => {
    const r = batchProfit({
      revenue: '259200',
      mode: 'FULL',
      liveWeightSoldKg: '1920',
      units: 960,
      costs: [{ amount: '223400', kind: 'DIRECT' }],
    });
    expectRounded(r.costPerUnit, '232.71');
    const sold = projectedProfit({
      revenue: '13500',
      totalCost: '120000',
      biomassKg: '900',
      pricePerKg: '140',
    });
    expectRounded(sold.revenue, '139500.00');
    expectRounded(sold.profit, '19500.00');
  });

  it('computes partner profit and payable', () => {
    expectRounded(partnerProfit('35800', '40'), '14320.00');
    expectRounded(partnerPayable('14320', '5000', '2000'), '17320.00');
  });
});

describe('dealer credit', () => {
  it('handles discounts, signed adjustments and reversals', () => {
    const balance = dealerNetBalance([
      { type: 'CREDIT_SUPPLY', amount: '10000' },
      { type: 'DISCOUNT', amount: '500' },
      { type: 'ADJUSTMENT', amount: '-200' },
      { type: 'PAYMENT', amount: '3000' },
      { type: 'REVERSAL', amount: '3000', reversedType: 'PAYMENT' },
    ]);
    expectRounded(balance, '9300.00');
    expect(() => dealerNetBalance([{ type: 'REVERSAL', amount: '1' }])).toThrow(RangeError);
    expect(owedBy('0')).toBe('NONE');
    expect(owedBy('-5')).toBe('DEALER');
    expect(creditMarkupPct([{ qty: '1', creditPrice: '10' }])).toBeNull();
  });
});

describe('allocation', () => {
  it('shares a lease by days and other common costs by population-days until the owner chooses', () => {
    expect(defaultAllocationRule('LEASE')).toBe('DAYS');
    for (const c of ['ELECTRICITY', 'LABOUR', 'FUEL', 'OTHER'] as const) {
      expect(defaultAllocationRule(c)).toBe('POP_DAYS');
    }
  });

  it('splits so the parts add up exactly, residue going to the largest remainders', () => {
    const parts = allocateProportional('100.00', [
      { key: 'a', weight: 1 },
      { key: 'b', weight: 1 },
      { key: 'c', weight: 1 },
    ]);
    expect(parts.map((p) => p.amount.toFixed(2))).toEqual(['33.34', '33.33', '33.33']);
    expect(sum(parts.map((p) => p.amount)).toFixed(2)).toBe('100.00');
  });

  it('keeps the sign for negative totals and returns zeros when all weights are zero', () => {
    const parts = allocateProportional('-10.00', [
      { key: 'a', weight: 2 },
      { key: 'b', weight: 1 },
    ]);
    expect(parts.map((p) => p.amount.toFixed(2))).toEqual(['-6.67', '-3.33']);
    expect(allocateProportional('10', [{ key: 'a', weight: 0 }])[0]?.amount.isZero()).toBe(true);
    expect(allocateProportional('10', [])).toEqual([]);
    expect(() => allocateProportional('10', [{ key: 'a', weight: -1 }])).toThrow(RangeError);
  });

  it('sums pop-days and allocates a lease by active days with idle remainder', () => {
    expect(popDays([1000, 990, 985])).toBe(2975);
    expect(() => popDays([1.5])).toThrow(RangeError);
    const r = allocateByDays('36500', 365, [
      { key: 'b1', activeDays: 35 },
      { key: 'b2', activeDays: 40 },
    ]);
    expect(r.allocations.map((a) => a.amount.toFixed(2))).toEqual(['3500.00', '4000.00']);
    expect(r.idle.toFixed(2)).toBe('29000.00');
    expect(() => allocateByDays('1', 0, [])).toThrow(RangeError);
    expect(() => allocateByDays('1', 10, [{ key: 'x', activeDays: 11 }])).toThrow(RangeError);
  });
});

describe('costing', () => {
  it('updates the weighted average cost', () => {
    expectRounded(
      wavgAfterPurchase({ qtyOnHand: '100', avgCost: '50', qtyIn: '100', unitCostIn: '60' }),
      '55.00',
    );
    expectRounded(
      wavgAfterPurchase({ qtyOnHand: '-20', avgCost: '50', qtyIn: '100', unitCostIn: '60' }),
      '60.00',
    );
    expectRounded(wavgAfterPurchase({ qtyOnHand: '0', avgCost: '0', qtyIn: '0', unitCostIn: '60' }), '60.00');
    expectRounded(wavgConsumptionCost('10', '55'), '550.00');
  });

  it('consumes FIFO across lots and reports a shortfall', () => {
    const r = consumeFifo(
      [
        { lotId: 'old', qtyRemaining: '30', unitCost: '50' },
        { lotId: 'empty', qtyRemaining: '0', unitCost: '99' },
        { lotId: 'new', qtyRemaining: '50', unitCost: '60' },
      ],
      '100',
    );
    expect(r.takes.map((t) => [t.lotId, t.qty.toFixed(0)])).toEqual([
      ['old', '30'],
      ['new', '50'],
    ]);
    expectRounded(r.totalCost, '4500.00');
    expectRounded(r.shortfall, '20');
    expect(consumeFifo([{ lotId: 'a', qtyRemaining: '5', unitCost: '1' }], '0').takes).toEqual([]);
    expect(() => consumeFifo([], '-1')).toThrow(RangeError);
  });

  it('spreads transport and discount by line value into landed unit cost', () => {
    const costs = landedUnitCosts(
      [
        { key: 'feed', qty: '50', lineValue: '142500' },
        { key: 'vaccine', qty: '10', lineValue: '7500' },
      ],
      '1500',
      '300',
    );
    // feed: (142500 + 1425 − 285) / 50; vaccine: (7500 + 75 − 15) / 10 (95 % / 5 % of value)
    expectRounded(costs.get('feed'), '2872.80');
    expectRounded(costs.get('vaccine'), '756.00');
    expectRounded(landedUnitCosts([{ key: 'x', qty: '2', lineValue: '10' }]).get('x'), '5.00');
    expect(() => landedUnitCosts([{ key: 'x', qty: '0', lineValue: '10' }])).toThrow(RangeError);
  });
});

describe('sync merge', () => {
  it('does not flag a single device and rejects invalid counts', () => {
    expect(
      mergeDailyMortality([
        { device: 'A', mortality: 3 },
        { device: 'A', mortality: 1 },
      ]),
    ).toEqual({
      dailyMortality: 4,
      conflictFlag: false,
    });
    expect(() => mergeDailyMortality([{ device: 'A', mortality: -1 }])).toThrow(RangeError);
  });
});
