import { type AlertSeverity, type AlertType } from '@prisma/client';
import { capabilitiesFor } from '@khamarpro/shared';

import { type NoticeReason } from '../../../jobs/queue-names';
import { type AlertNotice, maySee } from '../../alerts';
import { type DirectoryEntry } from '../../identity';
import { type ChannelChoice } from './preferences';

/** A push reaches a person who used the app this recently (BackgroundJobsAndIntegrations §4). */
const REACHABLE_MS = 7 * 24 * 60 * 60 * 1000;

type Subject = Pick<AlertNotice, 'type' | 'severity' | 'farmId' | 'unitId'>;

/**
 * Who is told: those who may work on the alert. A vet looks after many farms and hears of critical ones
 * only. When nobody has reacted, it goes to the owner and the managers (FR-ALT-05).
 */
export function isRecipient(
  { member }: Pick<DirectoryEntry, 'member'>,
  alert: Subject,
  reason: NoticeReason,
): boolean {
  const capabilities = capabilitiesFor(member.role, { canViewFinance: member.canViewFinance });
  if (!capabilities.has('alert.handle')) return false;
  if (!maySee({ farmAccess: member.farmAccess, capabilities }, alert)) return false;
  if (reason === 'ESCALATED') return member.role === 'OWNER' || member.role === 'MANAGER';
  return member.role !== 'VET' || alert.severity === 'CRITICAL';
}

/** An SMS costs money: for critical alerts, and as a stand-in for a push that reaches nobody. */
const mayUseSms = (
  { type, severity }: { type: AlertType; severity: AlertSeverity },
  pushed: boolean,
): boolean => severity === 'CRITICAL' || (!pushed && (severity === 'WARNING' || type === 'VACCINATION_DUE'));

/** The channels besides the list in the app, which has everything. `lastSeenAt`: of the devices with push. */
export function channelsFor(
  alert: Pick<Subject, 'type' | 'severity'>,
  wanted: ChannelChoice,
  lastSeenAt: readonly Date[],
  smsEnabled: boolean,
  now: Date,
): ('PUSH' | 'SMS')[] {
  const push = wanted.push && lastSeenAt.length > 0;
  const pushed = push && lastSeenAt.some((at) => now.getTime() - at.getTime() <= REACHABLE_MS);
  const sms = smsEnabled && wanted.sms && mayUseSms(alert, pushed);
  return [...(push ? (['PUSH'] as const) : []), ...(sms ? (['SMS'] as const) : [])];
}
