import { type AlertStatus, type AlertType } from '@prisma/client';
import { type Capability } from '@khamarpro/shared';

import { canSeeFarm, canSeeUnit, type FarmAccess } from '../../../common/auth';

/** Who may read what an alert is about may read the alert. */
const VIEW: Readonly<Partial<Record<AlertType, Capability>>> = {
  MORTALITY_SPIKE: 'daily.view',
  FEED_DEVIATION: 'daily.view',
  MISSING_ENTRY: 'daily.view',
  FCR_DRIFT: 'sample.view',
  WEIGHT_LAG: 'sample.view',
  SAMPLING_DUE: 'sample.view',
  VACCINATION_DUE: 'health.view',
  VACCINATION_OVERDUE: 'health.view',
  LOW_STOCK: 'stock.view',
  EXPIRY: 'stock.view',
  NOTIFIABLE_DISEASE: 'disease.view',
  WITHDRAWAL_CONFLICT: 'sale.view',
};

export const visibleTypes = (capabilities: ReadonlySet<Capability>): AlertType[] =>
  (Object.entries(VIEW) as [AlertType, Capability][])
    .filter(([, capability]) => capabilities.has(capability))
    .map(([type]) => type);

/** The same rule as `visible` of the repository, for one alert and any member. `unitId` null: a whole farm. */
export const maySee = (
  who: { readonly farmAccess: FarmAccess; readonly capabilities: ReadonlySet<Capability> },
  alert: { readonly type: AlertType; readonly farmId: string; readonly unitId: string | null },
): boolean =>
  visibleTypes(who.capabilities).includes(alert.type) &&
  canSeeFarm(who.farmAccess, alert.farmId) &&
  (alert.unitId === null || canSeeUnit(who.farmAccess, alert.farmId, alert.unitId));

/** Shown with the advice "this is no diagnosis; ask a professional" (BR-07). */
export const isAdvisory = (type: AlertType): boolean =>
  type === 'MORTALITY_SPIKE' || type === 'NOTIFIABLE_DISEASE';

/** An alert whose snooze is over is open again. */
export const statusAt = (
  a: { readonly status: AlertStatus; readonly snoozedUntil: Date | null },
  now: Date,
): AlertStatus => (a.status === 'SNOOZED' && a.snoozedUntil && a.snoozedUntil <= now ? 'OPEN' : a.status);

const parts = (occasion: string | null): string[] => (occasion === null ? [] : occasion.split(','));

/** Whether `occasion` holds something that `known` does not. */
export function isNews(occasion: string | null, known: string | null): boolean {
  const old = new Set(parts(known));
  return parts(occasion).some((p) => !old.has(p));
}
