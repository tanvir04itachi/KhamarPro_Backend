import { describe, expect, it } from 'vitest';

import { feedLineKg, lateEntry, LocalDate } from '../src';

describe('feedLineKg (FR-DLY-03)', () => {
  it.each([
    [{ qty: '2.5', qtyUnit: 'BAG', kgPerUnit: '25' }, '62.500'],
    [{ qty: '1', qtyUnit: 'BAG', kgPerUnit: '50' }, '50.000'],
    [{ qty: '4', qtyUnit: 'SCOOP', kgPerUnit: '1.25' }, '5.000'],
    [{ qty: '750', qtyUnit: 'G' }, '0.750'],
    [{ qty: '12.5', qtyUnit: 'KG' }, '12.500'],
  ] as const)('%j is %s kg', (line, kg) => {
    expect(feedLineKg(line).toFixed(3)).toBe(kg);
  });

  it('does not guess the size of a bag', () => {
    expect(() => feedLineKg({ qty: '1', qtyUnit: 'BAG' })).toThrow(RangeError);
  });
});

describe('lateEntry (FR-DLY-07, BR-05)', () => {
  const written = LocalDate.parse('2026-12-10');
  it.each([
    [0, false, false],
    [1, true, false],
    [3, true, false],
    [4, true, true],
  ])('%i days back', (days, isLate, needsApproval) => {
    expect(lateEntry(written.addDays(-days), written)).toEqual({ isLate, needsApproval });
  });

  it('uses the window of the tenant', () => {
    expect(lateEntry(written.addDays(-1), written, 0).needsApproval).toBe(true);
  });
});
