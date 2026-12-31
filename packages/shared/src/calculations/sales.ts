import { type LocalDate } from '../dates/local-date';
import { type PricingUnit, type ProductType } from '../enums/domain';
import { type Decimal, type DecimalInput, toDecimal } from '../money/decimal';
import { KG_PER_MAUND } from './units';

/** Products that are animals of the batch: a sale takes them out of the population. */
export const ANIMAL_PRODUCTS: readonly ProductType[] = Object.freeze(['LIVE_BIRD', 'LIVE_FISH', 'SPENT_HEN']);

/** Products a withdrawal period applies to (BR-04: birds, fish and eggs). */
export const WITHDRAWAL_PRODUCTS: readonly ProductType[] = Object.freeze([...ANIMAL_PRODUCTS, 'EGG']);

/** What a price is multiplied by: the weight, or the number of pieces. */
export const PRICED_BY: Readonly<Record<PricingUnit, 'WEIGHT' | 'COUNT'>> = Object.freeze({
  PER_KG: 'WEIGHT',
  PER_MAUND: 'WEIGHT',
  PER_PIECE: 'COUNT',
  PER_DOZEN: 'COUNT',
  PER_HUNDRED: 'COUNT',
});

/** kg or pieces in one pricing unit. */
const SIZE: Readonly<Record<PricingUnit, DecimalInput>> = {
  PER_KG: 1,
  PER_MAUND: KG_PER_MAUND,
  PER_PIECE: 1,
  PER_DOZEN: 12,
  PER_HUNDRED: 100,
};

/**
 * The amount of a sale before deductions (FR-SAL-04), by the settlement weight or the number of pieces. Null
 * when the measure the price needs is missing. Full precision: round at the boundary.
 */
export function saleGross(sale: {
  readonly pricingUnit: PricingUnit;
  readonly unitPrice: DecimalInput;
  readonly settlementWeightKg: DecimalInput | null;
  readonly qtyUnits: number | null;
}): Decimal | null {
  const measure = PRICED_BY[sale.pricingUnit] === 'WEIGHT' ? sale.settlementWeightKg : sale.qtyUnits;
  if (measure === null) return null;
  return toDecimal(measure).times(toDecimal(sale.unitPrice)).dividedBy(toDecimal(SIZE[sale.pricingUnit]));
}

/** How long money is owed (W-41): 0–30, 31–60 and more than 60 days after the sale. */
export interface DueAging {
  readonly days0To30: Decimal;
  readonly days31To60: Decimal;
  readonly over60: Decimal;
}

export function dueAging(
  dues: readonly { readonly date: LocalDate; readonly due: DecimalInput }[],
  today: LocalDate,
): DueAging {
  const between = (from: number, to: number): Decimal =>
    dues.reduce((total, { date, due }) => {
      const days = date.daysUntil(today);
      return days >= from && days <= to ? total.plus(toDecimal(due)) : total;
    }, toDecimal(0));
  return {
    days0To30: between(-Infinity, 30),
    days31To60: between(31, 60),
    over60: between(61, Infinity),
  };
}
