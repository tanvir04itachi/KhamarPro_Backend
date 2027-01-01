import { LocalDate } from '../../../shared/money';
import { cashBook, cashPeriod } from '../domain/cash-book';

const day = (text: string) => LocalDate.parse(text);

describe('cashPeriod', () => {
  const today = day('2026-12-28');
  it('is today, one day, or up to 31 days', () => {
    const text = (date?: string, from?: string) => {
      const p = cashPeriod(today, date, from);
      return `${p.from.toString()} ${p.to.toString()}`;
    };
    expect(text()).toBe('2026-12-28 2026-12-28');
    expect(text('2026-12-10')).toBe('2026-12-10 2026-12-10');
    expect(text(undefined, '2026-11-28')).toBe('2026-11-28 2026-12-28');
  });

  it.each([
    ['2026-12-29', undefined, 'inFuture'],
    ['2026-12-10', '2026-12-11', 'afterEnd'],
    ['2026-12-28', '2026-11-27', 'tooLong'],
  ])('%s from %s: %s', (date, from, issue) => {
    expect(() => cashPeriod(today, date, from)).toThrow(
      expect.objectContaining({ details: [expect.objectContaining({ issue })] }),
    );
  });
});

describe('cashBook', () => {
  const before = new Map([
    ['CASH', '30000.00'],
    ['BKASH', '2500.00'],
  ]);
  const flows = [
    { date: '2026-12-10', method: 'CASH', amount: '100000.00', id: 1 },
    { date: '2026-12-10', method: 'BKASH', amount: '-20000.00', id: 2 },
    { date: '2026-12-12', method: 'NAGAD', amount: '-0.50', id: 3 },
  ];

  it('runs the balance from line to line, per day and account (W-46)', () => {
    const book = cashBook(before, flows, null);
    expect(book).toMatchObject({
      opening: '32500.00',
      received: '100000.00',
      spent: '20000.50',
      closing: '112499.50',
    });
    expect(book.lines.map((l) => [l.id, l.balanceAfter])).toEqual([
      [1, '132500.00'],
      [2, '112500.00'],
      [3, '112499.50'],
    ]);
    expect(book.days).toEqual([
      {
        date: '2026-12-10',
        opening: '32500.00',
        received: '100000.00',
        spent: '20000.00',
        closing: '112500.00',
      },
      { date: '2026-12-12', opening: '112500.00', received: '0.00', spent: '0.50', closing: '112499.50' },
    ]);
    expect(book.accounts).toEqual([
      { method: 'BKASH', opening: '2500.00', received: '0.00', spent: '20000.00', closing: '-17500.00' },
      { method: 'CASH', opening: '30000.00', received: '100000.00', spent: '0.00', closing: '130000.00' },
      { method: 'NAGAD', opening: '0.00', received: '0.00', spent: '0.50', closing: '-0.50' },
    ]);
  });

  it('shows one account, and still the balances of all', () => {
    const book = cashBook(before, flows, 'BKASH');
    expect(book).toMatchObject({ opening: '2500.00', closing: '-17500.00', lines: [{ id: 2 }] });
    expect(book.accounts).toHaveLength(3);
  });

  it('is empty without money', () => {
    expect(cashBook(new Map(), [], null)).toEqual({
      opening: '0.00',
      received: '0.00',
      spent: '0.00',
      closing: '0.00',
      accounts: [],
      days: [],
      lines: [],
    });
  });
});
