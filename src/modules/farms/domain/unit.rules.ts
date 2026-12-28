import { type AreaUnit, areaToSqm, DEFAULT_BIGHA_DECIMALS, type UnitType } from '@khamarpro/shared';

import { DomainError } from '../../../shared/errors/domain-error';
import { toDecimal, toFixedString } from '../../../shared/money';

/** Largest area_sqm that NUMERIC(14,3) holds. */
const MAX_SQM = '99999999999.999';

/** tenant.settings.bighaDecimals (DatabaseSchema §2): a positive number or decimal string, else 33. */
export function bighaDecimalsOf(settings: unknown): string {
  if (settings !== null && typeof settings === 'object' && 'bighaDecimals' in settings) {
    const text = String(settings.bighaDecimals);
    if (/^\d{1,4}(\.\d{1,3})?$/.test(text) && toDecimal(text).greaterThan(0)) return text;
  }
  return String(DEFAULT_BIGHA_DECIMALS);
}

/** Area in m² for storage (FR-FRM-03): 3 decimals, half-up. */
export function normalisedArea(
  area: { readonly value: string; readonly unit: AreaUnit },
  bighaDecimals: string,
): string {
  const sqm = toFixedString(areaToSqm(area.value, area.unit, bighaDecimals), 3);
  if (toDecimal(sqm).isZero())
    throw new DomainError('VALIDATION_FAILED', [{ field: 'area.value', issue: 'min' }]);
  if (toDecimal(sqm).greaterThan(MAX_SQM))
    throw new DomainError('VALIDATION_FAILED', [{ field: 'area.value', issue: 'max' }]);
  return sqm;
}

/** A shed is defined by its birds (M-10, FR-FRM-04); a pond may be defined by its area alone (W-10). */
export function assertCapacity(type: UnitType, capacity: number | null): void {
  if (type === 'SHED' && capacity === null) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'capacity', issue: 'requiredForShed' }]);
  }
}
