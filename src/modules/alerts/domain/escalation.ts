import { type AlertSeverity, type AlertStatus } from '@prisma/client';

/** Nobody has reacted to a critical alert for this long: owners and managers are told (FR-ALT-05). */
export const ESCALATE_AFTER_MS = 2 * 60 * 60 * 1000;
/** Clocks differ a little; a job that comes this early is not sent away. */
const TOLERANCE_MS = 60 * 1000;

interface Watched {
  readonly severity: AlertSeverity;
  readonly status: AlertStatus;
  readonly acknowledgedAt: Date | null;
  readonly escalatedAt: Date | null;
}

/** Whether nobody has taken care of it yet. Putting it off is not taking care of it. */
export const isUnattended = (a: Watched): boolean =>
  a.severity === 'CRITICAL' && a.status !== 'RESOLVED' && a.acknowledgedAt === null && a.escalatedAt === null;

/** A snooze starts the wait again when it is over. */
export function shouldEscalate(
  a: Watched & { readonly firstSeenAt: Date; readonly snoozedUntil: Date | null },
  now: Date,
): boolean {
  const since = Math.max(a.firstSeenAt.getTime(), a.snoozedUntil?.getTime() ?? 0);
  return isUnattended(a) && now.getTime() >= since + ESCALATE_AFTER_MS - TOLERANCE_MS;
}
