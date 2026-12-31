/** Public API of the health module (CodingStandards §3: other modules import only from here). */
export { HealthRecordsModule } from './health.module';
export { WithdrawalService } from './services/withdrawal.service';
export { type WithdrawalOverview } from './domain/withdrawal.rules';
export { WithdrawalProductResponse } from './dto/withdrawal.dto';
