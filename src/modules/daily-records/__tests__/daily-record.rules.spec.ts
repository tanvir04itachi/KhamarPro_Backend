import { DomainError } from '../../../shared/errors/domain-error';
import {
  assertExplained,
  causeCorrections,
  feedByItem,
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
      itemId: null,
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

  it('takes name and bag weight from the item when they are left out', () => {
    const item = { feedName: 'গ্রোয়ার', kgPerUnit: '50.000' };
    expect(toFeedLine({ itemId: 'A', qty: '2', qtyUnit: 'BAG' }, item)).toMatchObject({
      itemId: 'a',
      ...item,
      kg: '100.000',
    });
    expect(
      toFeedLine({ itemId: 'a', feedName: 'x', qty: '2', qtyUnit: 'BAG', kgPerUnit: '25' }, item),
    ).toMatchObject({ feedName: 'x', kg: '50.000' });
    expect(toFeedLine({ itemId: 'a', qty: '2', qtyUnit: 'KG' }, item)).toMatchObject({ kgPerUnit: null });
    // The weight of a scoop is not that of a bag.
    expect(detailsOf(() => toFeedLine({ itemId: 'a', qty: '2', qtyUnit: 'SCOOP' }, item))).toMatchObject([
      { field: 'feed.kgPerUnit', issue: 'required' },
    ]);
  });

  it('adds feed up per item in stock', () => {
    const line = (itemId: string | null, qty: string) => toFeedLine({ itemId, qty, qtyUnit: 'KG' });
    const feed = [line('a', '10'), line('b', '5'), line(null, '7'), line('a', '2.5'), line('c', '0')];
    expect(feedByItem(feed)).toEqual(
      new Map([
        ['a', '12.500'],
        ['b', '5.000'],
      ]),
    );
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
