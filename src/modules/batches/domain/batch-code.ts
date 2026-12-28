import { type LocalDate } from '../../../shared/money';

/** `BR-2612-`: the first letters of the species code and the month of placement (DatabaseSchema §6). */
export function batchCodePrefix(speciesCode: string, startDate: LocalDate): string {
  const letters = speciesCode
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 2)
    .toUpperCase();
  const yymm = startDate.toString().slice(2, 7).replace('-', '');
  return `${letters}-${yymm}-`;
}

/** `BR-2612-01`; the number grows past two digits when a month needs it. */
export function batchCode(prefix: string, sequence: number): string {
  return `${prefix}${String(sequence).padStart(2, '0')}`;
}
