import { Module } from '@nestjs/common';

import { BatchesModule } from '../batches';
import { CatalogModule } from '../catalog';
import { FarmsModule } from '../farms';
import { AlertThresholdsController } from './controllers/alert-thresholds.controller';
import { ThresholdOverridesRepository } from './repositories/threshold-overrides.repository';
import { AlertThresholdsService } from './services/alert-thresholds.service';

/**
 * From when on something is worth an alert (B26; FR-ALT-02). Apart from the alerts module, because the
 * stock screens and the daily entry use the same thresholds and the alerts are built on both.
 */
@Module({
  imports: [BatchesModule, CatalogModule, FarmsModule],
  controllers: [AlertThresholdsController],
  providers: [ThresholdOverridesRepository, AlertThresholdsService],
  exports: [AlertThresholdsService],
})
export class AlertThresholdsModule {}
