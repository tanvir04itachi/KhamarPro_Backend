/** Public API of the consents module (CodingStandards §3: other modules import only from here). */
export { ConsentsModule } from './consents.module';
export { ConsentRequestsService, type NewConsentRequest } from './services/consent-requests.service';
export { ConsentAccessService } from './services/consent-access.service';
export { type ConsentDecision, ConsentLifecycleService } from './services/consent-lifecycle.service';
