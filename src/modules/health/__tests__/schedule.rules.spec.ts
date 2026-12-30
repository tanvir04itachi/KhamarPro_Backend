import { type DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import {
  assertNewDueDate,
  movesOf,
  type OpenTask,
  planTasks,
  type ScheduleItem,
  TASKS_AHEAD_DAYS,
} from '../domain/schedule.rules';

const day = (d: string): LocalDate => LocalDate.parse(d);
const item = (over: Partial<ScheduleItem>): ScheduleItem => ({
  code: 'GUMBORO',
  type: 'VACCINATION',
  fromDay: 10,
  toDay: 14,
  repeatEveryDays: null,
  nameBn: 'গামবোরো টিকা',
  nameEn: 'Gumboro vaccination',
  note: null,
  ...over,
});
const WEEKLY = item({ code: 'WEIGHING', type: 'SAMPLING', fromDay: 7, toDay: null, repeatEveryDays: 7 });
const plan = (schedule: ScheduleItem[], recordedOn = '2026-12-01', today = recordedOn) =>
  planTasks({ schedule, startDate: day('2026-12-01'), recordedOn: day(recordedOn), today: day(today) });

describe('planTasks (FR-HLT-02)', () => {
  it('counts from the day of placement, day 0', () => {
    expect(plan([item({})])).toEqual([
      expect.objectContaining({
        itemKey: 'GUMBORO',
        day: 10,
        kind: 'VACCINATION',
        dueDate: '2026-12-11',
        dueUntil: '2026-12-15',
      }),
    ]);
    expect(plan([item({ fromDay: 0, toDay: null })])).toMatchObject([
      { dueDate: '2026-12-01', dueUntil: null },
    ]);
  });

  it('repeats four weeks ahead when there is no last day, and further later on', () => {
    expect(TASKS_AHEAD_DAYS).toBe(28);
    expect(plan([WEEKLY]).map((t) => t.day)).toEqual([7, 14, 21, 28]);
    expect(plan([WEEKLY], '2026-12-01', '2026-12-08').map((t) => t.day)).toEqual([7, 14, 21, 28, 35]);
  });

  it('repeats to the last day when there is one', () => {
    const daily = item({ type: 'CHECK', fromDay: 1, toDay: 3, repeatEveryDays: 1 });
    expect(plan([daily]).map((t) => t.dueDate)).toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
  });

  it('leaves out repeats from before the batch was written down, but no vaccination', () => {
    const tasks = plan([item({}), WEEKLY], '2026-12-15');
    expect(tasks.map((t) => [t.itemKey, t.day])).toEqual([
      ['GUMBORO', 10],
      ['WEIGHING', 14],
      ['WEIGHING', 21],
      ['WEIGHING', 28],
      ['WEIGHING', 35],
      ['WEIGHING', 42],
    ]);
  });

  it.each([0, -7])('does not run for ever with a step of %i', (repeatEveryDays) => {
    expect(plan([item({ repeatEveryDays })])).toHaveLength(1);
  });
});

describe('movesOf (FR-HLT-05, M-57)', () => {
  const task = (id: string, dueDate: string, over: Partial<OpenTask> = {}): OpenTask => ({
    id,
    kind: 'VACCINATION',
    dueDate,
    dueUntil: null,
    ...over,
  });
  const gumboro = task('gumboro', '2026-12-11', { dueUntil: '2026-12-15' });
  const booster = task('booster', '2026-12-19', { dueUntil: '2026-12-22' });
  const weighing = task('weighing', '2026-12-22', { kind: 'SAMPLING' });
  const earlier = task('earlier', '2026-12-06');
  const open = [earlier, gumboro, booster, weighing];

  it('puts the later vaccinations off by as many days', () => {
    expect(movesOf(gumboro, open, day('2026-12-13'))).toEqual([
      { id: 'gumboro', from: '2026-12-11', to: '2026-12-13', dueUntil: '2026-12-15' },
      { id: 'booster', from: '2026-12-19', to: '2026-12-21', dueUntil: '2026-12-24' },
    ]);
  });

  it('drops the last suitable day when the new date is after it', () => {
    expect(movesOf(gumboro, [gumboro], day('2026-12-16'))).toMatchObject([{ dueUntil: null }]);
    expect(movesOf(gumboro, [gumboro], day('2026-12-15'))).toMatchObject([{ dueUntil: '2026-12-15' }]);
  });

  it('moves nothing else when a task comes forward or is no vaccination', () => {
    expect(movesOf(gumboro, open, day('2026-12-10')).map((m) => m.id)).toEqual(['gumboro']);
    expect(
      movesOf(weighing, [weighing, task('w2', '2026-12-29', { kind: 'SAMPLING' })], day('2026-12-24')),
    ).toEqual([{ id: 'weighing', from: '2026-12-22', to: '2026-12-24', dueUntil: null }]);
  });

  it('moves nothing to the same day', () => {
    expect(movesOf(gumboro, open, day('2026-12-11'))).toEqual([]);
  });
});

describe('assertNewDueDate', () => {
  const issueOf = (to: string): unknown => {
    try {
      assertNewDueDate(day(to), day('2026-12-28'));
      return null;
    } catch (e) {
      return (e as DomainError).details?.[0]?.['issue'];
    }
  };
  it.each([
    ['2026-12-27', 'inPast'],
    ['2026-12-28', null],
    ['2027-12-28', null],
    ['2027-12-29', 'tooLate'],
  ])('%s: %s', (to, issue) => {
    expect(issueOf(to)).toBe(issue);
  });
});
