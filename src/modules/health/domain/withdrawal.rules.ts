import { type HealthEventType, type ItemCategory } from '@prisma/client';

import { withdrawalStatus, withdrawalUntil } from '../../../shared/calculations';
import { LocalDate } from '../../../shared/money';

/** As kept with a health record. */
export interface Withdrawal {
  /** Null: not known, never zero. */
  readonly withdrawalDays: number | null;
  /** The last day on which nothing may be sold. */
  readonly withdrawalUntil: string | null;
  /** Approved by an expert (FR-HLT-18); null when no withdrawal applies. */
  readonly withdrawalVerified: boolean | null;
}

export const NO_WITHDRAWAL: Withdrawal = {
  withdrawalDays: null,
  withdrawalUntil: null,
  withdrawalVerified: null,
};

const MEDICINES: ReadonlySet<ItemCategory> = new Set(['MEDICINE', 'VACCINE']);

/**
 * The withdrawal period of what was given (FR-HLT-07). Approved data of the product comes first, then what
 * the farmer read on the label, then data of the product nobody approved. A medicine or vaccine without
 * any is "not known"; so is something that was only named. Other goods, such as vitamins kept as minerals,
 * have a period only when somebody entered one.
 */
export function withdrawalOf(given: {
  readonly eventDate: string;
  readonly durationDays: number | null;
  /** Null: only a name was written down. */
  readonly category: ItemCategory | null;
  readonly labelDays: number | null;
  readonly product: {
    readonly withdrawalDays: number | null;
    readonly withdrawalVerified: boolean;
  } | null;
}): Withdrawal {
  const { product, labelDays, category } = given;
  const verified = product?.withdrawalVerified === true && product.withdrawalDays !== null;
  const days = verified ? product.withdrawalDays : (labelDays ?? product?.withdrawalDays ?? null);
  if (days === null) {
    const unknown = category === null || MEDICINES.has(category);
    return unknown ? { ...NO_WITHDRAWAL, withdrawalVerified: false } : NO_WITHDRAWAL;
  }
  const until = withdrawalUntil(LocalDate.parse(given.eventDate), given.durationDays ?? 0, days);
  return { withdrawalDays: days, withdrawalUntil: until.toString(), withdrawalVerified: verified };
}

export interface GivenProduct extends Withdrawal {
  readonly healthEventId: string;
  readonly type: HealthEventType;
  readonly eventDate: string;
  readonly durationDays: number | null;
  readonly productId: string | null;
  readonly itemId: string | null;
  readonly productName: string;
}

export interface WithdrawalOverview {
  readonly blocked: boolean;
  readonly blockedUntil: string | null;
  readonly needsVetConfirmation: boolean;
  readonly unverifiedUntil: string | null;
  readonly verified: boolean;
  readonly products: readonly GivenProduct[];
}

/**
 * Whether a batch may be sold on `date` (BR-04, BR-12). Only approved data blocks; the rest needs the
 * seller to ask a vet. What was given after that day does not matter, and an unknown period never ends.
 */
export function withdrawalOn(date: LocalDate, given: readonly GivenProduct[]): WithdrawalOverview {
  const products = given.filter((g) => {
    if (g.withdrawalVerified === null || LocalDate.parse(g.eventDate).isAfter(date)) return false;
    if (g.withdrawalUntil === null) return true;
    const until = LocalDate.parse(g.withdrawalUntil);
    return withdrawalStatus({ withdrawalUntil: until, verified: g.withdrawalVerified, saleDate: date })
      .inPeriod;
  });
  const approved = products.filter((g) => g.withdrawalVerified === true);
  const others = products.filter((g) => g.withdrawalVerified === false);
  const lastDay = (some: readonly GivenProduct[]): string | null =>
    some
      .flatMap((g) => g.withdrawalUntil ?? [])
      .sort()
      .at(-1) ?? null;
  return {
    blocked: approved.length > 0,
    blockedUntil: lastDay(approved),
    needsVetConfirmation: others.length > 0,
    unverifiedUntil: others.some((g) => g.withdrawalUntil === null) ? null : lastDay(others),
    verified: others.length === 0,
    products,
  };
}
