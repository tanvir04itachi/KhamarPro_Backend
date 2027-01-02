import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { type Text } from '../../../common/i18n/format';
import { type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { betweenDays, dayOf, fromColumn, toColumn } from '../../payments';
import { type SaleData } from '../domain/sale.rules';
import { type WithdrawalDecision } from '../domain/withdrawal-check';

const WITH_LINES = {
  deductions: { orderBy: { lineNo: 'asc' } },
  buyer: { select: { name: true } },
  batch: { select: { unitId: true } },
} satisfies Prisma.SaleInclude;
type SaleRecord = Prisma.SaleGetPayload<{ include: typeof WITH_LINES }>;

export interface SaleRow {
  readonly id: string;
  readonly farmId: string;
  readonly unitId: string;
  readonly batchId: string;
  readonly buyerName: string;
  readonly data: SaleData;
  /** The line of the dealer's account behind a DEALER_BUYBACK. */
  readonly dealerEntryId: string | null;
  readonly paid: string;
  readonly due: string;
  readonly withdrawal: WithdrawalDecision;
  readonly cancelledAt: Date | null;
  readonly cancelledBy: string | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: Date;
}

const toRow = (s: SaleRecord): SaleRow => ({
  id: s.id,
  farmId: s.farmId,
  unitId: s.batch.unitId,
  batchId: s.batchId,
  buyerName: s.buyer.name,
  data: {
    buyerId: s.buyerId,
    saleDate: fromColumn(s.saleDate),
    productType: s.productType,
    isFinal: s.isFinal,
    qtyUnits: s.qtyUnits,
    farmWeightKg: s.farmWeightKg?.toFixed(3) ?? null,
    buyerWeightKg: s.buyerWeightKg?.toFixed(3) ?? null,
    settlementWeightKg: s.settlementWeightKg?.toFixed(3) ?? null,
    pricingUnit: s.pricingUnit,
    unitPrice: s.unitPrice.toFixed(2),
    grossAmount: s.grossAmount.toFixed(2),
    deductionTotal: s.deductionTotal.toFixed(2),
    netAmount: s.netAmount.toFixed(2),
    channel: s.channel,
    dealerLinkId: s.dealerLinkId,
    vehicleNo: s.vehicleNo,
    deductions: s.deductions.map((d) => ({ type: d.type, amount: d.amount.toFixed(2) })),
  },
  dealerEntryId: s.dealerEntryId,
  paid: s.paid.toFixed(2),
  due: s.due.toFixed(2),
  withdrawal: {
    withdrawalOverrideReason: s.withdrawalOverrideReason,
    withdrawalOverrideBy: s.withdrawalOverrideBy,
    withdrawalBlockedUntil: s.withdrawalBlockedUntil && fromColumn(s.withdrawalBlockedUntil),
    withdrawalUnverifiedConfirmed: s.withdrawalUnverifiedConfirmed,
  },
  cancelledAt: s.cancelledAt,
  cancelledBy: s.cancelledBy,
  cancelReason: s.cancelReason,
  version: s.version,
  createdBy: s.createdBy,
  createdAt: s.createdAt,
});

export interface MemoDetails {
  readonly mobile: string | null;
  readonly address: string | null;
  readonly batchCode: string;
  readonly species: Text;
}

export interface NewSale {
  readonly id: string;
  readonly tenantId: string;
  readonly farmId: string;
  readonly batchId: string;
  readonly data: SaleData;
  readonly dealerEntryId: string | null;
  readonly withdrawal: WithdrawalDecision;
  readonly clientCreatedAt: Date | null;
  readonly createdBy: string;
  readonly createdAt: Date;
}

/** sale and sale_deduction access. Runs in the caller's RLS context. */
@Injectable()
export class SalesRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<SaleRow | null> {
    const s = await db.sale.findFirst({ where: { tenantId, id }, include: WITH_LINES });
    return s && toRow(s);
  }

  /** What the memo says besides the sale itself. */
  async memoDetails(db: TxClient, tenantId: string, id: string): Promise<MemoDetails | null> {
    const s = await db.sale.findFirst({
      where: { tenantId, id },
      select: {
        buyer: { select: { mobile: true, address: true } },
        batch: { select: { code: true, species: { select: { nameBn: true, nameEn: true } } } },
      },
    });
    return (
      s && {
        ...s.buyer,
        batchCode: s.batch.code,
        species: { bn: s.batch.species.nameBn, en: s.batch.species.nameEn },
      }
    );
  }

  /** Nothing is paid yet; SettlementService does that. */
  async create(db: TxClient, sale: NewSale, deductionIds: readonly string[]): Promise<void> {
    const { data, withdrawal, ...row } = sale;
    const { deductions, saleDate, ...values } = data;
    const { withdrawalBlockedUntil, ...decision } = withdrawal;
    await db.sale.create({
      data: {
        ...row,
        ...values,
        ...decision,
        saleDate: toColumn(saleDate),
        withdrawalBlockedUntil: withdrawalBlockedUntil && toColumn(withdrawalBlockedUntil),
        paid: '0',
        due: data.netAmount,
      },
    });
    if (deductions.length === 0) return;
    await db.saleDeduction.createMany({
      data: deductions.map((d, i) => ({
        ...d,
        id: deductionIds[i] ?? '',
        tenantId: row.tenantId,
        saleId: row.id,
        lineNo: i + 1,
      })),
    });
  }

  /** After its payments were released: nothing is owed for a cancelled sale. */
  async cancel(
    db: TxClient,
    id: string,
    by: { readonly cancelledAt: Date; readonly cancelledBy: string; readonly cancelReason: string },
  ): Promise<void> {
    await db.sale.update({ where: { id }, data: { ...by, paid: '0', due: '0' } });
  }

  /** Newest day first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly inScope: Prisma.BatchWhereInput;
      readonly batchId: string | undefined;
      readonly buyerId: string | undefined;
      readonly from: string | undefined;
      readonly to: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<SaleRow[]> {
    const { tenantId, inScope, batchId, buyerId, from, to } = filter;
    const last = after && dayOf(after);
    const rows = await db.sale.findMany({
      where: {
        AND: [
          {
            tenantId,
            batch: inScope,
            saleDate: betweenDays(from, to),
            ...(batchId ? { batchId } : {}),
            ...(buyerId ? { buyerId } : {}),
          },
          last ? { OR: [{ saleDate: { lt: last.day } }, { saleDate: last.day, id: { lt: last.id } }] } : {},
        ],
      },
      orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_LINES,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    batch: Prisma.BatchWhereInput,
  ): Promise<{ readonly seq: bigint; readonly sale: SaleRow }[]> {
    const rows = await db.sale.findMany({
      where: { ...inFeedRange(range), batch },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_LINES,
    });
    return rows.map((s) => ({ seq: s.syncSeq, sale: toRow(s) }));
  }
}
