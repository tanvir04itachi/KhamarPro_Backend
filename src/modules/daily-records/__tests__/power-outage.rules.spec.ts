import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type BatchPresence, dailyPopulations } from '../../batches';
import {
  assertMayEdit,
  assertTimes,
  fuelShares,
  type OutageData,
  outageDays,
  outageMinutes,
} from '../domain/power-outage.rules';

const at = (text: string): Date => new Date(`${text}+06:00`);
const day = (text: string): LocalDate => LocalDate.parse(text);
const NOW = at('2026-12-28T12:00:00');

const issueOf = (fn: () => void): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return (e.details as { issue: string }[] | undefined)?.[0]?.issue;
    throw e;
  }
  return null;
};

const outage = (startAt: string, endAt: string | null, fuelCost: string | null = '440.00'): OutageData => ({
  startAt: at(startAt),
  endAt: endAt === null ? null : at(endAt),
  generatorMinutes: 0,
  fuelLitres: null,
  fuelCost,
});

const batch = (id: string, over: Partial<BatchPresence> = {}): BatchPresence => ({
  id,
  unitId: `unit-${id}`,
  code: id,
  name: null,
  startDate: day('2026-12-01'),
  closedOn: null,
  initialQty: 1000,
  removals: [],
  ...over,
});

describe('dailyPopulations', () => {
  it('counts the living at the start of each day', () => {
    const b = batch('A', { removals: [{ date: day('2026-12-10'), count: 30 }] });
    expect(dailyPopulations(b, day('2026-12-09'), day('2026-12-11'))).toEqual([1000, 1000, 970]);
  });

  it('counts only the days the batch was there, with the first and the closing day', () => {
    const b = batch('A', { startDate: day('2026-12-10'), closedOn: day('2026-12-11') });
    expect(dailyPopulations(b, day('2026-12-08'), day('2026-12-15'))).toEqual([1000, 1000]);
    expect(dailyPopulations(b, day('2026-12-12'), day('2026-12-15'))).toEqual([]);
    expect(dailyPopulations(b, day('2026-12-08'), day('2026-12-09'))).toEqual([]);
  });
});

describe('fuelShares (SRS §8.6, POP_DAYS)', () => {
  const amounts = (data: OutageData, batches: BatchPresence[]) =>
    fuelShares(data, batches, NOW).map((s) => [s.batch.id, s.amount]);

  it('shares the cost by living units', () => {
    const data = outage('2026-12-12T11:30:00', '2026-12-12T14:30:00');
    expect(amounts(data, [batch('A', { initialQty: 3000 }), batch('B')])).toEqual([
      ['A', '330.00'],
      ['B', '110.00'],
    ]);
  });

  it('weighs the days of an outage over midnight', () => {
    // A stood there on both days, B only on the second: 2000 to 1000 population-days.
    const data = outage('2026-12-11T22:00:00', '2026-12-12T02:00:00', '100.00');
    expect(amounts(data, [batch('A'), batch('B', { startDate: day('2026-12-12') })])).toEqual([
      ['A', '66.67'],
      ['B', '33.33'],
    ]);
  });

  it('names the batches without a cost, and nobody when the farm was empty', () => {
    const data = outage('2026-12-12T11:30:00', null, null);
    expect(amounts(data, [batch('A')])).toEqual([['A', null]]);
    expect(amounts(data, [batch('A', { closedOn: day('2026-12-11') })])).toEqual([]);
  });
});

describe('times', () => {
  it('counts whole minutes, up to now while the power is out', () => {
    expect(outageMinutes(outage('2026-12-28T09:00:00', '2026-12-28T10:15:59'), NOW)).toBe(75);
    expect(outageMinutes(outage('2026-12-28T09:00:00', null), NOW)).toBe(180);
    expect(outageMinutes(outage('2026-12-28T12:01:00', null), NOW)).toBe(0);
  });

  it('does not count a day that starts as the outage ends', () => {
    const { from, to } = outageDays(outage('2026-12-11T22:00:00', '2026-12-12T00:00:00'), NOW);
    expect([from.toString(), to.toString()]).toEqual(['2026-12-11', '2026-12-11']);
  });

  it.each([
    ['2026-12-28T09:00:00', '2026-12-28T10:00:00', null],
    ['2026-12-28T12:05:00', null, null],
    ['2026-12-28T12:05:01', null, 'inFuture'],
    ['2026-12-28T09:00:00', '2026-12-28T12:05:01', 'inFuture'],
    ['2026-12-28T09:00:00', '2026-12-28T09:00:00', 'notAfterStart'],
  ])('start %s, end %s: %s', (start, end, issue) => {
    expect(issueOf(() => assertTimes(outage(start, end), NOW))).toBe(issue);
  });
});

describe('assertMayEdit', () => {
  const today = at('2026-12-28T08:00:00');
  const earlier = at('2026-12-27T20:00:00');
  it.each([
    ['ends an ongoing one of somebody else', 'other', earlier, null, false, null],
    ['corrects their own one of today', 'me', today, earlier, false, null],
    ['corrects their own one that ended today', 'me', earlier, today, false, null],
    ['may not touch their own older one', 'me', earlier, earlier, false, 'pastDay'],
    ['may not touch an ended one of somebody else', 'other', today, today, false, 'notOwnEntry'],
    ['as a manager corrects any', 'other', earlier, earlier, true, null],
  ])('%s', (_name, createdBy, createdAt, endAt, mayEditPast, issue) => {
    const edit = () =>
      assertMayEdit({ createdBy, createdAt, endAt }, { userId: 'me', mayEditPast }, day('2026-12-28'));
    expect(issueOf(edit)).toBe(issue);
  });

  it('judges a correction by the day it was made, not the day it arrives', () => {
    const outageOf = { createdBy: 'me', createdAt: earlier, endAt: earlier };
    const edit = () => assertMayEdit(outageOf, { userId: 'me', mayEditPast: false }, day('2026-12-27'));
    expect(issueOf(edit)).toBeNull();
  });
});
