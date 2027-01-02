import { DomainError } from '../../../shared/errors/domain-error';
import { type EntryRow } from '../repositories/dealer-ledger.repository';

/**
 * Both sides write down a buy-back, and it must count once. So the second one says which line of the other
 * side it is about: an id, or null for other animals. Left out while there is such a line, it is asked for.
 */
export async function buybackChoice(
  field: string,
  chosen: string | null | undefined,
  lines: {
    candidates(): Promise<readonly EntryRow[]>;
    find(id: string): Promise<EntryRow | null>;
    fits(entry: EntryRow): boolean;
  },
): Promise<EntryRow | null> {
  if (chosen === null) return null;
  if (chosen === undefined) {
    const entries = await lines.candidates();
    if (entries.length === 0) return null;
    throw new DomainError('VALIDATION_FAILED', [
      {
        field,
        issue: 'buybackRecorded',
        // Without the amounts: not everybody who records a sale may see money.
        entries: entries.map(({ id, data }) => ({
          id,
          entryDate: data.entryDate,
          batchId: data.batchId,
          qtyUnits: data.buyback?.qtyUnits ?? null,
          weightKg: data.buyback?.weightKg ?? null,
        })),
      },
    ]);
  }
  const entry = await lines.find(chosen);
  if (!entry || entry.data.type !== 'BUYBACK' || !lines.fits(entry)) {
    throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notFound' }]);
  }
  if (entry.reversedById) throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'reversed' }]);
  return entry;
}
