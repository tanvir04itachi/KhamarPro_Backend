/** Public API of the batches module (CodingStandards §3: other modules import only from here). */
export { BatchesModule } from './batches.module';
export { BatchLedgerService } from './services/batch-ledger.service';
export { type BatchRow } from './repositories/batches.repository';
export { type BatchScope, batchScopeOf, inBatchScope } from './domain/batch-scope';
