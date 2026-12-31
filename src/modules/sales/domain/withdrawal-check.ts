import { DomainError } from '../../../shared/errors/domain-error';
import { type WithdrawalOverview } from '../../health';

/** How the withdrawal periods of the batch were dealt with; saved with the sale. */
export interface WithdrawalDecision {
  readonly withdrawalOverrideReason: string | null;
  readonly withdrawalOverrideBy: string | null;
  readonly withdrawalBlockedUntil: string | null;
  readonly withdrawalUnverifiedConfirmed: boolean;
}

export const NOT_CONCERNED: WithdrawalDecision = {
  withdrawalOverrideReason: null,
  withdrawalOverrideBy: null,
  withdrawalBlockedUntil: null,
  withdrawalUnverifiedConfirmed: false,
};

/**
 * BR-04: approved data blocks the sale unless the owner gives a reason (AC-06). Medicines without approved
 * data do not block, but the seller has to confirm to have asked a vet (AC-24). An override or a
 * confirmation nobody needed is not kept.
 */
export function decideWithdrawal(
  status: WithdrawalOverview,
  seller: {
    readonly userId: string;
    readonly mayOverride: boolean;
    readonly overrideReason: string | null;
    readonly confirmed: boolean;
  },
): WithdrawalDecision {
  const { blockedUntil, needsVetConfirmation } = status;
  const reason = blockedUntil === null ? null : seller.overrideReason;
  if (blockedUntil !== null && reason === null) {
    throw new DomainError('WITHDRAWAL_PERIOD_ACTIVE', [
      { field: 'saleDate', issue: 'withdrawal', blockedUntil, products: approvedNames(status) },
    ]);
  }
  if (reason !== null && !seller.mayOverride) {
    const capability = 'sale.override_withdrawal';
    throw new DomainError('FORBIDDEN_ROLE', [
      { field: 'withdrawalOverride', issue: 'capability', capability },
    ]);
  }
  if (needsVetConfirmation && !seller.confirmed) {
    const products = status.products.filter((p) => p.withdrawalVerified === false);
    throw new DomainError('VALIDATION_FAILED', [
      {
        field: 'withdrawalUnverifiedConfirmed',
        issue: 'required',
        products: [...new Set(products.map((p) => p.productName))],
      },
    ]);
  }
  return {
    withdrawalOverrideReason: reason,
    withdrawalOverrideBy: reason === null ? null : seller.userId,
    withdrawalBlockedUntil: blockedUntil,
    withdrawalUnverifiedConfirmed: needsVetConfirmation,
  };
}

const approvedNames = (status: WithdrawalOverview): string[] => [
  ...new Set(status.products.filter((p) => p.withdrawalVerified === true).map((p) => p.productName)),
];
