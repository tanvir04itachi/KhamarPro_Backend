import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { DailyRecordsModule } from '../daily-records';
import { FarmsModule } from '../farms';
import { SyncModule } from '../sync';
import { AllocationRulesController, ExpensesController } from './controllers/expenses.controller';
import { FinanceDocumentsController } from './controllers/finance-documents.controller';
import { BatchProfitController, CashBookController } from './controllers/profit.controller';
import { ExpenseAllocationProcessor } from './processors/expense-allocation.processor';
import { AllocationsRepository } from './repositories/allocations.repository';
import { CashBookRepository } from './repositories/cash-book.repository';
import { ExpensesRepository } from './repositories/expenses.repository';
import { ProfitRepository } from './repositories/profit.repository';
import { AllocationService } from './services/allocation.service';
import { CashBookService } from './services/cash-book.service';
import { ExpensesService } from './services/expenses.service';
import { ProfitService } from './services/profit.service';
import { ExpensesSyncHandler } from './sync/expenses.sync-handler';

/** Expenses and how common costs are shared (B29), profit and the cash book (B30; DetailedFolderArchitecture: finance/). */
@Module({
  imports: [BatchesModule, DailyRecordsModule, FarmsModule, SyncModule],
  controllers: [
    ExpensesController,
    AllocationRulesController,
    BatchProfitController,
    CashBookController,
    FinanceDocumentsController,
  ],
  providers: [
    AllocationsRepository,
    ExpensesRepository,
    ProfitRepository,
    CashBookRepository,
    AllocationService,
    ExpensesService,
    ProfitService,
    CashBookService,
    ExpenseAllocationProcessor,
    ExpensesSyncHandler,
  ],
})
export class FinanceModule {}
