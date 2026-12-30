import { DomainError } from '../../../shared/errors/domain-error';
import {
  assertExplained,
  causeCorrections,
  type CountedEntry,
  mergeDay,
  sumByCause,
  toFeedLine,
} from '../domain/daily-record.rules';

const detailsOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.details;
    throw e;
  }
  return null;
};

const entry = (over: Partial<CountedEntry> = {}): CountedEntry => ({
  deviceId: 'A',
  authorName: 'করিম',
  mortality: 0,
  culls: 0,
  feedKg: '0.000',
  waterL: null,
  tempC: null,
  humidityPct: null,
  tasksDone: [],
  notes: null,
  ...over,
});

describe('mergeDay (FR-SYN-05, SyncProtocol §6.2)', () => {
  it('adds deaths of two devices and flags the day (TV-06, AC-04)', () => {
    const day = mergeDay([entry({ mortality: 3 }), entry({ deviceId: 'B', mortality: 2 })]);
    expect(day).toMatchObject({ mortality: 5, conflictFlag: true, entryCount: 2 });
  });

  it('adds culls and feed, keeps the last reading, unites tasks and signs notes', () => {
    const first = entry({
      culls: 1,
      feedKg: '62.500',
      waterL: '180.000',
      tempC: '33.00',
      humidityPct: '78.00',
      tasksDone: ['LITTER_TURNING', 'CLEANING'],
      notes: 'সকালের খাবার',
    });
    const second = entry({
      authorName: 'জামাল',
      culls: 2,
      feedKg: '25.250',
      tempC: '31.00',
      tasksDone: ['CLEANING'],
      notes: 'বিকেলের খাবার',
    });
    expect(mergeDay([first, second])).toEqual({
      mortality: 0,
      culls: 3,
      feedKg: '87.750',
      waterL: '180.000',
      tempC: '31.00',
      humidityPct: '78.00',
      tasksDone: ['CLEANING', 'LITTER_TURNING'],
      notes: 'করিম: সকালের খাবার\nজামাল: বিকেলের খাবার',
      entryCount: 2,
      conflictFlag: false,
    });
  });

  it('is empty without counted entries and leaves a single note unsigned', () => {
    expect(mergeDay([])).toMatchObject({ mortality: 0, feedKg: '0.000', entryCount: 0, notes: null });
    expect(mergeDay([entry({ notes: 'x' })]).notes).toBe('x');
  });
});

describe('entry rules', () => {
  it('converts feed and wants the weight of a bag, but not of a kg', () => {
    expect(toFeedLine({ qty: '2.5', qtyUnit: 'BAG', kgPerUnit: '25' })).toEqual({
      feedName: null,
      qty: '2.500',
      qtyUnit: 'BAG',
      kgPerUnit: '25.000',
      kg: '62.500',
    });
    expect(detailsOf(() => toFeedLine({ qty: '1', qtyUnit: 'BAG' }))).toEqual([
      { field: 'feed.kgPerUnit', issue: 'required' },
    ]);
    expect(detailsOf(() => toFeedLine({ qty: '1', qtyUnit: 'KG', kgPerUnit: '2' }))).toEqual([
      { field: 'feed.kgPerUnit', issue: 'onlyForBagOrScoop' },
    ]);
  });

  it('explains at most the deaths there were', () => {
    expect(detailsOf(() => assertExplained([{ causeId: 'a', count: 2 }], 2))).toBeNull();
    expect(detailsOf(() => assertExplained([{ causeId: 'a', count: 3 }], 2))).toMatchObject([
      { issue: 'moreThanMortality', explained: 3, mortality: 2 },
    ]);
  });

  it('corrects causes with signed rows that add up to the new counts', () => {
    const from = [
      { causeId: 'a', count: 3 },
      { causeId: 'b', count: 1 },
    ];
    const to = [
      { causeId: 'b', count: 1 },
      { causeId: 'c', count: 2 },
    ];
    const rows = causeCorrections(from, to);
    expect(rows).toEqual([
      { causeId: 'a', count: -3 },
      { causeId: 'c', count: 2 },
    ]);
    expect(sumByCause([...from, ...rows])).toEqual(to);
  });
});
