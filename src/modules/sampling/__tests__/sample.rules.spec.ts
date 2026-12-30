import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, toDecimal } from '../../../shared/money';
import {
  againstTarget,
  assertAlive,
  growthPoints,
  sampleFigures,
  toSampleData,
} from '../domain/sample.rules';

const detailsOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.details;
    throw e;
  }
  return null;
};

const base = { sampleDate: '2026-12-24', sampleCount: 4 };

describe('weights of a sample (FR-SMP-01)', () => {
  it('gives the average of M-72, without a CV when only the total was weighed', () => {
    const data = toSampleData({ sampleDate: '2026-12-24', sampleCount: 20, totalWeightKg: '19.60' });
    expect(data).toMatchObject({ totalWeightKg: '19.600', individualWeightsKg: [], notes: null });
    expect(sampleFigures(data)).toEqual({ avgWeightKg: '0.980000', cvPct: null });
  });

  it('adds up individual weights and gives their CV', () => {
    const data = toSampleData({ ...base, individualWeightsKg: ['0.9', '1', '1.1', '1'] });
    expect(data).toMatchObject({
      totalWeightKg: '4.000',
      individualWeightsKg: ['0.900', '1.000', '1.100', '1.000'],
    });
    expect(sampleFigures(data)).toEqual({ avgWeightKg: '1.000000', cvPct: '8.16' });
    const one = toSampleData({ ...base, sampleCount: 1, individualWeightsKg: ['0.9'] });
    expect(sampleFigures(one).cvPct).toBeNull();
  });

  it('keeps the grams of fry', () => {
    expect(sampleFigures(toSampleData({ ...base, sampleCount: 80, totalWeightKg: '0.42' })).avgWeightKg).toBe(
      '0.005250',
    );
  });

  it.each([
    [{ ...base }, { field: 'totalWeightKg', issue: 'required' }],
    [
      { ...base, individualWeightsKg: ['1', '1'] },
      { issue: 'countMismatch', count: 2 },
    ],
    [
      { ...base, totalWeightKg: '5', individualWeightsKg: ['1', '1', '1', '1'] },
      { issue: 'notSumOfWeights', sum: '4.000' },
    ],
  ])('refuses %j', (body, detail) => {
    expect(detailsOf(() => toSampleData(body))).toMatchObject([detail]);
  });

  it('refuses a weight that cannot be, and more animals than were alive', () => {
    const light = toSampleData({ ...base, sampleCount: 100_000, totalWeightKg: '0.001' });
    expect(detailsOf(() => sampleFigures(light))).toMatchObject([{ issue: 'tooLight' }]);
    expect(detailsOf(() => assertAlive(10, 10))).toBeNull();
    expect(detailsOf(() => assertAlive(11, 10))).toMatchObject([
      { issue: 'moreThanPopulation', population: 10 },
    ]);
  });
});

describe('growth curve (FR-SMP-02)', () => {
  const startDate = LocalDate.parse('2026-12-10');
  const targetAt = (age: number) => (age <= 14 ? toDecimal(age * 50) : null);

  it('compares with the target, and with nothing where there is none', () => {
    expect(againstTarget('0.980', toDecimal('950'))).toEqual({
      targetWeightG: '950.000',
      deviationPct: '3.16',
    });
    expect(againstTarget('0.980', null)).toEqual({ targetWeightG: null, deviationPct: null });
  });

  it('starts at the placement weight, keeps the last sample of a day and gives the gain between points', () => {
    const samples = [
      { id: 'b', sampleDate: '2026-12-26', avgWeightKg: '0.900000' },
      { id: 'a1', sampleDate: '2026-12-17', avgWeightKg: '0.300000' },
      { id: 'a2', sampleDate: '2026-12-17', avgWeightKg: '0.180000' },
    ];
    const points = growthPoints({ startDate, initialAvgWeightKg: '0.040', samples, targetAt });
    expect(points.map((p) => [p.sampleId, p.ageDays, p.avgWeightG, p.deviationPct, p.dailyGainG])).toEqual([
      [null, 0, '40.000', null, null],
      ['a2', 7, '180.000', '-48.57', '20.00'],
      ['b', 16, '900.000', null, '80.00'],
    ]);
  });

  it('has a sample of the first day replace the placement weight, and may be empty', () => {
    const samples = [{ id: 'a', sampleDate: '2026-12-10', avgWeightKg: '0.042000' }];
    expect(growthPoints({ startDate, initialAvgWeightKg: '0.040', samples, targetAt })).toMatchObject([
      { sampleId: 'a', avgWeightG: '42.000' },
    ]);
    expect(growthPoints({ startDate, initialAvgWeightKg: null, samples: [], targetAt })).toEqual([]);
  });
});
