/** Public API of the alerts module (CodingStandards §3: other modules import only from here). */
export { AlertsModule } from './alerts.module';
export { type AlertNotice, AlertNoticeService } from './services/alert-notice.service';
export { maySee, visibleTypes } from './domain/alert.rules';
