/** Public API of the dealer module (CodingStandards §3: other modules import only from here). */
export { DealerModule } from './dealer.module';
export { BuybackService, type FarmBuyback } from './services/buyback.service';
export { DealerLedgerService } from './services/dealer-ledger.service';
export { DealerLinksService } from './services/dealer-links.service';
export { DisputesService } from './services/disputes.service';
export { LedgerPeriodQuery, LedgerResponse, RaiseDisputeDto, SavedEntryResponse } from './dto/ledger.dto';
export { OWED_BY, type OwedBy } from './dto/link.dto';
