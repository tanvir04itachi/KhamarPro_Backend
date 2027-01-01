import { type BatchKpis } from '../../batches';
import { type BatchCosts, markupOf, profitOf, sinceClosing } from '../domain/profit';

/** TV-01: 960 of 1,000 broilers sold at 2 kg. */
const COSTS: BatchCosts = {
  animals: '40000.00',
  speciesGroup: 'POULTRY',
  extra: [],
  goods: [
    { category: 'FEED', amount: '158400.00' },
    { category: 'VACCINE', amount: '3000.00' },
    { category: 'MEDICINE', amount: '4000.00' },
    { category: 'PROBIOTIC', amount: '1000.00' },
  ],
  expenses: [{ category: 'LABOUR', amount: '10000.00' }],
  shares: [
    { category: 'ELECTRICITY', amount: '5000.00' },
    { category: 'FUEL', amount: '2000.00' },
  ],
};
const SOLD = {
  revenue: '259200.00',
  population: 0,
  soldUnits: 960,
  soldWeightKg: '1920.000',
  liveWeightKg: '1920.000',
  biomassKg: '0.000',
};

describe('profitOf', () => {
  it('gives the figures of AC-02', () => {
    expect(profitOf('FULL', COSTS, SOLD, false, null)).toEqual({
      revenue: '259200.00',
      costs: {
        DOC: '40000.00',
        FEED: '158400.00',
        LABOUR: '10000.00',
        MEDICINE: '5000.00',
        VACCINE: '3000.00',
        ALLOCATED_OVERHEAD: '7000.00',
      },
      allocatedOverhead: { ELECTRICITY: '5000.00', FUEL: '2000.00' },
      totalCost: '223400.00',
      profit: '35800.00',
      costPerKg: '116.35',
      costPerBird: '232.71',
      breakEvenPricePerKg: '116.35',
      projection: null,
    });
  });

  it('leaves the common costs out with DIRECT', () => {
    expect(profitOf('DIRECT', COSTS, SOLD, false, '140')).toMatchObject({
      costs: { ALLOCATED_OVERHEAD: '0.00' },
      allocatedOverhead: {},
      totalCost: '216400.00',
      profit: '42800.00',
      costPerKg: '112.71',
      // A closed batch has nothing left to sell.
      projection: null,
    });
  });

  it('counts what stands there while a batch runs, and what it would bring today', () => {
    const running = {
      ...SOLD,
      revenue: '27000.00',
      population: 860,
      soldUnits: 100,
      soldWeightKg: '200.000',
    };
    const figures = { ...running, liveWeightKg: '1920.000', biomassKg: '1720.000' };
    expect(profitOf('FULL', COSTS, figures, true, '140')).toMatchObject({
      profit: '-196400.00',
      costPerKg: '116.35',
      costPerBird: '232.71',
      projection: {
        pricePerKg: '140.00',
        biomassKg: '1720.000',
        revenue: '267800.00',
        profit: '44400.00',
      },
    });
    // Without a weight neither is known.
    const unweighed = { ...running, liveWeightKg: null, biomassKg: null };
    expect(profitOf('FULL', COSTS, unweighed, true, '140')).toMatchObject({
      costPerKg: null,
      breakEvenPricePerKg: null,
      projection: null,
    });
  });

  it('adds what belongs together, and calls young fish fingerlings', () => {
    const fish: BatchCosts = {
      ...COSTS,
      speciesGroup: 'FISH',
      extra: [
        { category: 'TRANSPORT', amount: '800.00' },
        { category: 'FINGERLING', amount: '200.00' },
      ],
      goods: [
        { category: 'LIME', amount: '300.00' },
        { category: 'FERTILIZER', amount: '200.00' },
        { category: 'FEED', amount: '0.00' },
      ],
      expenses: [{ category: 'TRANSPORT', amount: '50.50' }],
      shares: [],
    };
    expect(
      profitOf('FULL', fish, { ...SOLD, soldUnits: 0, liveWeightKg: '0.000' }, false, null),
    ).toMatchObject({
      costs: {
        FINGERLING: '40200.00',
        LIME_FERTILIZER: '500.00',
        TRANSPORT: '850.50',
        ALLOCATED_OVERHEAD: '0.00',
      },
      totalCost: '41550.50',
      costPerKg: null,
      costPerBird: null,
    });
  });
});

describe('markupOf', () => {
  it('is the 5.26 % of AC-16 for 50 bags, and nothing without cash prices', () => {
    expect(markupOf([{ qty: '1250', creditPrice: '120', cashPrice: '114' }])).toEqual({
      amount: '7500.00',
      pct: '5.26',
    });
    expect(markupOf([])).toBeNull();
  });
});

describe('sinceClosing', () => {
  const closing = {
    closedAt: new Date('2026-12-28T10:00:00Z'),
    feedCost: '100.00',
    healthCost: '50.00',
    expenseCost: '20.00',
    overheadCost: '30.00',
  };
  const now: Pick<BatchKpis, 'feedCost' | 'healthCost' | 'expenseCost' | 'overheadCost' | 'costToDate'> = {
    feedCost: '180.00',
    healthCost: '50.00',
    expenseCost: '0.00',
    overheadCost: '32.50',
    costToDate: '1262.50',
  };

  it('says what changed, and what it had cost', () => {
    expect(sinceClosing(closing, now)).toEqual({
      closedAt: '2026-12-28T10:00:00.000Z',
      costAtClosing: '1200.00',
      change: '62.50',
      feed: '80.00',
      health: '0.00',
      expenses: '-20.00',
      overhead: '2.50',
    });
  });

  it('does not call the last share of the common costs a change', () => {
    expect(sinceClosing({ ...closing, overheadCost: null }, now)).toMatchObject({
      change: '60.00',
      overhead: '0.00',
    });
  });
});
