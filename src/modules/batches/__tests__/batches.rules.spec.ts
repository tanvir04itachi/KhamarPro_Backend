import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { assertAllAccountedFor, assertPlacedBy, assertTotals, closeGraceDays } from '../domain/batch.rules';
import { batchCode, batchCodePrefix } from '../domain/batch-code';
import { computeKpis, type KpiInput } from '../domain/batch-kpis';

const errorOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return { code: e.code, details: e.details };
    throw e;
  }
  return null;
};

const NONE = {
  mortality: 0,
  culls: 0,
  lost: 0,
  sold: 0,
  feedKg: '0.000',
  feedCost: '0.00',
  healthCost: '0.00',
  expenseCost: '0.00',
  overheadCost: '0.00',
};
const sold = (units: number, weightKg: string) => ({
  sold: units,
  sales: { weightKg, revenue: '1000.00', due: '250.00' },
});
const START = LocalDate.parse('2026-12-01');
const input = (over: Partial<KpiInput> = {}): KpiInput => ({
  group: 'POULTRY',
  startDate: START,
  asOf: LocalDate.parse('2026-12-19'),
  closed: false,
  initialQty: 1000,
  totals: NONE,
  initialAvgWeightKg: null,
  latestAvgWeightKg: null,
  latestSampleDate: null,
  placementCost: '40800',
  template: {
    curves: [
      { day: 14, weightG: '480', cumFcr: '1.05' },
      { day: 21, weightG: '950', cumFcr: '1.25' },
    ],
    feedPhases: [
      { code: 'STARTER', fromDay: 0, toDay: 14 },
      { code: 'GROWER', fromDay: 15, toDay: 28 },
    ],
  },
  ...over,
});

describe('batch code (DatabaseSchema §6)', () => {
  it('takes the species, the month of placement and a running number', () => {
    const prefix = batchCodePrefix('BROILER', START);
    expect(batchCode(prefix, 1)).toBe('BR-2612-01');
    expect(batchCode(prefix, 100)).toBe('BR-2612-100');
    expect(batchCodePrefix('TILAPIA', LocalDate.parse('2027-01-31'))).toBe('TI-2701-');
  });
});

describe('batch KPIs (FR-BAT-08)', () => {
  it('gives the TV-01 figures for a closed broiler batch (AC-01)', () => {
    const kpis = computeKpis(
      input({
        asOf: START.addDays(35),
        closed: true,
        totals: {
          mortality: 38,
          culls: 2,
          lost: 0,
          ...sold(960, '1920.000'),
          feedKg: '2880.000',
          feedCost: '0.00',
          healthCost: '0.00',
          expenseCost: '0.00',
          overheadCost: '0.00',
        },
      }),
    );
    expect(kpis).toMatchObject({
      population: 0,
      mortalityPct: '4.00',
      livabilityPct: '96.00',
      fcr: '1.50',
      epef: '365.7',
    });
  });

  it('gives an open batch its age, stage, targets and FCR on standing weight, but no EPEF', () => {
    const totals = {
      ...NONE,
      mortality: 45,
      culls: 2,
      feedKg: '1000.000',
      feedCost: '50000.00',
      healthCost: '450.00',
      expenseCost: '300.00',
      overheadCost: '120.50',
    };
    const weighed = { initialAvgWeightKg: '0.040', latestSampleDate: LocalDate.parse('2026-12-17') };
    expect(computeKpis(input({ totals, latestAvgWeightKg: '0.820', ...weighed }))).toEqual({
      asOf: '2026-12-19',
      ageDays: 18,
      stage: 'GROWING',
      population: 953,
      cumMortality: 45,
      cumCulls: 2,
      lostUnits: 0,
      soldUnits: 0,
      mortalityPct: '4.70',
      livabilityPct: '95.30',
      cumFeedKg: '1000.000',
      latestAvgWeightKg: '0.820',
      latestSampleDate: '2026-12-17',
      targetAvgWeightKg: '0.749',
      fcr: '1.28',
      fcrTarget: '1.16',
      epef: null,
      // 780 g in the 16 days up to the weighing.
      dailyGainG: '48.75',
      sgr: null,
      biomassKg: '781.460',
      soldWeightKg: '0.000',
      liveWeightKg: '781.460',
      breakEvenPricePerKg: '117.31',
      withdrawalBlockedUntil: null,
      feedCost: '50000.00',
      healthCost: '450.00',
      expenseCost: '300.00',
      overheadCost: '120.50',
      revenue: '0.00',
      salesDue: '0.00',
      costToDate: '91670.50',
    });
  });

  it('leaves what is not known null instead of zero', () => {
    const totals = { ...NONE, feedKg: '100.000' };
    const unknown = { latestAvgWeightKg: null, fcr: null, epef: null, biomassKg: null };
    expect(computeKpis(input({ totals }))).toMatchObject(unknown);
    // Part sold, the rest never weighed: the sold weight alone would overstate the FCR.
    expect(computeKpis(input({ totals: { ...totals, ...sold(100, '200') } }))).toMatchObject({
      fcr: null,
    });
    expect(computeKpis(input({ template: null }))).toMatchObject({
      stage: null,
      targetAvgWeightKg: null,
      fcrTarget: null,
    });
  });

  it('gives the FCR of a harvested pond on the weight gained (SRS §8.4)', () => {
    const pond = input({
      group: 'FISH',
      closed: true,
      initialQty: 8000,
      initialAvgWeightKg: '0.005',
      totals: { ...NONE, mortality: 1200, ...sold(6800, '3400'), feedKg: '4760' },
    });
    expect(computeKpis(pond)).toMatchObject({ population: 0, fcr: '1.42', epef: null });
  });

  it('gives fish FCR, SGR and daily gain from a sample while they grow', () => {
    const pond = input({
      group: 'FISH',
      asOf: START.addDays(60),
      initialQty: 1000,
      initialAvgWeightKg: '0.010',
      latestAvgWeightKg: '0.100',
      latestSampleDate: START.addDays(50),
      totals: { ...NONE, mortality: 100, feedKg: '120' },
    });
    // 120 / (900 × 0.1 − 1000 × 0.01); ln(10) / 50 days.
    expect(computeKpis(pond)).toMatchObject({
      biomassKg: '90.000',
      fcr: '1.50',
      sgr: '4.61',
      dailyGainG: '1.80',
    });
    expect(computeKpis({ ...pond, initialAvgWeightKg: null })).toMatchObject({
      fcr: null,
      sgr: null,
      dailyGainG: null,
    });
    // Fish that lost weight have no FCR; a sample on the day of placement gives no growth.
    expect(computeKpis({ ...pond, latestAvgWeightKg: '0.011' })).toMatchObject({ fcr: null });
    expect(computeKpis({ ...pond, latestSampleDate: START })).toMatchObject({ sgr: null, dailyGainG: null });
  });

  it('gives no poultry FCR or EPEF for fish', () => {
    const fish = input({
      group: 'FISH',
      closed: true,
      totals: { ...NONE, ...sold(1000, '500'), feedKg: '900' },
    });
    expect(computeKpis(fish)).toMatchObject({ fcr: null, epef: null });
  });
});

describe('closing and correcting (BR-02, AC-13)', () => {
  it('wants every bird accounted for, no more and no less', () => {
    expect(errorOf(() => assertAllAccountedFor(5, 5))).toBeNull();
    expect(errorOf(() => assertAllAccountedFor(5, 4))).toEqual({
      code: 'BATCH_HAS_POPULATION',
      details: [{ field: 'population', issue: 'notAccountedFor', remaining: 1 }],
    });
    expect(errorOf(() => assertAllAccountedFor(5, 6))).toMatchObject({ code: 'POPULATION_EXCEEDED' });
  });

  it('refuses corrections below zero', () => {
    expect(errorOf(() => assertTotals(NONE, 0))).toBeNull();
    expect(errorOf(() => assertTotals({ ...NONE, lost: -1, culls: 1 }, 0))).toMatchObject({
      details: [{ field: 'lost', issue: 'totalBelowZero' }],
    });
    expect(errorOf(() => assertTotals({ ...NONE, feedKg: '-0.001' }, 0))).toMatchObject({
      details: [{ field: 'feedKg', issue: 'totalBelowZero' }],
    });
    expect(errorOf(() => assertTotals(NONE, -1))).toMatchObject({ code: 'POPULATION_EXCEEDED' });
  });

  it('refuses a placement in the future', () => {
    expect(errorOf(() => assertPlacedBy(START, START))).toBeNull();
    expect(errorOf(() => assertPlacedBy(START.addDays(1), START))).toMatchObject({
      details: [{ field: 'startDate', issue: 'inFuture' }],
    });
  });

  it.each([
    [{ closeGraceDays: 3 }, 3],
    [{ closeGraceDays: 0 }, 0],
    [{ closeGraceDays: -1 }, 0],
    [{ closeGraceDays: 31 }, 0],
    [{ closeGraceDays: '3' }, 0],
    [{}, 0],
    [null, 0],
  ])('reads closeGraceDays from %j', (settings, days) => {
    expect(closeGraceDays(settings)).toBe(days);
  });
});
