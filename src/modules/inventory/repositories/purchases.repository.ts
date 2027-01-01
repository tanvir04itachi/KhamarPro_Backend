import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type LineStock, type PurchaseData } from '../domain/purchase.rules';

const WITH_LINES = {
  supplier: { select: { name: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: { item: { select: { name: true, unit: true } }, lot: { select: { unitCost: true } } },
  },
} as const satisfies Prisma.PurchaseInclude;

type PurchaseRecord = Prisma.PurchaseGetPayload<{ include: typeof WITH_LINES }>;

export interface PurchaseRow {
  readonly id: string;
  readonly data: PurchaseData;
  readonly supplierName: string;
  /** In the order of `data.lines`. */
  readonly lines: readonly {
    readonly id: string;
    readonly itemName: string;
    readonly unit: PurchaseRecord['lines'][number]['item']['unit'];
    readonly qtyBase: string;
    readonly landedUnitCost: string | null;
  }[];
  readonly cancelledAt: Date | null;
  readonly cancelledBy: string | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdAt: Date;
}

export const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const fromColumn = (date: Date): string => date.toISOString().slice(0, 10);

const toRow = (p: PurchaseRecord): PurchaseRow => ({
  id: p.id,
  data: {
    farmId: p.farmId,
    supplierId: p.supplierId,
    purchaseDate: fromColumn(p.purchaseDate),
    lines: p.lines.map((l) => ({
      itemId: l.itemId,
      qty: l.qty.toFixed(3),
      qtyUnit: l.qtyUnit,
      unitPrice: l.unitPrice.toFixed(2),
      cashUnitPrice: l.cashUnitPrice?.toFixed(2) ?? null,
      lineTotal: l.lineTotal.toFixed(2),
      batchNo: l.batchNo,
      expiryDate: l.expiryDate && fromColumn(l.expiryDate),
    })),
    discount: p.discount.toFixed(2),
    transportCost: p.transportCost.toFixed(2),
    total: p.total.toFixed(2),
    paid: p.paid.toFixed(2),
    due: p.due.toFixed(2),
    dueDate: p.dueDate && fromColumn(p.dueDate),
    paymentStatus: p.paymentStatus,
    paymentMethod: p.paymentMethod,
    notes: p.notes,
  },
  supplierName: p.supplier.name,
  lines: p.lines.map((l) => ({
    id: l.id,
    itemName: l.item.name,
    unit: l.item.unit,
    qtyBase: l.qtyBase.toFixed(3),
    landedUnitCost: l.lot?.unitCost.toFixed(6) ?? null,
  })),
  cancelledAt: p.cancelledAt,
  cancelledBy: p.cancelledBy,
  cancelReason: p.cancelReason,
  version: p.version,
  createdAt: p.createdAt,
});

export interface DayRange {
  readonly from: string | undefined;
  readonly to: string | undefined;
}

export const betweenDays = ({ from, to }: DayRange): { gte?: Date; lte?: Date } => ({
  ...(from === undefined ? {} : { gte: toColumn(from) }),
  ...(to === undefined ? {} : { lte: toColumn(to) }),
});

/** The day and id of a cursor for `ORDER BY <day> DESC, id DESC`. The cursor is client input. */
export function dayOf(after: CursorPosition): { readonly day: Date; readonly id: string } {
  if (typeof after.key !== 'string' || !LocalDate.tryParse(after.key) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { day: toColumn(after.key), id: after.id };
}

/** purchase and purchase_line access. Runs in the caller's RLS context. */
@Injectable()
export class PurchasesRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<PurchaseRow | null> {
    const p = await db.purchase.findFirst({ where: { tenantId, id }, include: WITH_LINES });
    return p && toRow(p);
  }

  async cancel(
    db: TxClient,
    id: string,
    by: { readonly cancelledAt: Date; readonly cancelledBy: string; readonly cancelReason: string },
  ): Promise<void> {
    await db.purchase.update({ where: { id }, data: { ...by, paid: 0, due: 0 } });
  }

  /** The bill with its lines; `lineIds` and `stock` are in the order of `data.lines`. */
  async create(
    db: TxClient,
    purchase: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: PurchaseData;
      readonly lineIds: readonly string[];
      readonly stock: readonly LineStock[];
    },
  ): Promise<void> {
    const { data, lineIds, stock, ...row } = purchase;
    const { lines, purchaseDate, dueDate, ...values } = data;
    await db.purchase.create({
      data: {
        ...row,
        ...values,
        purchaseDate: toColumn(purchaseDate),
        dueDate: dueDate && toColumn(dueDate),
      },
    });
    await db.purchaseLine.createMany({
      data: lines.map(({ expiryDate, ...line }, i) => ({
        ...line,
        id: lineIds[i] ?? '',
        tenantId: row.tenantId,
        purchaseId: row.id,
        lineNo: i + 1,
        qtyBase: stock[i]?.qtyBase ?? '0',
        expiryDate: expiryDate && toColumn(expiryDate),
      })),
    });
  }

  /** Newest day first; `farmIds` null = every farm of the tenant. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: DayRange & {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly supplierId: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<PurchaseRow[]> {
    const { tenantId, farmIds, supplierId } = filter;
    const last = after && dayOf(after);
    const rows = await db.purchase.findMany({
      where: {
        AND: [
          {
            tenantId,
            purchaseDate: betweenDays(filter),
            ...(farmIds ? { farmId: { in: [...farmIds] } } : {}),
            ...(supplierId ? { supplierId } : {}),
          },
          last
            ? {
                OR: [{ purchaseDate: { lt: last.day } }, { purchaseDate: last.day, id: { lt: last.id } }],
              }
            : {},
        ],
      },
      orderBy: [{ purchaseDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_LINES,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly purchase: PurchaseRow }[]> {
    const rows = await db.purchase.findMany({
      where: { ...inFeedRange(range), ...(farmIds ? { farmId: { in: [...farmIds] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_LINES,
    });
    return rows.map((p) => ({ seq: p.syncSeq, purchase: toRow(p) }));
  }
}
