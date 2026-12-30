import { describe, expect, it } from 'vitest';

import { toStockUnit } from '../src';

describe('toStockUnit (DomainModel §5.10)', () => {
  it.each([
    ['50', 'BAG', 'KG', '25', '1250'],
    ['500', 'G', 'KG', null, '0.5'],
    ['1', 'MAUND', 'KG', null, '37.3242'],
    ['2', 'SEER', 'KG', null, '1.8662'],
    ['250', 'ML', 'L', null, '0.25'],
    ['2', 'TRAY', 'PIECE', null, '60'],
    ['3', 'HALI', 'PIECE', null, '12'],
    ['2', 'DOZEN', 'PIECE', null, '24'],
    ['3', 'VIAL', 'DOSE', '1000', '3000'],
  ] as const)('%s %s in %s', (qty, unit, stock, pack, expected) => {
    expect(toStockUnit(qty, unit, stock, pack)?.toFixed()).toBe(expected);
  });

  it('is null for a unit that does not fit and for a pack without a size', () => {
    expect(toStockUnit('1', 'LITRE', 'KG')).toBeNull();
    expect(toStockUnit('1', 'BAG', 'PIECE', '25')).toBeNull();
    expect(toStockUnit('1', 'BAG', 'KG')).toBeNull();
    expect(toStockUnit('1', 'SCOOP', 'KG', '25')).toBeNull();
  });
});
