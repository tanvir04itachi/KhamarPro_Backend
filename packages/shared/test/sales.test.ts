import { describe, expect, it } from 'vitest';

import { type DueAging, dueAging, LocalDate, PricingUnit, saleGross, toFixedString } from '../src';

describe('saleGross (FR-SAL-04)', () => {
  const sale = { unitPrice: '135.00', settlementWeightKg: '1920.000', qtyUnits: 960 };
  it.each([
    ['PER_KG', '259200.00'], // AC-02
    ['PER_MAUND', '6944.56'],
    ['PER_PIECE', '129600.00'],
    ['PER_DOZEN', '10800.00'],
    ['PER_HUNDRED', '1296.00'],
  ] as const)('%s', (pricingUnit, gross) => {
    const amount = saleGross({ ...sale, pricingUnit });
    expect(amount && toFixedString(amount, 2)).toBe(gross);
  });

  it('needs the measure of the price', () => {
    for (const pricingUnit of Object.values(PricingUnit)) {
      expect(saleGross({ ...sale, pricingUnit, settlementWeightKg: null, qtyUnits: null })).toBeNull();
    }
    expect(saleGross({ ...sale, pricingUnit: 'PER_KG', qtyUnits: null })).not.toBeNull();
    expect(saleGross({ ...sale, pricingUnit: 'PER_PIECE', settlementWeightKg: null })).not.toBeNull();
  });
});

describe('dueAging (W-41)', () => {
  it('counts the days since the sale', () => {
    const today = LocalDate.parse('2026-12-31');
    const due = (days: number, amount: string) => ({ date: today.addDays(-days), due: amount });
    const aging = dueAging([due(0, '1'), due(30, '2'), due(31, '4'), due(60, '8'), due(61, '16')], today);
    const texts = (a: DueAging) => [a.days0To30, a.days31To60, a.over60].map((d) => d.toFixed());
    expect(texts(aging)).toEqual(['3', '12', '16']);
    expect(texts(dueAging([], today))).toEqual(['0', '0', '0']);
  });
});
