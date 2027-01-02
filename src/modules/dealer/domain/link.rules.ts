import { type DealerLinkStatus } from '@khamarpro/shared';

import { DomainError } from '../../../shared/errors/domain-error';
import { type EntryType } from './ledger.rules';

const DAY_MS = 24 * 60 * 60 * 1000;

export const daySince = (now: Date): Date => new Date(now.getTime() - DAY_MS);

/** A farmer is asked at most once a day, unless they shared before and stopped. */
export function assertMayAskAgain(
  link: { readonly status: DealerLinkStatus; readonly smsSentAt: Date },
  now: Date,
): void {
  const freeAt = link.smsSentAt.getTime() + DAY_MS;
  if (link.status !== 'REVOKED' && freeAt > now.getTime()) {
    throw new DomainError('RATE_LIMITED', [
      { issue: 'oncePerDay', retryAfterSec: Math.ceil((freeAt - now.getTime()) / 1000) },
    ]);
  }
}

/**
 * There is an account from the first time the farm agrees. When it stops sharing, what is owed can still be
 * settled, but the dealer cannot add to the debt (AC-17).
 */
export function assertMayRecord(
  link: { readonly status: DealerLinkStatus; readonly linkedAt: Date | null },
  entry: { readonly type: EntryType; readonly amount: string },
): void {
  if (!link.linkedAt) throw new DomainError('CONSENT_REQUIRED', [{ field: 'linkId', issue: 'notLinked' }]);
  const addsDebt =
    entry.type === 'CREDIT_SUPPLY' || (entry.type === 'ADJUSTMENT' && !entry.amount.startsWith('-'));
  if (link.status !== 'ACTIVE' && addsDebt) {
    throw new DomainError('CONSENT_REVOKED', [{ field: 'type', issue: 'onlySettle' }]);
  }
}

const shortened = (name: string): string => (name.length > 40 ? `${name.slice(0, 39)}…` : name);

/** Bangla first, English after. A farmer with an account answers in the app, another one signs up first. */
export function linkSms(dealerName: string, webAppUrl: string, registered: boolean): string {
  const name = shortened(dealerName);
  const url = `${webAppUrl.replace(/\/+$/, '')}${registered ? '/settings/sharing' : '/login'}`;
  return registered
    ? `খামারপ্রো: ${name} আপনার খামারের তথ্য দেখার অনুমতি চায়। কী দেখাবেন আপনি ঠিক করবেন: ${url} KhamarPro: ${name} asks to link with your farm.`
    : `খামারপ্রো: ${name} আপনাকে খামারপ্রোতে যুক্ত হতে বলেছে। এই নম্বর দিয়ে অ্যাকাউন্ট খুলুন: ${url} KhamarPro: ${name} invited you. Sign up with this number.`;
}
