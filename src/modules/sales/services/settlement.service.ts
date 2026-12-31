import { Injectable } from '@nestjs/common';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { type Part, spread } from '../domain/allocation';
import { type PaymentRow, PaymentsRepository } from '../repositories/payments.repository';
import { SalesRepository } from '../repositories/sales.repository';

export interface Cancellation {
  readonly cancelledAt: Date;
  readonly cancelledBy: string;
  readonly cancelReason: string;
}

/**
 * Which payment settles which sale. One farm is one cash box: money paid to it settles its sales. Every
 * method runs in the caller's transaction, after the lock of the buyer.
 */
@Injectable()
export class SettlementService {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly sales: SalesRepository,
  ) {}

  async allocate(
    tx: TxClient,
    tenantId: string,
    paymentId: string,
    parts: readonly Part[],
    now: Date,
  ): Promise<void> {
    for (const part of parts) {
      const row = { ...part, id: uuid7(now.getTime()), tenantId, paymentId, createdAt: now };
      await this.payments.addPart(tx, row);
    }
  }

  /** A new sale is settled by what the buyer paid in advance, the oldest payment first. */
  async useAdvances(
    tx: TxClient,
    sale: {
      readonly tenantId: string;
      readonly saleId: string;
      readonly buyerId: string;
      readonly farmId: string;
      readonly due: string;
    },
    now: Date,
  ): Promise<void> {
    const { tenantId, saleId, buyerId, farmId } = sale;
    const advances = await this.payments.advances(tx, tenantId, buyerId, farmId);
    const amounts = spread(
      sale.due,
      advances.map((a) => ({ saleId: a.paymentId, due: a.unallocated })),
    );
    for (const { saleId: paymentId, amount } of amounts) {
      if (paymentId) await this.allocate(tx, tenantId, paymentId, [{ saleId, amount }], now);
    }
  }

  /**
   * The payment received together with the sale is cancelled too, as it was written down with it. What
   * other payments put into it is an advance again.
   */
  async cancelSale(tx: TxClient, tenantId: string, saleId: string, by: Cancellation): Promise<void> {
    const received = await this.payments.ofSale(tx, tenantId, saleId);
    if (received && !received.cancelledAt) await this.cancelPayment(tx, tenantId, received, by);
    for (const { paymentId, amount } of await this.payments.partsOfSale(tx, tenantId, saleId)) {
      await this.allocate(tx, tenantId, paymentId, [{ saleId, amount: `-${amount}` }], by.cancelledAt);
    }
    await this.sales.cancel(tx, saleId, by);
  }

  /** What it settled is owed again. */
  async cancelPayment(tx: TxClient, tenantId: string, payment: PaymentRow, by: Cancellation): Promise<void> {
    const back = payment.parts.map((p) => ({ ...p, amount: `-${p.amount}` }));
    await this.allocate(tx, tenantId, payment.id, back, by.cancelledAt);
    await this.payments.cancel(tx, payment.id, by);
  }
}
