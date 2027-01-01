import { type SharedRule } from '../../../shared/calculations';
import { LocalDate, sum, toFixedString } from '../../../shared/money';
import { type BatchPresence } from '../../batches';
import { type Share, sharesOf } from '../domain/allocation';

const day = (text: string): LocalDate => LocalDate.parse(text);

function batch(id: string, from: string, over: Partial<BatchPresence> = {}): BatchPresence {
  return {
    id,
    unitId: `unit-${id}`,
    code: id,
    name: null,
    startDate: day(from),
    closedOn: null,
    initialQty: 1000,
    removals: [],
    ...over,
  };
}
const cost = (rule: SharedRule, amount = '3100.00', from = '2026-12-01', to = '2026-12-31') => ({
  amount,
  rule,
  from: day(from),
  to: day(to),
});
const AREAS = new Map([
  ['unit-a', '100.000'],
  ['unit-b', '300.000'],
]);
const shares = (c: ReturnType<typeof cost>, batches: BatchPresence[], today = '2026-12-31') =>
  Object.fromEntries(sharesOf(c, batches, AREAS, day(today)).map((s) => [s.batchId, s.amount]));
const total = (list: readonly Share[]): string => toFixedString(sum(list.map((s) => s.amount)), 2);

describe('how a common cost is shared (FR-FIN-02, DomainModel §5.9)', () => {
  it('by population-days', () => {
    // a: 1000 for 31 days; b: 500 for 31 days.
    const batches = [batch('a', '2026-11-20'), batch('b', '2026-12-01', { initialQty: 500 })];
    expect(shares(cost('POP_DAYS', '3000.00'), batches)).toEqual({ a: '2000.00', b: '1000.00' });
  });

  it('counts an animal on the day it dies, not after', () => {
    const removals = [{ date: day('2026-12-01'), count: 1000 }];
    const batches = [batch('a', '2026-12-01', { removals }), batch('b', '2026-12-01')];
    const c = cost('POP_DAYS', '30.00', '2026-12-01', '2026-12-02');
    expect(shares(c, batches, '2026-12-02')).toEqual({ a: '10.00', b: '20.00' });
  });

  it('by the area of the unit and the days in it', () => {
    const batches = [batch('a', '2026-12-01'), batch('b', '2026-12-01')];
    expect(shares(cost('AREA', '4000.00'), batches)).toEqual({ a: '1000.00', b: '3000.00' });
    // b stood there for 31 days, a for 15: 9300 and 1500 m² × days.
    const half = [batch('a', '2026-12-01', { closedOn: day('2026-12-15') }), batch('b', '2026-12-01')];
    expect(shares(cost('AREA', '10800.00'), half)).toEqual({ a: '1500.00', b: '9300.00' });
  });

  it('a lease by days, and nobody carries the empty ones', () => {
    // 365 days at 100 a day; 45 days and 20 days with a batch.
    const lease = cost('DAYS', '36500.00', '2026-01-01', '2026-12-31');
    const first = batch('a', '2026-02-01', { closedOn: day('2026-03-17') });
    const list = sharesOf(lease, [first, batch('b', '2026-12-12')], AREAS, day('2027-01-20'));
    expect(list).toEqual([
      { batchId: 'a', amount: '4500.00', weight: '45.000' },
      { batchId: 'b', amount: '2000.00', weight: '20.000' },
    ]);
  });

  it('a day with two batches costs each of them half', () => {
    const batches = [batch('a', '2026-12-01'), batch('b', '2026-12-31')];
    expect(shares(cost('DAYS'), batches)).toEqual({ a: '3050.00', b: '50.00' });
  });

  it.each(['DAYS', 'AREA', 'POP_DAYS'] as const)('only the days so far are carried (%s)', (rule) => {
    const batches = [batch('a', '2026-11-20')];
    expect(shares(cost(rule), batches, '2026-11-30')).toEqual({});
    expect(shares(cost(rule), batches, '2026-12-01')).toEqual({ a: '100.00' });
    expect(shares(cost(rule), batches, '2026-12-10')).toEqual({ a: '1000.00' });
    expect(shares(cost(rule), batches, '2027-02-01')).toEqual({ a: '3100.00' });
  });

  it.each([
    ['DAYS', '100.00'],
    ['AREA', '3100.00'],
    ['POP_DAYS', '3100.00'],
  ] as const)('a period with one day that has a batch (%s)', (rule, amount) => {
    expect(shares(cost(rule), [batch('a', '2026-12-31')])).toEqual({ a: amount });
  });

  it('gives nothing to anybody without a batch or without a weight', () => {
    expect(shares(cost('POP_DAYS'), [])).toEqual({});
    expect(shares(cost('DAYS'), [])).toEqual({});
    const empty = batch('a', '2026-12-01', {
      initialQty: 10,
      removals: [{ date: day('2026-11-30'), count: 10 }],
    });
    expect(shares(cost('POP_DAYS'), [empty])).toEqual({});
    expect(shares(cost('AREA'), [batch('x', '2026-12-01')])).toEqual({});
  });

  it.each(['DAYS', 'AREA', 'POP_DAYS'] as const)('the parts add up to the last paisa (%s, TV-18)', (rule) => {
    const batches = ['a', 'b', 'c'].map((id) => batch(id, '2026-12-01', { unitId: 'unit-a' }));
    expect(total(sharesOf(cost(rule, '100.00'), batches, AREAS, day('2026-12-31')))).toBe('100.00');
  });
});
