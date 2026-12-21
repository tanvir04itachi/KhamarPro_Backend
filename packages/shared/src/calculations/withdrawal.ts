import { type LocalDate } from '../dates/local-date';

function days(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a whole number ≥ 0`);
  return value;
}

/** withdrawalUntil = treatment date + treatment duration days + withdrawal days (APIEndpoint §14.1). */
export function withdrawalUntil(
  treatmentDate: LocalDate,
  durationDays: number,
  withdrawalDays: number,
): LocalDate {
  return treatmentDate.addDays(days('durationDays', durationDays) + days('withdrawalDays', withdrawalDays));
}

export interface WithdrawalStatus {
  /** The sale date falls inside the withdrawal period (up to and including `withdrawalUntil`). */
  readonly inPeriod: boolean;
  /** BR-04/BR-12: blocked only when the product's withdrawal data is expert-approved. */
  readonly blocked: boolean;
  /** FR-HLT-18: unverified product inside the period → allowed only after the user confirms with a vet. */
  readonly needsVetConfirmation: boolean;
}

/**
 * Withdrawal check for a sale (TV-05). The period is treated as inclusive of `withdrawalUntil`,
 * the cautious reading for food safety.
 */
export function withdrawalStatus(input: {
  readonly withdrawalUntil: LocalDate;
  readonly verified: boolean;
  readonly saleDate: LocalDate;
}): WithdrawalStatus {
  const inPeriod = !input.saleDate.isAfter(input.withdrawalUntil);
  return {
    inPeriod,
    blocked: inPeriod && input.verified,
    needsVetConfirmation: inPeriod && !input.verified,
  };
}
