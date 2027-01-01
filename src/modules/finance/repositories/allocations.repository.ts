import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { fromColumn, toColumn } from '../../payments';
import { type Share } from '../domain/allocation';
import { type ExpenseData } from '../domain/expense.rules';

/** What is shared: an expense, or the fuel of a power cut. */
export type Source = 'expenseId' | 'powerOutageId';

export interface SharedExpense {
  readonly id: string;
  readonly farmId: string;
  readonly unitId: string | null;
  readonly amount: string;
  readonly allocationRule: ExpenseData['allocationRule'];
  readonly periodFrom: string;
  readonly periodTo: string;
  /** Nobody carries a cancelled one. */
  readonly cancelled: boolean;
}

export interface NamedShare {
  readonly batchId: string;
  readonly batchCode: string;
  readonly batchName: string | null;
  readonly amount: string;
}

const TENANT_OPEN = ['ACTIVE', 'DELETION_PENDING'];

/** expense_allocation access. Runs in the caller's RLS context. */
@Injectable()
export class AllocationsRepository {
  /** Two jobs of one farm would write the same shares. */
  async lockFarm(db: TxClient, farmId: string): Promise<void> {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`expense:${farmId}`}, 0))`;
  }

  async sharedExpenses(db: TxClient, where: Prisma.ExpenseWhereInput): Promise<SharedExpense[]> {
    const rows = await db.expense.findMany({
      where: { ...where, allocationRule: { not: 'DIRECT' } },
      orderBy: { id: 'asc' },
    });
    return rows.flatMap((e) =>
      e.periodFrom && e.periodTo
        ? [
            {
              id: e.id,
              farmId: e.farmId,
              unitId: e.unitId,
              amount: e.amount.toFixed(2),
              allocationRule: e.allocationRule,
              periodFrom: fromColumn(e.periodFrom),
              periodTo: fromColumn(e.periodTo),
              cancelled: e.cancelledAt !== null,
            },
          ]
        : [],
    );
  }

  /** What may be shared with a batch that stood there on these days, and what was shared with it before. */
  touching(
    tenantId: string,
    farmId: string,
    batchId: string,
    from: string,
    to: string,
  ): Prisma.ExpenseWhereInput {
    const during = { periodFrom: { lte: toColumn(to) }, periodTo: { gte: toColumn(from) } };
    return { tenantId, farmId, OR: [{ cancelledAt: null, ...during }, { shares: { some: { batchId } } }] };
  }

  /** The farm and days of a batch, also of a deleted one. */
  async daysOfBatch(
    db: TxClient,
    tenantId: string,
    batchId: string,
  ): Promise<{ readonly farmId: string; readonly from: LocalDate; readonly to: LocalDate | null } | null> {
    const b = await db.batch.findFirst({
      where: { tenantId, id: batchId },
      select: { farmId: true, startDate: true, closedAt: true },
    });
    return (
      b && {
        farmId: b.farmId,
        from: LocalDate.parse(fromColumn(b.startDate)),
        to: b.closedAt && dhakaDate(b.closedAt),
      }
    );
  }

  async outagesSharedWith(db: TxClient, tenantId: string, batchId: string): Promise<string[]> {
    const rows = await db.expenseAllocation.findMany({
      where: { tenantId, batchId, powerOutageId: { not: null } },
      select: { powerOutageId: true },
    });
    return rows.flatMap((r) => (r.powerOutageId ? [r.powerOutageId] : []));
  }

  async named(
    db: TxClient,
    tenantId: string,
    expenseIds: readonly string[],
  ): Promise<Map<string, NamedShare[]>> {
    const rows = await db.expenseAllocation.findMany({
      where: { tenantId, expenseId: { in: [...expenseIds] } },
      include: { batch: { select: { code: true, name: true } } },
      orderBy: [{ amount: 'desc' }, { batchId: 'asc' }],
    });
    const byExpense = new Map<string, NamedShare[]>();
    for (const { expenseId, batchId, batch, amount } of rows) {
      if (!expenseId) continue;
      const share = { batchId, batchCode: batch.code, batchName: batch.name, amount: amount.toFixed(2) };
      byExpense.set(expenseId, [...(byExpense.get(expenseId) ?? []), share]);
    }
    return byExpense;
  }

  /**
   * Makes the stored shares of these costs equal to the wanted ones, and writes only what differs. Returns
   * the batches whose cost changed.
   */
  async replace(
    db: TxClient,
    tenantId: string,
    source: Source,
    wanted: ReadonlyMap<string, readonly Share[]>,
    now: Date,
  ): Promise<Set<string>> {
    const stored = await db.expenseAllocation.findMany({
      where: { tenantId, [source]: { in: [...wanted.keys()] } },
    });
    const changed = new Set<string>();
    const fresh: Prisma.ExpenseAllocationCreateManyInput[] = [];
    const kept = new Set<string>();
    for (const [id, shares] of wanted) {
      for (const { batchId, amount, weight } of shares) {
        const old = stored.find((s) => s[source] === id && s.batchId === batchId);
        if (!old) {
          fresh.push({ id: uuid7(now.getTime()), tenantId, [source]: id, batchId, amount, weight });
          changed.add(batchId);
          continue;
        }
        kept.add(old.id);
        if (old.amount.equals(amount) && old.weight.equals(weight)) continue;
        await db.expenseAllocation.update({ where: { id: old.id }, data: { amount, weight } });
        if (!old.amount.equals(amount)) changed.add(batchId);
      }
    }
    const gone = stored.filter((s) => !kept.has(s.id));
    if (gone.length > 0) {
      await db.expenseAllocation.deleteMany({ where: { tenantId, id: { in: gone.map((s) => s.id) } } });
      for (const s of gone) changed.add(s.batchId);
    }
    if (fresh.length > 0) await db.expenseAllocation.createMany({ data: fresh });
    return changed;
  }

  /** Farms with a shared cost whose period still ran on `since`. */
  async farmsSharing(db: TxClient, tenantId: string, since: string): Promise<string[]> {
    const rows = await db.expense.findMany({
      where: { tenantId, cancelledAt: null, periodTo: { gte: toColumn(since) } },
      distinct: ['farmId'],
      select: { farmId: true },
      orderBy: { farmId: 'asc' },
    });
    return rows.map((r) => r.farmId);
  }

  /** Tenants that work, page by page. */
  async tenantIds(db: TxClient, afterId: string, limit: number): Promise<string[]> {
    const rows = await db.tenant.findMany({
      where: { id: { gt: afterId }, status: { in: TENANT_OPEN } },
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((t) => t.id);
  }
}
