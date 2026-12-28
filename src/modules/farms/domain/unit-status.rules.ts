import { type UnitStatus } from '@khamarpro/shared';

/**
 * Unit status changes (FR-FRM-05). Wireframe W-10 gives the cycle: empty → preparing → active →
 * cleaning → resting. Farmers skip steps and correct mistakes, so the idle statuses change freely among
 * themselves. ACTIVE stands for a running batch: creating a batch sets it and closing the last one ends
 * it (B14), so nobody sets or leaves it by hand.
 */
const IDLE: readonly UnitStatus[] = ['EMPTY', 'PREPARING', 'CLEANING', 'RESTING', 'MAINTENANCE'];

/** The statuses a member may set by hand. */
export function nextStatuses(from: UnitStatus): readonly UnitStatus[] {
  return from === 'ACTIVE' ? [] : IDLE.filter((s) => s !== from);
}

export function canChangeStatus(from: UnitStatus, to: UnitStatus): boolean {
  return nextStatuses(from).includes(to);
}

/** A cycle starts in an empty or prepared unit; ACTIVE is a unit that takes several batches. */
export function canStartCycle(status: UnitStatus): boolean {
  return status === 'EMPTY' || status === 'PREPARING' || status === 'ACTIVE';
}
