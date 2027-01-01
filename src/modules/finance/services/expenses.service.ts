import { Inject, Injectable } from '@nestjs/common';
import { ExpenseCategory } from '@prisma/client';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { type SharedRule } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { FarmDirectoryService } from '../../farms';
import { farmsOf, tenantOf } from '../../payments';
import { type ExpenseData, ruleOf, toExpenseData } from '../domain/expense.rules';
import {
  AllocationRuleResponse,
  type CreateExpenseDto,
  ExpenseDetailResponse,
  ExpensePreviewResponse,
  ExpenseResponse,
  ExpenseShareResponse,
  type ListExpensesQuery,
  type PreviewExpenseDto,
  type UpdateAllocationRulesDto,
} from '../dto/expense.dto';
import { AllocationsRepository, type NamedShare } from '../repositories/allocations.repository';
import { type ExpenseRow, ExpensesRepository } from '../repositories/expenses.repository';
import { AllocationService } from './allocation.service';

const invalid = (field: string, issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field, issue }]);

/** Class instances: @FinanceField() is read from the class. */
const fill = <T extends ExpenseResponse>(view: T, e: ExpenseRow): T =>
  Object.assign(view, {
    id: e.id,
    ...e.data,
    cancelledAt: e.cancelledAt?.toISOString() ?? null,
    cancelledBy: e.cancelledBy,
    cancelReason: e.cancelReason,
    version: e.version,
    createdBy: e.createdBy,
    createdAt: e.createdAt.toISOString(),
  });

export const expenseView = (e: ExpenseRow): ExpenseResponse => fill(new ExpenseResponse(), e);

/** What is shared, and what is left that nobody carries. */
function shareViews(
  { amount, batchId }: Pick<ExpenseData, 'amount' | 'batchId'>,
  shares: readonly NamedShare[],
  cancelled = false,
): Pick<ExpenseDetailResponse, 'shares' | 'notShared'> {
  const left = toDecimal(amount).minus(sum(shares.map((s) => s.amount)));
  return {
    shares: shares.map((s) => Object.assign(new ExpenseShareResponse(), s)),
    notShared: batchId || cancelled ? '0.00' : toFixedString(left, 2),
  };
}

/** What the farm spent, and how common costs are shared by the batches (FR-FIN-01, -02; M-87, W-43). */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly expenses: ExpensesRepository,
    private readonly allocations: AllocationsRepository,
    private readonly allocation: AllocationService,
    private readonly ledger: BatchLedgerService,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListExpensesQuery): Promise<Page<ExpenseDetailResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const { batchId, category, shared, from, to } = query;
    const filter = { tenantId, farmIds: farmsOf(ctx, query.farmId), batchId, category, shared, from, to };
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.expenses.page(tx, filter, limit, after);
      const page = toPage(rows, limit, (e) => ({ key: e.data.expenseDate, id: e.id }));
      return { ...page, items: await this.details(tx, tenantId, page.items) };
    });
  }

  async get(ctx: RequestContext, id: string): Promise<ExpenseDetailResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) =>
      this.detail(tx, tenantId, await this.visible(tx, ctx, tenantId, id)),
    );
  }

  /** How a cost would be shared, before it is saved (M-87). */
  async preview(ctx: RequestContext, dto: PreviewExpenseDto): Promise<ExpensePreviewResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const data = await this.toData(tx, tenantId, { ...dto, paymentMethod: 'CASH' }, null);
      await this.assertPlaces(tx, ctx, tenantId, data);
      const { allocationRule, periodFrom, periodTo } = data;
      const named: NamedShare[] = [];
      if (periodFrom && periodTo) {
        const cost = { ...data, periodFrom, periodTo, cancelled: false };
        const { shares, batches } = await this.allocation.sharesOf(tx, tenantId, cost);
        for (const { batchId, amount } of shares) {
          const batch = batches.get(batchId);
          if (batch) named.push({ batchId, batchCode: batch.code, batchName: batch.name, amount });
        }
      }
      return Object.assign(new ExpensePreviewResponse(), {
        allocationRule,
        periodFrom,
        periodTo,
        ...shareViews(data, named),
      });
    });
  }

  async create(ctx: RequestContext, dto: CreateExpenseDto): Promise<ExpenseDetailResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    assertCanSeePlace(ctx.farmAccess, { farmId: dto.farmId.toLowerCase(), unitId: null });
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.expenses.find(tx, tenantId, id);
        const data = await this.toData(tx, tenantId, dto, existing);
        if (existing) {
          if (!sameContent(existing.data, data)) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return this.detail(tx, tenantId, existing);
        }
        await this.assertPlaces(tx, ctx, tenantId, data);
        const row = { id, tenantId, createdBy: ctx.userId, createdAt: now, data };
        const expense = await this.expenses.create(tx, row);
        await this.spread(tx, tenantId, expense);
        return this.detail(tx, tenantId, expense);
      }),
    );
  }

  /** Instead of deleting it: a cancelled expense stays in the list, and no batch carries it any more. */
  async cancel(ctx: RequestContext, id: string, reason: string): Promise<ExpenseDetailResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.visible(tx, ctx, tenantId, id);
      await this.expenses.lock(tx, tenantId, id);
      const expense = await this.visible(tx, ctx, tenantId, id);
      if (expense.cancelledAt) return this.detail(tx, tenantId, expense);
      const by = { cancelledAt: this.clock.now(), cancelledBy: ctx.userId, cancelReason: reason.trim() };
      const cancelled = await this.expenses.cancel(tx, id, by);
      await this.spread(tx, tenantId, cancelled);
      return this.detail(tx, tenantId, cancelled);
    });
  }

  async rules(ctx: RequestContext): Promise<AllocationRuleResponse[]> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), (tx) => this.ruleViews(tx, tenantId));
  }

  /** For costs written down from now on; those that are there keep their rule. */
  async chooseRules(ctx: RequestContext, dto: UpdateAllocationRulesDto): Promise<AllocationRuleResponse[]> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      for (const { category, rule } of [...dto.rules].sort((a, b) => (a.category < b.category ? -1 : 1))) {
        await this.expenses.chooseRule(tx, { tenantId, category, rule: rule ?? null, updatedBy: ctx.userId });
      }
      return this.ruleViews(tx, tenantId);
    });
  }

  async assertVisible(ctx: RequestContext, id: string): Promise<void> {
    const tenantId = tenantOf(ctx);
    await this.db.run(toDbContext(ctx), (tx) => this.visible(tx, ctx, tenantId, id));
  }

  /** Without a rule in the request a cost that is sent again keeps the one it has: the owner may have changed it. */
  private async toData(
    tx: TxClient,
    tenantId: string,
    dto: PreviewExpenseDto & Pick<CreateExpenseDto, 'paymentMethod'>,
    existing: ExpenseRow | null,
  ): Promise<ExpenseData> {
    const before = existing?.data.allocationRule;
    const kept: SharedRule | undefined = before === 'DIRECT' ? undefined : before;
    const rule =
      dto.allocationRule ?? kept ?? ruleOf(dto.category, await this.expenses.chosenRules(tx, tenantId));
    return toExpenseData(dto, rule, dhakaDate(this.clock.now()));
  }

  private async assertPlaces(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    { farmId, batchId, unitId }: ExpenseData,
  ): Promise<void> {
    assertCanSeePlace(ctx.farmAccess, { farmId, unitId: null });
    if (!(await this.farms.liveFarmIds(tx, tenantId, [farmId])).has(farmId))
      throw new DomainError('NOT_FOUND');
    if (batchId) {
      const batch = await this.ledger.findOrNull(tx, tenantId, batchId);
      if (batch?.farmId !== farmId) throw invalid('batchId', 'notFound');
      assertCanSeePlace(ctx.farmAccess, { farmId, unitId: batch.unitId });
    }
    if (unitId) {
      const unit = (await this.farms.unitPlaces(tx, tenantId, [unitId])).get(unitId);
      if (unit?.farmId !== farmId || unit.deleted) throw invalid('unitId', 'notFound');
      assertCanSeePlace(ctx.farmAccess, { farmId, unitId });
    }
  }

  /** Brings a new or a cancelled expense into the figures of the batches. */
  private async spread(tx: TxClient, tenantId: string, { id, data }: ExpenseRow): Promise<void> {
    if (data.batchId) await this.ledger.costsChanged(tx, tenantId, [data.batchId]);
    else await this.allocation.shareExpense(tx, tenantId, data.farmId, id);
  }

  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    id: string,
  ): Promise<ExpenseRow> {
    const expense = await this.expenses.find(tx, tenantId, id);
    assertCanSeePlace(ctx.farmAccess, expense && { farmId: expense.data.farmId, unitId: null });
    if (!expense) throw new DomainError('NOT_FOUND');
    return expense;
  }

  private async detail(tx: TxClient, tenantId: string, expense: ExpenseRow): Promise<ExpenseDetailResponse> {
    const [view] = await this.details(tx, tenantId, [expense]);
    if (!view) throw new Error('An expense was lost');
    return view;
  }

  private async details(
    tx: TxClient,
    tenantId: string,
    expenses: readonly ExpenseRow[],
  ): Promise<ExpenseDetailResponse[]> {
    const ids = expenses.map((e) => e.id);
    const shares = await this.allocations.named(tx, tenantId, ids);
    return expenses.map((e) =>
      Object.assign(
        fill(new ExpenseDetailResponse(), e),
        shareViews(e.data, shares.get(e.id) ?? [], e.cancelledAt !== null),
      ),
    );
  }

  private async ruleViews(tx: TxClient, tenantId: string): Promise<AllocationRuleResponse[]> {
    const chosen = await this.expenses.chosenRules(tx, tenantId);
    return Object.values(ExpenseCategory).map((category) =>
      Object.assign(new AllocationRuleResponse(), {
        category,
        rule: ruleOf(category, chosen),
        isDefault: !chosen.has(category),
      }),
    );
  }
}
