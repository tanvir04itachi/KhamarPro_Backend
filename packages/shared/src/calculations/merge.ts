export interface AdditiveEntry {
  /** Device (or source entry) that recorded the value. */
  readonly device: string;
  readonly mortality: number;
}

export interface AdditiveMerge {
  readonly dailyMortality: number;
  /** True when more than one device contributed, so a person should review the day (FR-SYN-05). */
  readonly conflictFlag: boolean;
}

/**
 * Daily mortality entries for the same batch and date from several devices ADD (DomainModel INV-13,
 * SyncProtocol §6, TV-06). The aggregate is flagged when two or more devices contributed.
 */
export function mergeDailyMortality(entries: readonly AdditiveEntry[]): AdditiveMerge {
  let total = 0;
  const devices = new Set<string>();
  for (const e of entries) {
    if (!Number.isSafeInteger(e.mortality) || e.mortality < 0) {
      throw new RangeError('mortality must be a whole number ≥ 0');
    }
    total += e.mortality;
    devices.add(e.device);
  }
  return { dailyMortality: total, conflictFlag: devices.size > 1 };
}
