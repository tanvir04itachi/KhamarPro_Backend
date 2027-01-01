import { Injectable } from '@nestjs/common';
import { type PaymentDirection, type PaymentMethod, type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type OpenDebt, type Part } from '../domain/allocation';
import { betweenDays, dayOf, fromColumn, toColumn } from '../domain/keyset';
import { type Party } from '../domain/party';

export interface PaymentData {
  readonly farmId: string;
  readonly partyType: Party;
  readonly partyId: string;
  readonly direction: PaymentDirection;
  readonly amount: string;
  readonly method: PaymentMethod;
  readonly reference: string | null;
  readonly paidOn: string;
  /** The sale or purchase it was written down with. */
  readonly debtId: string | null;
}

/** One buyer or supplier, and the farm whose cash it is. */
export interface Account {
  readonly tenantId: string;
  readonly partyType: Party;
  readonly partyId: string;
  readonly farmId: string;
}

const partyColumn = (type: Party, id: string) => (type === 'BUYER' ? { buyerId: id } : { supplierId: id });
const debtColumn = (type: Party, id: string) => (type === 'BUYER' ? { saleId: id } : { purchaseId: id });

const WITH_PARTS = {
  buyer: { select: { name: true } },
  supplier: { select: { name: true } },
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
  for (const { saleId, purchaseId, amount } of p.allocations) {
    const debtId = saleId ?? purchaseId;
    settled.set(debtId, settled.get(debtId)?.plus(amount) ?? amount);
  }
  const partyId = p.buyerId ?? p.supplierId;
  if (partyId === null) throw new Error('A payment without a buyer or a supplier');
  return {
    id: p.id,
    data: {
      farmId: p.farmId,
      partyType: p.buyerId ? 'BUYER' : 'SUPPLIER',
      partyId,
      direction: p.direction,
      amount: p.amount.toFixed(2),
      method: p.method,
      reference: p.reference,
      paidOn: fromColumn(p.paidOn),
      debtId: p.saleId ?? p.purchaseId,
    },
    partyName: p.buyer?.name ?? p.supplier?.name ?? null,
    unallocated: p.unallocated.toFixed(2),
    parts: [...settled]
      .filter(([, amount]) => !amount.isZero())
      .map(([debtId, amount]) => ({ debtId, amount: amount.toFixed(2) })),
    firstParts: p.allocations
      .filter((a) => a.createdAt.getTime() === p.createdAt.getTime() && a.amount.isPositive())
      .map((a) => ({ debtId: a.saleId ?? a.purchaseId, amount: a.amount.toFixed(2) })),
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

  /** The payment written down together with a sale or a purchase. */
  async madeWith(db: TxClient, tenantId: string, type: Party, debtId: string): Promise<PaymentRow | null> {
    const where = { tenantId, ...debtColumn(type, debtId) };
    const p = await db.payment.findFirst({ where, include: WITH_PARTS });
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
    const { partyId, debtId, paidOn, ...values } = data;
    await db.payment.create({
      data: {
        ...row,
        ...values,
        ...partyColumn(data.partyType, partyId),
        ...(debtId ? debtColumn(data.partyType, debtId) : {}),
        paidOn: toColumn(paidOn),
        unallocated: data.amount,
      },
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
    type: Party,
    part: Part & {
      readonly id: string;
      readonly tenantId: string;
      readonly paymentId: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { debtId, ...row } = part;
    const { paymentId, amount } = row;
    const target = debtId
      ? ({ ...debtColumn(type, debtId), targetType: type === 'BUYER' ? 'SALE' : 'PURCHASE' } as const)
      : ({ targetType: 'OPENING' } as const);
    await db.paymentAllocation.create({ data: { ...row, ...target } });
    await db.payment.update({ where: { id: paymentId }, data: { unallocated: { decrement: amount } } });
    if (!debtId) return;
    if (type === 'BUYER') {
      const data = { paid: { increment: amount }, due: { decrement: amount } };
      await db.sale.update({ where: { id: debtId }, data });
      return;
    }
    await db.$executeRaw`
      UPDATE purchase
         SET paid = paid + ${amount}::numeric, due = due - ${amount}::numeric,
             payment_status = (CASE WHEN due = ${amount}::numeric THEN 'PAID'
                                    WHEN paid = -${amount}::numeric THEN 'CREDIT'
                                    ELSE 'PARTIAL' END)::payment_status
       WHERE tenant_id = ${part.tenantId}::uuid AND id = ${debtId}::uuid`;
  }

  /** What the payments put into a sale or a purchase. */
  async partsOfDebt(
    db: TxClient,
    tenantId: string,
    type: Party,
    debtId: string,
  ): Promise<{ readonly paymentId: string; readonly amount: string }[]> {
    const sums = await db.paymentAllocation.groupBy({
      by: ['paymentId'],
      where: { tenantId, ...debtColumn(type, debtId) },
      _sum: { amount: true },
      orderBy: { paymentId: 'asc' },
    });
    return sums.flatMap(({ paymentId, _sum }) =>
      _sum.amount && !_sum.amount.isZero() ? [{ paymentId, amount: _sum.amount.toFixed(2) }] : [],
    );
  }

  /** Sales or purchases of one farm that are not paid yet, the oldest first. */
  async openDebts(db: TxClient, { tenantId, partyType, partyId, farmId }: Account): Promise<OpenDebt[]> {
    const select = { id: true, due: true } as const;
    const open = { tenantId, farmId, due: { gt: 0 } };
    const rows =
      partyType === 'BUYER'
        ? await db.sale.findMany({
            where: { ...open, buyerId: partyId },
            orderBy: [{ saleDate: 'asc' }, { id: 'asc' }],
            select,
          })
        : await db.purchase.findMany({
            where: { ...open, supplierId: partyId },
            orderBy: [{ purchaseDate: 'asc' }, { id: 'asc' }],
            select,
          });
    return rows.map((d) => ({ debtId: d.id, due: d.due.toFixed(2) }));
  }

  /** Payments on this account that are not used up, the oldest first. */
  async advances(
    db: TxClient,
    { tenantId, partyType, partyId, farmId }: Account,
  ): Promise<{ readonly paymentId: string; readonly unallocated: string }[]> {
    const rows = await db.payment.findMany({
      where: { tenantId, farmId, ...partyColumn(partyType, partyId), unallocated: { gt: 0 } },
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
      readonly supplierId: string | undefined;
      readonly from: string | undefined;
      readonly to: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<PaymentRow[]> {
    const { tenantId, farmIds, buyerId, supplierId, from, to } = filter;
    const last = after && dayOf(after);
    const rows = await db.payment.findMany({
      where: {
        AND: [
          {
            tenantId,
            paidOn: betweenDays(from, to),
            ...(farmIds ? { farmId: { in: [...farmIds] } } : {}),
            ...(buyerId ? { buyerId } : {}),
            ...(supplierId ? { supplierId } : {}),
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
