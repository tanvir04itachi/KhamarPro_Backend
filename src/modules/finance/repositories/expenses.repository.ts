import { Injectable } from '@nestjs/common';
import { type ExpenseCategory, type Prisma } from '@prisma/client';

import { type TxClient } from '../../../infrastructure/prisma';
import { type SharedRule } from '../../../shared/calculations';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { betweenDays, type Cancellation, dayOf, fromColumn, toColumn } from '../../payments';
import { type FeedRange, inFeedRange } from '../../sync';
import { type ChosenRules, type ExpenseData } from '../domain/expense.rules';

export interface ExpenseRow {
  readonly id: string;
  readonly data: ExpenseData;
  readonly cancelledAt: Date | null;
  readonly cancelledBy: string | null;
  readonly cancelReason: string | null;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: Date;
}

const toRow = (e: Prisma.ExpenseGetPayload<object>): ExpenseRow => ({
  id: e.id,
  data: {
    farmId: e.farmId,
    batchId: e.batchId,
    unitId: e.unitId,
    category: e.category,
    amount: e.amount.toFixed(2),
    expenseDate: fromColumn(e.expenseDate),
    allocationRule: e.allocationRule,
    periodFrom: e.periodFrom && fromColumn(e.periodFrom),
    periodTo: e.periodTo && fromColumn(e.periodTo),
    paymentMethod: e.paymentMethod,
    reference: e.reference,
    notes: e.notes,
  },
  cancelledAt: e.cancelledAt,
  cancelledBy: e.cancelledBy,
  cancelReason: e.cancelReason,
  version: e.version,
  createdBy: e.createdBy,
  createdAt: e.createdAt,
});

/** expense and allocation_rule access. Runs in the caller's RLS context. */
@Injectable()
export class ExpensesRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<ExpenseRow | null> {
    const e = await db.expense.findFirst({ where: { tenantId, id } });
    return e && toRow(e);
  }

  async lock(db: TxClient, tenantId: string, id: string): Promise<void> {
    await db.$queryRaw`
      SELECT 1 FROM expense WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
  }

  async create(
    db: TxClient,
    expense: {
      readonly id: string;
      readonly tenantId: string;
      readonly createdBy: string;
      readonly createdAt: Date;
      readonly data: ExpenseData;
    },
  ): Promise<ExpenseRow> {
    const { data, ...row } = expense;
    const { expenseDate, periodFrom, periodTo, ...values } = data;
    return toRow(
      await db.expense.create({
        data: {
          ...row,
          ...values,
          expenseDate: toColumn(expenseDate),
          periodFrom: periodFrom && toColumn(periodFrom),
          periodTo: periodTo && toColumn(periodTo),
        },
      }),
    );
  }

  async cancel(db: TxClient, id: string, by: Cancellation): Promise<ExpenseRow> {
    return toRow(await db.expense.update({ where: { id }, data: { ...by } }));
  }

  /** Newest day first; `farmIds` null = every farm. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly farmIds: readonly string[] | null;
      readonly batchId: string | undefined;
      readonly category: ExpenseCategory | undefined;
      readonly shared: boolean | undefined;
      readonly from: string | undefined;
      readonly to: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<ExpenseRow[]> {
    const { tenantId, farmIds, batchId, category, shared } = filter;
    const last = after && dayOf(after);
    const rows = await db.expense.findMany({
      where: {
        AND: [
          {
            tenantId,
            expenseDate: betweenDays(filter.from, filter.to),
            ...(farmIds ? { farmId: { in: [...farmIds] } } : {}),
            ...(category ? { category } : {}),
          },
          batchId ? { OR: [{ batchId }, { shares: { some: { batchId } } }] } : {},
          shared === undefined ? {} : { batchId: shared ? null : { not: null } },
          last
            ? { OR: [{ expenseDate: { lt: last.day } }, { expenseDate: last.day, id: { lt: last.id } }] }
            : {},
        ],
      },
      orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    return rows.map(toRow);
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    farmIds: readonly string[] | null,
  ): Promise<{ readonly seq: bigint; readonly expense: ExpenseRow }[]> {
    const rows = await db.expense.findMany({
      where: { ...inFeedRange(range), ...(farmIds ? { farmId: { in: [...farmIds] } } : {}) },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
    });
    return rows.map((e) => ({ seq: e.syncSeq, expense: toRow(e) }));
  }

  async chosenRules(db: TxClient, tenantId: string): Promise<ChosenRules> {
    const rows = await db.allocationRuleSetting.findMany({ where: { tenantId } });
    return new Map(rows.flatMap((r) => (r.rule === 'DIRECT' ? [] : [[r.category, r.rule]])));
  }

  /** Null takes the choice back. */
  async chooseRule(
    db: TxClient,
    choice: {
      readonly tenantId: string;
      readonly category: ExpenseCategory;
      readonly rule: SharedRule | null;
      readonly updatedBy: string;
    },
  ): Promise<void> {
    const { tenantId, category, rule, updatedBy } = choice;
    if (rule === null) {
      await db.allocationRuleSetting.deleteMany({ where: { tenantId, category } });
      return;
    }
    await db.allocationRuleSetting.upsert({
      where: { tenantId_category: { tenantId, category } },
      create: { tenantId, category, rule, updatedBy },
      update: { rule, updatedBy },
    });
  }
}
