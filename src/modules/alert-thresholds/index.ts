/** Public API of the alert-thresholds module (CodingStandards §3: other modules import only from here). */
export { AlertThresholdsModule } from './alert-thresholds.module';
export { AlertThresholdsService, type ThresholdPlace } from './services/alert-thresholds.service';
export { countOf, spikeRuleOf, textOf, type Threshold, type Thresholds } from './domain/threshold.rules';
