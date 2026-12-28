import { type AreaUnit } from '../enums/domain';
import { type Decimal, type DecimalInput, toDecimal } from '../money/decimal';

/** Decimals (shotok) in one bigha when the tenant has not set its regional value (DomainModel §5.10). */
export const DEFAULT_BIGHA_DECIMALS = 33;

/** Square metres in one unit (DomainModel §5.10, SRS Appendix D). A bigha is regional, so it is not here. */
const SQM_PER_UNIT: Readonly<Record<Exclude<AreaUnit, 'BIGHA'>, string>> = {
  DECIMAL: '40.4686',
  SQFT: '0.092903',
  SQM: '1',
  HECTARE: '10000',
};

/**
 * Normalises a land or floor area to square metres (FR-FRM-03). Full precision: round at the boundary
 * (NUMERIC(14,3)). `bighaDecimals` is the regional size of a bigha.
 */
export function areaToSqm(
  value: DecimalInput,
  unit: AreaUnit,
  bighaDecimals: DecimalInput = DEFAULT_BIGHA_DECIMALS,
): Decimal {
  const area = toDecimal(value);
  if (area.isNegative()) throw new RangeError('Area cannot be negative');
  if (unit !== 'BIGHA') return area.times(SQM_PER_UNIT[unit]);
  const decimals = toDecimal(bighaDecimals);
  if (decimals.lessThanOrEqualTo(0)) throw new RangeError('A bigha must be more than 0 decimals');
  return area.times(decimals).times(SQM_PER_UNIT.DECIMAL);
}
