/** Public API of the batches module (CodingStandards §3: other modules import only from here). */
export { BatchesModule } from './batches.module';
export { BatchLedgerService } from './services/batch-ledger.service';
export { type BatchListener, BatchLifecycleService } from './services/batch-lifecycle.service';
export { type BatchRow } from './repositories/batches.repository';
export { type ClosingCost } from './repositories/batch-kpi.repository';
export { type BatchKpis } from './domain/batch-kpis';
export {
  type BatchPresence,
  dailyPopulations,
  populationOn,
  type Removal,
  type SoldAnimals,
} from './domain/batch-presence';
export { type DayDeaths, type SpikeParams, spikeOn } from './domain/mortality-spike';
export { assertRecordDate, backdateWindowDays, writtenAt, writtenOn } from './domain/record-date';
export { type BatchScope, batchScopeOf, inBatchScope, NOTHING, onDevicesOf } from './domain/batch-scope';
