import { type UnitStatus } from '@khamarpro/shared';

/**
 * Unit status changes (FR-FRM-05). Wireframe W-10 gives the cycle: empty → preparing → active →
 * cleaning → resting. Farmers skip steps and correct mistakes, so the idle statuses change freely among
 * themselves; only ACTIVE is guarded: it starts from an empty or prepared unit, and it does not go back
 * to preparing without the cycle ending first.
 */
const IDLE: readonly UnitStatus[] = ['EMPTY', 'PREPARING', 'CLEANING', 'RESTING', 'MAINTENANCE'];

export function nextStatuses(from: UnitStatus): readonly UnitStatus[] {
  if (from === 'ACTIVE') return IDLE.filter((s) => s !== 'PREPARING');
  const idle = IDLE.filter((s) => s !== from);
  return from === 'EMPTY' || from === 'PREPARING' ? [...idle, 'ACTIVE'] : idle;
}

export function canChangeStatus(from: UnitStatus, to: UnitStatus): boolean {
  return nextStatuses(from).includes(to);
}

/** Leaving ACTIVE ends a cycle, which dates `lastCycleEnd`. */
export function endsCycle(from: UnitStatus, to: UnitStatus): boolean {
  return from === 'ACTIVE' && to !== 'ACTIVE';
}
