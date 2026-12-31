import { type QtyUnit } from '../enums/domain';
import { type Decimal, type DecimalInput, toDecimal } from '../money/decimal';

/** Units in which stock is kept (DatabaseSchema §9). */
export type StockUnit = 'KG' | 'L' | 'PIECE' | 'DOSE';

/** 1 maund in kg (SRS Appendix D). */
export const KG_PER_MAUND = '37.3242';

/** DomainModel §5.10, SRS Appendix D. A bag and a vial have the size of the item, so they are not here. */
const FACTORS: Readonly<Record<StockUnit, Partial<Record<QtyUnit, string>>>> = {
  KG: { KG: '1', G: '0.001', MAUND: KG_PER_MAUND, SEER: '0.9331' },
  L: { LITRE: '1', ML: '0.001' },
  PIECE: { PIECE: '1', DOZEN: '12', HALI: '4', TRAY: '30' },
  DOSE: { DOSE: '1' },
};

/** The unit that stands for one pack of an item: a bag of so many kg, a vial of so many doses. */
export const PACK_UNITS: Readonly<Partial<Record<StockUnit, QtyUnit>>> = { KG: 'BAG', DOSE: 'VIAL' };

/**
 * A quantity as it was bought, in the unit the stock is kept in. Null when the unit does not fit the item,
 * or when it is a pack and the item has no pack size. Full precision: round at the boundary.
 */
export function toStockUnit(
  qty: DecimalInput,
  unit: QtyUnit,
  stockUnit: StockUnit,
  packSize?: DecimalInput | null,
): Decimal | null {
  const factor = unit === PACK_UNITS[stockUnit] ? packSize : FACTORS[stockUnit][unit];
  return factor === undefined || factor === null ? null : toDecimal(qty).times(toDecimal(factor));
}
