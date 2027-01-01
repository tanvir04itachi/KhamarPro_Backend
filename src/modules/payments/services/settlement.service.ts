import { Injectable } from '@nestjs/common';
import { type PaymentMethod } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toDecimal, toFixedString } from '../../../shared/money';
import { type Part, spread } from '../domain/allocation';
import { DIRECTION_OF, type Party } from '../domain/party';
import { LedgerRepository } from '../repositories/ledger.repository';
import { type Account, type PaymentRow, PaymentsRepository } from '../repositories/payments.repository';

export interface Cancellation {
  readonly cancelledAt: Date;
  readonly cancelledBy: string;
  readonly cancelReason: string;
}

/** Money that changed hands together with the sale or the purchase. */
export interface PaidWith {
  readonly amount: string;
  readonly method: PaymentMethod;
  readonly reference: string | null;
}

/** A sale or a purchase that was just written, with nothing paid yet. */
export interface NewDebt extends Account {
  readonly debtId: string;
  readonly amount: string;
  readonly date: string;
  readonly createdBy: string;
  readonly createdAt: Date;
}

/**
 * Which payment settles which sale or purchase. One farm is one cash box: its money settles its own debts.
 * Every method runs in the caller's transaction, after `lockParty`.
 */
@Injectable()
export class SettlementService {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly ledger: LedgerRepository,
  ) {}

  /** False: there is no such buyer or supplier. */
  lockParty(tx: TxClient, tenantId: string, type: Party, id: string): Promise<boolean> {
    return this.ledger.lockParty(tx, tenantId, type, id);
  }

  /** The payment written down with a sale or a purchase. */
  madeWith(tx: TxClient, tenantId: string, type: Party, debtId: string): Promise<PaymentRow | null> {
    return this.payments.madeWith(tx, tenantId, type, debtId);
  }

  async allocate(
    tx: TxClient,
    payment: { readonly tenantId: string; readonly id: string; readonly partyType: Party },
    parts: readonly Part[],
    now: Date,
  ): Promise<void> {
    const { tenantId, id: paymentId, partyType } = payment;
    for (const [i, part] of parts.entries()) {
      // A millisecond apart, so that they sort by id in the order in which they were settled.
      const row = { ...part, id: uuid7(now.getTime() + i), tenantId, paymentId, createdAt: now };
      await this.payments.addPart(tx, partyType, row);
    }
  }

  /** The money that came with it goes first, then what was paid in advance, the oldest payment first. */
  async settleNew(tx: TxClient, debt: NewDebt, paidWith: PaidWith | null): Promise<void> {
    const { tenantId, partyType, partyId, farmId, debtId, createdBy, createdAt } = debt;
    if (paidWith) {
      const id = uuid7(createdAt.getTime());
      const data = {
        ...paidWith,
        partyType,
        partyId,
        farmId,
        debtId,
        direction: DIRECTION_OF[partyType],
        paidOn: debt.date,
      };
      await this.payments.create(tx, { id, tenantId, data, createdBy, createdAt });
      const parts = [{ debtId, amount: paidWith.amount }];
      await this.allocate(tx, { tenantId, id, partyType }, parts, createdAt);
    }
    const due = toFixedString(toDecimal(debt.amount).minus(toDecimal(paidWith?.amount ?? 0)), 2);
    const advances = await this.payments.advances(tx, debt);
    const used = spread(
      due,
      advances.map((a) => ({ debtId: a.paymentId, due: a.unallocated })),
    );
    for (const { debtId: id, amount } of used) {
      if (id) await this.allocate(tx, { tenantId, id, partyType }, [{ debtId, amount }], createdAt);
    }
  }

  /**
   * Before a sale or a purchase is cancelled: the payment written down with it is cancelled too. What other
   * payments put into it is an advance again.
   */
  async release(
    tx: TxClient,
    debt: { readonly tenantId: string; readonly partyType: Party; readonly debtId: string },
    by: Cancellation,
  ): Promise<void> {
    const { tenantId, partyType, debtId } = debt;
    const own = await this.payments.madeWith(tx, tenantId, partyType, debtId);
    if (own && !own.cancelledAt) await this.cancelPayment(tx, tenantId, own, by);
    for (const { paymentId, amount } of await this.payments.partsOfDebt(tx, tenantId, partyType, debtId)) {
      const back = [{ debtId, amount: `-${amount}` }];
      await this.allocate(tx, { tenantId, id: paymentId, partyType }, back, by.cancelledAt);
    }
  }

  /** What it settled is owed again. */
  async cancelPayment(tx: TxClient, tenantId: string, payment: PaymentRow, by: Cancellation): Promise<void> {
    const { partyType } = payment.data;
    const back = payment.parts.map((p) => ({ ...p, amount: `-${p.amount}` }));
    await this.allocate(tx, { tenantId, id: payment.id, partyType }, back, by.cancelledAt);
    await this.payments.cancel(tx, payment.id, by);
  }
}
