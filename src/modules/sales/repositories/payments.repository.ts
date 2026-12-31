import { Injectable } from '@nestjs/common';
import { type PaymentDirection, type PaymentMethod, type PaymentParty, type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type OpenDebt, type Part } from '../domain/allocation';
import { betweenDays, dayOf, fromColumn, toColumn } from '../domain/keyset';

export interface PaymentData {
  readonly farmId: string;
  readonly partyType: PaymentParty;
  readonly buyerId: string | null;
  readonly direction: PaymentDirection;
  readonly amount: string;
  readonly method: PaymentMethod;
  readonly reference: string | null;
  readonly paidOn: string;
  readonly saleId: string | null;
}

const WITH_PARTS = {
  buyer: { select: { name: true } },
  allocations: { orderBy: { id: 'asc' } },
} satisfies Prisma.PaymentInclude;
type PaymentRecord = Prisma.PaymentGetPayload<{ include: typeof WITH_PARTS }>;

export interface PaymentRow {
  readonly id: string;
  readonly data: PaymentData;
  readonly partyName: string | null;
  readonly unallocated: string;
  /** What it settles now. */
  readonly parts: readonly Part[];
  /** What it settled when it was written down. */
  readonly firstParts: readonly Part[];
  readonly cancelledAt: Date | null;
  readonly cancelledBy: string | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: Date;
}

function toRow(p: PaymentRecord): PaymentRow {
  const settled = new Map<string | null, Prisma.Decimal>();
  for (const { saleId, amount } of p.allocations) {
    settled.set(saleId, settled.get(saleId)?.plus(amount) ?? amount);
  }
  return {
    id: p.id,
    data: {
      farmId: p.farmId,
      partyType: p.partyType,
      buyerId: p.buyerId,
      direction: p.direction,
      amount: p.amount.toFixed(2),
      method: p.method,
      reference: p.reference,
      paidOn: fromColumn(p.paidOn),
      saleId: p.saleId,
    },
    partyName: p.buyer?.name ?? null,
    unallocated: p.unallocated.toFixed(2),
    parts: [...settled]
      .filter(([, amount]) => !amount.isZero())
      .map(([saleId, amount]) => ({ saleId, amount: amount.toFixed(2) })),
    firstParts: p.allocations
      .filter((a) => a.createdAt.getTime() === p.createdAt.getTime() && a.amount.isPositive())
      .map((a) => ({ saleId: a.saleId, amount: a.amount.toFixed(2) })),
    cancelledAt: p.cancelledAt,
    cancelledBy: p.cancelledBy,
    cancelReason: p.cancelReason,
    version: p.version,
    createdBy: p.createdBy,
    createdAt: p.createdAt,
  };
}

/** payment and payment_allocation access. Runs in the caller's RLS context. */
@Injectable()
export class PaymentsRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<PaymentRow | null> {
    const p = await db.payment.findFirst({ where: { tenantId, id }, include: WITH_PARTS });
    return p && toRow(p);
  }

  /** The payment received together with a sale. */
  async ofSale(db: TxClient, tenantId: string, saleId: string): Promise<PaymentRow | null> {
    const p = await db.payment.findFirst({ where: { tenantId, saleId }, include: WITH_PARTS });
    return p && toRow(p);
  }

  /** All of it is an advance until it is allocated. */
  async create(
    db: TxClient,
    payment: {
      readonly id: string;
      readonly tenantId: string;
      readonly data: PaymentData;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { data, ...row } = payment;
    await db.payment.create({
      data: { ...row, ...data, paidOn: toColumn(data.paidOn), unallocated: data.amount },
    });
  }

  async cancel(
    db: TxClient,
    id: string,
    by: { readonly cancelledAt: Date; readonly cancelledBy: string; readonly cancelReason: string },
  ): Promise<void> {
    await db.payment.update({ where: { id }, data: { ...by, unallocated: '0' } });
  }

  async addPart(
    db: TxClient,
    part: Part & {
      readonly id: string;
      readonly tenantId: string;
      readonly paymentId: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { paymentId, saleId, amount } = part;
    await db.paymentAllocation.create({ data: { ...part, targetType: saleId ? 'SALE' : 'OPENING' } });
    await db.payment.update({ where: { id: paymentId }, data: { unallocated: { decrement: amount } } });
    if (saleId) {
      const data = { paid: { increment: amount }, due: { decrement: amount } };
      await db.sale.update({ where: { id: saleId }, data });
    }
  }

  /** What the payments put into a sale. */
  async partsOfSale(
    db: TxClient,
    tenantId: string,
    saleId: string,
  ): Promise<{ readonly paymentId: string; readonly amount: string }[]> {
    const sums = await db.paymentAllocation.groupBy({
      by: ['paymentId'],
      where: { tenantId, saleId },
      _sum: { amount: true },
      orderBy: { paymentId: 'asc' },
    });
    return sums.flatMap(({ paymentId, _sum }) =>
      _sum.amount && !_sum.amount.isZero() ? [{ paymentId, amount: _sum.amount.toFixed(2) }] : [],
    );
  }

  /** Sales of one farm the buyer owes money for, the oldest first. */
  async openSales(db: TxClient, tenantId: string, buyerId: string, farmId: string): Promise<OpenDebt[]> {
    const rows = await db.sale.findMany({
      where: { tenantId, buyerId, farmId, due: { gt: 0 } },
      orderBy: [{ saleDate: 'asc' }, { id: 'asc' }],
      select: { id: true, due: true },
    });
    return rows.map((s) => ({ saleId: s.id, due: s.due.toFixed(2) }));
  }

  /** Payments of the buyer to one farm that are not used up, the oldest first. */
  async advances(
    db: TxClient,
    tenantId: string,
    buyerId: string,
    farmId: string,
  ): Promise<{ readonly paymentId: string; readonly unallocated: string }[]> {
    const rows = await db.payment.findMany({
      where: { tenantId, buyerId, farmId, unallocated: { gt: 0 } },
      orderBy: [{ paidOn: 'asc' }, { id: 'asc' }],
      select: { id: true, unallocated: true },
    });
    return rows.map((p) => ({ paymentId: p.id, unallocated: p.unallocated.toFixed(2) }));
  }

  /** Newest day first; `farmIds` null = every farm of the tenant. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly buyerId: string | undefined;
      readonly from: string | undefined;
      readonly to: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<PaymentRow[]> {
    const { tenantId, farmIds, buyerId, from, to } = filter;
    const last = after && dayOf(after);
    const rows = await db.payment.findMany({
      where: {
        AND: [
          {
            tenantId,
            paidOn: betweenDays(from, to),
            ...(farmIds ? { farmId: { in: [...farmIds] } } : {}),
            ...(buyerId ? { buyerId } : {}),
          },
          last ? { OR: [{ paidOn: { lt: last.day } }, { paidOn: last.day, id: { lt: last.id } }] } : {},
        ],
      },
      orderBy: [{ paidOn: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_PARTS,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly payment: PaymentRow }[]> {
    const rows = await db.payment.findMany({
      where: { ...inFeedRange(range), ...(farmIds ? { farmId: { in: [...farmIds] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_PARTS,
    });
    return rows.map((p) => ({ seq: p.syncSeq, payment: toRow(p) }));
  }
}
