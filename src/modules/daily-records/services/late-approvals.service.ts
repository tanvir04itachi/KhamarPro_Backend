import { Inject, Injectable } from '@nestjs/common';
import { type LateApprovalStatus } from '@prisma/client';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService, batchScopeOf } from '../../batches';
import { type LateEntryResponse, type ListLateEntriesQuery } from '../dto/late-entry.dto';
import { DailyRecordsRepository } from '../repositories/daily-records.repository';
import { type ApprovalRow, LateApprovalsRepository } from '../repositories/late-approvals.repository';
import { entryView, person } from './daily-record.view';
import { DayService } from './day.service';
import { EntryFeedService } from './entry-feed.service';
import { MortalityPhotosService } from './mortality-photos.service';

/** The queue of entries written after the back-date window (BR-05; W-22). */
@Injectable()
export class LateApprovalsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly approvals: LateApprovalsRepository,
    private readonly records: DailyRecordsRepository,
    private readonly days: DayService,
    private readonly feed: EntryFeedService,
    private readonly photos: MortalityPhotosService,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListLateEntriesQuery): Promise<Page<LateEntryResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const where = {
      tenantId,
      status: query.status ?? ('PENDING' as const),
      scope: batchScopeOf(ctx.farmAccess, undefined),
    };
    return this.db.run(toDbContext(ctx), async (tx) => {
      const rows = await this.approvals.page(tx, where, limit, after);
      const page = toPage(rows, limit, (a) => ({ key: a.createdAt.toISOString(), id: a.id }));
      return { ...page, items: await this.views(tx, tenantId, page.items) };
    });
  }

  /** The same decision again changes nothing, so a retry is safe. */
  async decide(
    ctx: RequestContext,
    id: string,
    status: Exclude<LateApprovalStatus, 'PENDING'>,
    note: string | null,
    override?: string,
  ): Promise<LateEntryResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const seen = await this.approvals.find(tx, tenantId, id);
      if (!seen) throw new DomainError('NOT_FOUND');
      assertCanSeePlace(ctx.farmAccess, seen.batch);
      const batch = await this.ledger.lock(tx, tenantId, seen.batchId);
      // Read again under the lock: somebody else may have decided meanwhile.
      const current = (await this.approvals.find(tx, tenantId, id)) ?? seen;
      if (current.status === status) return this.view(tx, tenantId, current);
      if (current.status !== 'PENDING') {
        throw new DomainError('VALIDATION_FAILED', [
          { field: 'status', issue: 'alreadyDecided', status: current.status },
        ]);
      }
      // A closed batch takes no more entries, but its queue can still be cleared.
      if (status === 'APPROVED') this.ledger.assertRecordable(batch, now);
      const decided = await this.approvals.decide(tx, id, {
        status,
        note,
        decidedBy: ctx.userId,
        decidedAt: now,
      });
      await this.records.setApproval(tx, current.entryId, status, override);
      if (status === 'APPROVED') {
        const entry = await this.records.find(tx, tenantId, current.entryId);
        if (!entry) throw new DomainError('NOT_FOUND');
        await this.feed.take(tx, tenantId, ctx.userId, batch, entry, entry.negativeStockReason);
        await this.days.rebuild(tx, tenantId, batch, entry.recordDate);
      }
      return this.view(tx, tenantId, decided);
    });
  }

  private async view(tx: TxClient, tenantId: string, approval: ApprovalRow): Promise<LateEntryResponse> {
    const [view] = await this.views(tx, tenantId, [approval]);
    if (!view) throw new DomainError('NOT_FOUND');
    return view;
  }

  /** All rows with one query for the entries and one for the names. */
  private async views(
    tx: TxClient,
    tenantId: string,
    approvals: readonly ApprovalRow[],
  ): Promise<LateEntryResponse[]> {
    const entries = await this.records.findMany(
      tx,
      tenantId,
      approvals.map((a) => a.entryId),
    );
    const people = approvals.flatMap((a) => [a.requestedBy, ...(a.decidedBy ? [a.decidedBy] : [])]);
    const names = await this.records.names(tx, [...people, ...[...entries.values()].map((e) => e.enteredBy)]);
    const media = await this.photos.statuses(tx, tenantId, [...entries.values()]);
    return approvals.map((a) => {
      const entry = entries.get(a.entryId);
      if (!entry) throw new DomainError('NOT_FOUND');
      return {
        id: a.id,
        status: a.status,
        batchCode: a.batch.code,
        batchName: a.batch.name,
        entry: entryView(entry, names, media),
        requestedBy: person(a.requestedBy, names),
        decidedBy: a.decidedBy ? person(a.decidedBy, names) : null,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        note: a.note,
        createdAt: a.createdAt.toISOString(),
      };
    });
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
