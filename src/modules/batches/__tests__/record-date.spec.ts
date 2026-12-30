import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { assertRecordDate, backdateWindowDays, writtenOn } from '../domain/record-date';

const detailsOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.details;
    throw e;
  }
  return null;
};

describe('writtenOn', () => {
  const now = new Date('2026-12-27T19:00:00Z'); // 28 December in Dhaka
  it.each([
    [null, '2026-12-28'],
    ['2026-12-24T17:59:00Z', '2026-12-24'],
    ['2026-12-24T18:00:00Z', '2026-12-25'],
    ['2026-12-27T19:00:01Z', '2026-12-28'], // a clock ahead
    ['2026-12-13T18:59:59Z', '2026-12-28'], // longer than a phone may be offline
  ])('%s is the day %s', (written, day) => {
    expect(writtenOn(written === null ? null : new Date(written), now).toString()).toBe(day);
  });
});

describe('record days (BR-05)', () => {
  it('takes days from placement to the last day', () => {
    const [first, last] = [LocalDate.parse('2026-12-10'), LocalDate.parse('2026-12-28')];
    expect(detailsOf(() => assertRecordDate(first, first, last))).toBeNull();
    expect(detailsOf(() => assertRecordDate(last, first, last))).toBeNull();
    expect(detailsOf(() => assertRecordDate(first.addDays(-1), first, last))).toMatchObject([
      { issue: 'beforePlacement' },
    ]);
    expect(detailsOf(() => assertRecordDate(last.addDays(1), first, last))).toMatchObject([
      { issue: 'tooLate' },
    ]);
  });

  it.each([
    [{ backdateWindowDays: 0 }, 0],
    [{ backdateWindowDays: 7 }, 7],
    [{ backdateWindowDays: -1 }, 3],
    [{ backdateWindowDays: '7' }, 3],
    [null, 3],
  ])('reads backdateWindowDays from %j', (settings, days) => {
    expect(backdateWindowDays(settings)).toBe(days);
  });
});
