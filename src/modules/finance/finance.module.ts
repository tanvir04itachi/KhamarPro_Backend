import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { DailyRecordsModule } from '../daily-records';
import { FarmsModule } from '../farms';
import { SyncModule } from '../sync';
import { AllocationRulesController, ExpensesController } from './controllers/expenses.controller';
import { ExpenseAllocationProcessor } from './processors/expense-allocation.processor';
import { AllocationsRepository } from './repositories/allocations.repository';
import { ExpensesRepository } from './repositories/expenses.repository';
import { AllocationService } from './services/allocation.service';
import { ExpensesService } from './services/expenses.service';
import { ExpensesSyncHandler } from './sync/expenses.sync-handler';

/** Expenses and how common costs are shared (B29; DetailedFolderArchitecture: finance/). */
@Module({
  imports: [BatchesModule, DailyRecordsModule, FarmsModule, SyncModule],
  controllers: [ExpensesController, AllocationRulesController],
  providers: [
    AllocationsRepository,
    ExpensesRepository,
    AllocationService,
    ExpensesService,
    ExpenseAllocationProcessor,
    ExpensesSyncHandler,
  ],
})
export class FinanceModule {}
