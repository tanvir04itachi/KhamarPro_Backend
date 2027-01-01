import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { BATCH_SCOPE_PORT, type BatchScopePort } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { FarmDirectoryService } from '../../farms';
import { cancelReasonOf, farmsOf } from '../../payments';
import { assertParentPlace, idIn, SyncRegistryService } from '../../sync';
import { CreateExpenseDto } from '../dto/expense.dto';
import { ExpensesRepository } from '../repositories/expenses.repository';
import { ExpensesService, expenseView } from '../services/expenses.service';

/** Expenses in the sync, with the rules of their service. */
@Injectable()
export class ExpensesSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly expenses: ExpensesService,
    private readonly rows: ExpensesRepository,
    private readonly farms: FarmDirectoryService,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'expense',
      table: 'expense',
      create: {
        capability: 'expense.manage',
        // The rule and the period may come from the server.
        returnsRow: true,
        assertParent: async (ctx, payload) => {
          assertParentPlace(ctx, 'farmId', await this.farms.farmPlace(ctx, idIn(payload, 'farmId')));
          if (!payload['batchId']) return;
          assertParentPlace(ctx, 'batchId', await this.batches.placeOfBatch(ctx, idIn(payload, 'batchId')));
        },
        save: (ctx, id, payload) =>
          this.expenses.create(ctx, validateDto(CreateExpenseDto, { ...payload, id })),
      },
      assertVisible: (ctx, id) => this.expenses.assertVisible(ctx, id),
      action: {
        capability: 'expense.delete',
        save: (ctx, id, payload) => this.expenses.cancel(ctx, id, cancelReasonOf(payload)),
      },
    });
    this.registry.registerFeed({
      entity: 'expense',
      capability: 'expense.view',
      changes: async (tx, ctx, range) =>
        (await this.rows.changes(tx, range, farmsOf(ctx))).map(({ seq, expense }) => ({
          id: expense.id,
          seq,
          version: expense.version,
          row: expenseView(expense),
        })),
    });
  }
}
