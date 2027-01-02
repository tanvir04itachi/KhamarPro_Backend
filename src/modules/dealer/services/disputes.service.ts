import { Inject, Injectable } from '@nestjs/common';
import { type DisputeResolution } from '@khamarpro/shared';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { tenantOf } from '../../payments';
import { dealerOf } from '../domain/dealer-of';
import { type SavedEntryResponse } from '../dto/ledger.dto';
import { DealerLedgerRepository } from '../repositories/dealer-ledger.repository';
import { DealerLedgerService } from './dealer-ledger.service';

const refused = (issue: string): DomainError =>
  new DomainError('VALIDATION_FAILED', [{ field: 'entryId', issue }]);

/** The farm does not agree with a line, and the dealer settles it (FR-DLR-06; M-121, D-05). */
@Injectable()
export class DisputesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly ledger: DealerLedgerRepository,
    private readonly lines: DealerLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The balance stays as it is until the dealer corrects the line. */
  async raise(ctx: RequestContext, entryId: string, text: string): Promise<SavedEntryResponse> {
    const tenantId = tenantOf(ctx);
    const note = text.trim();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const entry = await this.lines.locked(tx, tenantId, entryId);
      if (entry.farmerTenantId !== tenantId) throw new DomainError('NOT_FOUND');
      const open = entry.disputes.find((d) => !d.resolvedAt);
      if (open && open.note !== note) throw refused('alreadyOpen');
      if (!open) {
        if (entry.createdByTenantId === tenantId) throw refused('ownLine');
        if (entry.reversedById) throw refused('reversed');
        const raised = { raisedByTenantId: tenantId, raisedBy: ctx.userId, raisedAt: this.clock.now() };
        await this.ledger.raiseDispute(tx, {
          ...raised,
          id: uuid7(raised.raisedAt.getTime()),
          entryId,
          note,
        });
      }
      return this.lines.saved(tx, tenantId, entryId);
    });
  }

  async resolve(
    ctx: RequestContext,
    entryId: string,
    { resolution, note }: { readonly resolution: DisputeResolution; readonly note: string },
  ): Promise<SavedEntryResponse> {
    const tenantId = dealerOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const entry = await this.lines.locked(tx, tenantId, entryId);
      const resolutionNote = note.trim();
      const open = entry.disputes.find((d) => !d.resolvedAt);
      if (open) {
        const by = { resolvedBy: ctx.userId, resolvedAt: this.clock.now() };
        await this.ledger.resolveDispute(tx, open.id, { resolution, resolutionNote, ...by });
      } else {
        const [last] = entry.disputes;
        // The same answer again is fine.
        if (last?.resolution !== resolution || last.resolutionNote !== resolutionNote) {
          throw refused('noOpenDispute');
        }
      }
      return this.lines.saved(tx, tenantId, entryId);
    });
  }
}
