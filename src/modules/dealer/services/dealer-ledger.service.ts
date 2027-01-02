import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { tenantOf } from '../../payments';
import { dealerOf } from '../domain/dealer-of';
import { type EntryData, toEntryData } from '../domain/ledger.rules';
import { fromPosition, toPosition } from '../domain/ledger-position';
import { assertMayRecord } from '../domain/link.rules';
import {
  type LedgerLineResponse,
  type LedgerPeriodQuery,
  type LedgerResponse,
  type RecordEntryDto,
  type SavedEntryResponse,
} from '../dto/ledger.dto';
import { DealerLedgerRepository, type EntryRow } from '../repositories/dealer-ledger.repository';
import { DealerLinksRepository, type LinkRow } from '../repositories/dealer-links.repository';
import { SharedFarmRepository } from '../repositories/shared-farm.repository';
import { buybackChoice } from './buyback-choice';
import { accountView, entryView } from './ledger-views';

const REPLACED = 'ডিলারের লাইন দিয়ে বদলানো হয়েছে (replaced by the line of the dealer)';

/** Lines of a day sort by this time, so what follows a line is at least a millisecond later. */
const after = (line: Date, now: Date): Date => new Date(Math.max(now.getTime(), line.getTime() + 1));

/** The account of a dealer and a farm (FR-DLR-03, -04, BR-11, AC-16; wireframes D-05..D-07, M-121). */
@Injectable()
export class DealerLedgerService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly ledger: DealerLedgerRepository,
    private readonly links: DealerLinksRepository,
    private readonly farms: SharedFarmRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** For either side: the same lines in the same order. */
  async of(
    ctx: RequestContext,
    linkId: string,
    query: LedgerPeriodQuery,
  ): Promise<Page<LedgerLineResponse> & { readonly ledger: LedgerResponse }> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const last = query.cursor ? fromPosition(decodeCursor(query.cursor)) : null;
    const { from, to } = query;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const link = await this.links.find(tx, tenantId, linkId);
      if (!link) throw new DomainError('NOT_FOUND');
      const rows = await this.ledger.page(tx, { linkId, from, to }, limit, last);
      const page = toPage(rows, limit, ({ entry }) =>
        toPosition({ day: entry.data.entryDate, createdAt: entry.createdAt, id: entry.id }),
      );
      const lines = page.items.map(({ entry, balanceAfter }) => ({ ...entryView(entry), balanceAfter }));
      const ledger = {
        linkId,
        status: link.status,
        ...accountView(await this.ledger.totals(tx, linkId)),
        openingBalance: from ? await this.ledger.balanceBefore(tx, linkId, from) : '0.00',
        lines,
      };
      return { ...page, items: lines, ledger };
    });
  }

  async get(ctx: RequestContext, id: string): Promise<SavedEntryResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), (tx) => this.saved(tx, tenantId, id));
  }

  /** What the dealer writes down. A line is never changed: a wrong one is reversed and written again. */
  async record(ctx: RequestContext, dto: RecordEntryDto): Promise<SavedEntryResponse> {
    const dealerTenantId = dealerOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const linkId = dto.linkId.toLowerCase();
    const data = toEntryData(dto);
    const replaces = dto.replacesEntryId?.toLowerCase() ?? dto.replacesEntryId;
    if (replaces && data.type !== 'BUYBACK') {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'replacesEntryId', issue: 'otherType', type: 'BUYBACK' },
      ]);
    }
    if (LocalDate.parse(data.entryDate).isAfter(dhakaDate(now))) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'entryDate', issue: 'inFuture' }]);
    }
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        await this.links.lockAccount(tx, linkId);
        const existing = await this.ledger.find(tx, dealerTenantId, id);
        if (existing) {
          const saved = {
            linkId: existing.linkId,
            data: existing.data,
            replaces: existing.replacesId,
            by: existing.createdByTenantId,
          };
          if (!sameContent(saved, { linkId, data, replaces: replaces ?? null, by: dealerTenantId })) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return this.saved(tx, dealerTenantId, id);
        }
        const link = await this.links.find(tx, dealerTenantId, linkId);
        if (!link) throw new DomainError('VALIDATION_FAILED', [{ field: 'linkId', issue: 'notFound' }]);
        assertMayRecord(link, data);
        const { farmerTenantId } = link;
        if (!farmerTenantId)
          throw new DomainError('CONSENT_REQUIRED', [{ field: 'linkId', issue: 'notLinked' }]);
        if (data.batchId && !(await this.farms.seesBatch(tx, farmerTenantId, data.batchId))) {
          throw new DomainError('VALIDATION_FAILED', [{ field: 'batchId', issue: 'notFound' }]);
        }
        const by = { createdBy: ctx.userId, createdByTenantId: dealerTenantId };
        const account = { linkId, dealerTenantId, farmerTenantId, ...by };
        const old = data.type === 'BUYBACK' ? await this.farmsLine(tx, link, data, replaces) : null;
        let createdAt = now;
        if (old) {
          const back = await this.takeBack(
            tx,
            old,
            { ...by, note: REPLACED, entryDate: data.entryDate },
            now,
          );
          createdAt = after(back.createdAt, now);
        }
        const lineIds = data.lines.map(() => uuid7(now.getTime()));
        const entry = { ...account, id, data, replacesId: old?.id ?? null, createdAt };
        await this.ledger.create(tx, entry, lineIds);
        return this.saved(tx, dealerTenantId, id);
      }),
    );
  }

  /** Takes a line back, once: a repeated call answers with the first reversal (BR-11). */
  async reverse(ctx: RequestContext, id: string, reason: string): Promise<SavedEntryResponse> {
    const dealerTenantId = dealerOf(ctx);
    const now = this.clock.now();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const entry = await this.locked(tx, dealerTenantId, id);
      if (entry.reversedById) return this.saved(tx, dealerTenantId, entry.reversedById);
      if (entry.data.type === 'REVERSAL') {
        throw new DomainError('LEDGER_ENTRY_IMMUTABLE', [{ field: 'entryId', issue: 'isReversal' }]);
      }
      const note = reason.trim();
      const open = entry.disputes.find((d) => !d.resolvedAt);
      if (open) {
        await this.ledger.resolveDispute(tx, open.id, {
          resolution: 'CORRECTED',
          resolutionNote: note,
          resolvedBy: ctx.userId,
          resolvedAt: now,
        });
      }
      const by = { createdBy: ctx.userId, createdByTenantId: dealerTenantId };
      const entryDate = dhakaDate(now).toString();
      const back = await this.takeBack(tx, entry, { ...by, note, entryDate }, now);
      return this.saved(tx, dealerTenantId, back.id);
    });
  }

  /** The line of either side with the account locked. */
  async locked(tx: TxClient, tenantId: string, id: string): Promise<EntryRow> {
    const found = await this.ledger.find(tx, tenantId, id);
    if (!found) throw new DomainError('NOT_FOUND');
    await this.links.lockAccount(tx, found.linkId);
    return (await this.ledger.find(tx, tenantId, id)) ?? found;
  }

  /** The caller holds the lock of the account and knows that the line is live. */
  async takeBack(
    tx: TxClient,
    entry: EntryRow,
    by: {
      readonly createdBy: string;
      readonly createdByTenantId: string;
      readonly note: string;
      readonly entryDate: string;
    },
    now: Date,
  ): Promise<{ readonly id: string; readonly createdAt: Date }> {
    const { linkId, dealerTenantId, farmerTenantId } = entry;
    const { note, entryDate, ...author } = by;
    const id = uuid7(now.getTime());
    const data: EntryRow['data'] = {
      type: 'REVERSAL',
      entryDate,
      batchId: entry.data.batchId,
      amount: entry.data.amount,
      note,
      repayment: null,
      dueDate: null,
      lines: [],
      buyback: null,
    };
    const account = { linkId, dealerTenantId, farmerTenantId, ...author };
    const createdAt = after(entry.createdAt, now);
    await this.ledger.create(tx, { ...account, id, data, reversalOfId: entry.id, createdAt }, []);
    return { id, createdAt };
  }

  async saved(tx: TxClient, tenantId: string, id: string): Promise<SavedEntryResponse> {
    const entry = await this.ledger.find(tx, tenantId, id);
    if (!entry) throw new DomainError('NOT_FOUND');
    return { ...entryView(entry), ...accountView(await this.ledger.totals(tx, entry.linkId)) };
  }

  /** The line the farm wrote for the same animals when it recorded its sale. */
  private async farmsLine(
    tx: TxClient,
    link: LinkRow,
    { entryDate, batchId }: EntryData,
    chosen: string | null | undefined,
  ): Promise<EntryRow | null> {
    const { id: linkId, dealerTenantId, farmerTenantId } = link;
    return buybackChoice('replacesEntryId', chosen, {
      candidates: async () =>
        farmerTenantId
          ? this.ledger.unmatchedBuybacks(tx, { linkId, writtenBy: farmerTenantId, entryDate, batchId })
          : [],
      find: (id) => this.ledger.find(tx, dealerTenantId, id),
      fits: (e) => e.linkId === linkId && e.createdByTenantId === farmerTenantId,
    });
  }
}
