import { Injectable, type OnModuleInit } from '@nestjs/common';

import { type RequestContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { omit, SyncRegistryService } from '../../sync';
import { RaiseDisputeDto, RecordEntryDto } from '../dto/ledger.dto';
import { DealerLedgerRepository } from '../repositories/dealer-ledger.repository';
import { DealerLinksRepository, type LinkRow } from '../repositories/dealer-links.repository';
import { DealerLedgerService } from '../services/dealer-ledger.service';
import { DisputesService } from '../services/disputes.service';
import { entryView } from '../services/ledger-views';

/**
 * The account on the phones of both sides. The dealer writes lines offline, the owner of the farm disputes
 * them; links are changed online only. The phone adds up `balanceEffect` for the balance.
 */
@Injectable()
export class DealerSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly lines: DealerLedgerService,
    private readonly disputes: DisputesService,
    private readonly ledger: DealerLedgerRepository,
    private readonly links: DealerLinksRepository,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'dealer_ledger_entry',
      table: 'dealer_ledger_entry',
      create: {
        capability: 'dealer_ledger.record',
        // The server works out the amounts.
        returnsRow: true,
        // Links and the batches of farmers are made online, so nothing can be on its way.
        assertParent: () => Promise.resolve(),
        save: (ctx, id, payload) => this.lines.record(ctx, validateDto(RecordEntryDto, { ...payload, id })),
      },
      assertVisible: async (ctx, id) => {
        await this.lines.get(ctx, id);
      },
      action: {
        capability: 'dealer_ledger.dispute',
        save: (ctx, id, payload) => {
          if (payload['action'] !== 'DISPUTE') {
            throw new DomainError('VALIDATION_FAILED', [{ field: 'action', issue: 'notSupported' }]);
          }
          const { note } = validateDto(RaiseDisputeDto, omit(payload, ['action']));
          return this.disputes.raise(ctx, id, note);
        },
      },
    });
    this.registry.registerFeed({
      entity: 'dealer_ledger_entry',
      capability: 'dealer_account.view',
      changes: async (tx, _ctx, range) =>
        (await this.ledger.changes(tx, range)).map(({ seq, entry }) => ({
          id: entry.id,
          seq,
          version: entry.version,
          row: entryView(entry),
        })),
    });
    this.registry.registerFeed({
      entity: 'dealer_link',
      capability: 'dealer_link.view',
      changes: async (tx, ctx, range) =>
        (await this.links.changes(tx, range)).map(({ seq, link }) => ({
          id: link.id,
          seq,
          version: link.version,
          row: linkRow(ctx, link),
        })),
    });
  }
}

/** Each side sees who the other one is. */
function linkRow(ctx: RequestContext, l: LinkRow): object {
  const { id, status, version } = l;
  const linkedAt = l.linkedAt?.toISOString() ?? null;
  if (l.dealerTenantId !== ctx.tenantId) {
    const { name: dealerName, district, upazila } = l.dealer;
    return { id, dealerName, district, upazila, status, linkedAt, version };
  }
  return {
    id,
    farmerName: l.farmerName,
    mobile: l.mobile,
    registered: l.farmerTenantId !== null,
    status,
    invitedAt: l.createdAt.toISOString(),
    smsSentAt: l.smsSentAt.toISOString(),
    linkedAt,
    version,
  };
}
