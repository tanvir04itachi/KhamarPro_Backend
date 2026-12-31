import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type BatchPlace, type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { lateEntry } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  assertRecordDate,
  backdateWindowDays,
  BatchLedgerService,
  type BatchRow,
  writtenOn,
} from '../../batches';
import { type AlertRule, CatalogService } from '../../catalog';
import {
  assertExplained,
  type CauseCount,
  causeCorrections,
  type CausePhotos,
  type EntryData,
  photosByCause,
  sumByCause,
} from '../domain/daily-record.rules';
import {
  type AddMortalityDetailDto,
  type CreateDailyRecordDto,
  type EntryFieldsDto,
  type ListDailyRecordsQuery,
  type UpdateDailyRecordDto,
} from '../dto/daily-record.dto';
import {
  type DailyEntryDetailResponse,
  type DayResponse,
  type SavedDailyEntryResponse,
} from '../dto/daily-record.response';
import { DailyRecordsRepository, type EntryRow } from '../repositories/daily-records.repository';
import { LateApprovalsRepository } from '../repositories/late-approvals.repository';
import { entryView, person } from './daily-record.view';
import { counts, DayService } from './day.service';
import { EntryFeedService } from './entry-feed.service';
import { MortalityPhotosService } from './mortality-photos.service';
import { MortalityWatchService } from './mortality-watch.service';

const EMPTY: EntryData = {
  mortality: 0,
  culls: 0,
  feed: [],
  waterL: null,
  tempC: null,
  humidityPct: null,
  tasksDone: [],
  notes: null,
};

const fixed = (value: string | null, scale: number): string | null => value && toFixedString(value, scale);

/** Applies the fields of a request: left out = keep, null = clear. */
function withFields(base: EntryData, dto: EntryFieldsDto, feed: EntryData['feed']): EntryData {
  return {
    mortality: dto.mortality ?? base.mortality,
    culls: dto.culls ?? base.culls,
    feed,
    waterL: dto.waterL !== undefined ? fixed(dto.waterL, 3) : base.waterL,
    tempC: dto.tempC !== undefined ? fixed(dto.tempC, 2) : base.tempC,
    humidityPct: dto.humidityPct !== undefined ? fixed(dto.humidityPct, 2) : base.humidityPct,
    tasksDone: dto.tasksDone ? [...dto.tasksDone].sort() : base.tasksDone,
    notes: dto.notes !== undefined ? dto.notes?.trim() || null : base.notes,
  };
}

const causesOf = (details: readonly CauseCount[] | undefined): CauseCount[] =>
  sumByCause((details ?? []).map((d) => ({ causeId: d.causeId.toLowerCase(), count: d.count })));

const photosOf = (
  details: readonly { readonly causeId: string; readonly photoMediaIds?: readonly string[] }[] | undefined,
): CausePhotos[] =>
  photosByCause(
    (details ?? []).map((d) => ({
      causeId: d.causeId.toLowerCase(),
      mediaIds: (d.photoMediaIds ?? []).map((id) => id.toLowerCase()),
    })),
  );

/**
 * Daily entries (FR-DLY-01..03, -07..10; wireframes M-40, M-42, M-44, M-45, W-21). Several entries of one
 * day stay separate rows and are merged into the day (FR-SYN-05).
 */
@Injectable()
export class DailyRecordsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly records: DailyRecordsRepository,
    private readonly approvals: LateApprovalsRepository,
    private readonly days: DayService,
    private readonly feed: EntryFeedService,
    private readonly photos: MortalityPhotosService,
    private readonly mortality: MortalityWatchService,
    private readonly ledger: BatchLedgerService,
    private readonly catalog: CatalogService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The merged days of a batch with their entries, newest first (W-21). */
  async list(ctx: RequestContext, batchId: string, query: ListDailyRecordsQuery): Promise<Page<DayResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const key = query.cursor ? decodeCursor(query.cursor).key : null;
    if (key !== null && (typeof key !== 'string' || !LocalDate.tryParse(key))) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
    }
    return this.db.run(toDbContext(ctx), async (tx) => {
      const where = { tenantId, batchId, from: query.from, to: query.to, before: key };
      const rows = await this.records.days(tx, where, limit);
      const page = toPage(rows, limit, (d) => ({ key: d.recordDate, id: batchId }));
      const entries = await this.records.ofDays(
        tx,
        tenantId,
        batchId,
        page.items.map((d) => d.recordDate),
      );
      const names = await this.records.names(
        tx,
        entries.map((e) => e.enteredBy),
      );
      const media = await this.photos.statuses(tx, tenantId, entries);
      const items = page.items.map((day) => ({
        ...day,
        entries: entries
          .filter((e) => e.recordDate === day.recordDate)
          .map((e) => entryView(e, names, media)),
      }));
      return { ...page, items };
    });
  }

  async get(ctx: RequestContext, entryId: string): Promise<DailyEntryDetailResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { entry } = await this.visible(tx, ctx, tenantId, entryId);
      const revisions = await this.records.revisions(tx, tenantId, entryId);
      const names = await this.records.names(tx, [entry.enteredBy, ...revisions.map((r) => r.changedBy)]);
      return {
        ...entryView(entry, names, await this.photos.statuses(tx, tenantId, [entry])),
        revisions: revisions.map((r) => ({
          changes: r.changes,
          reason: r.reason,
          changedBy: person(r.changedBy, names),
          changedAt: r.changedAt.toISOString(),
        })),
      };
    });
  }

  /** Where the batch of an entry stands; null when there is no such entry. */
  async placeOf(ctx: RequestContext, entryId: string): Promise<BatchPlace | null> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const entry = await this.records.find(tx, tenantId, entryId);
      if (!entry) return null;
      const { farmId, unitId } = await this.ledger.find(tx, tenantId, entry.batchId);
      return { farmId, unitId };
    });
  }

  /** M-40. An entry beyond the back-date window waits for a manager and does not count until then. */
  async create(
    ctx: RequestContext,
    batchId: string,
    dto: CreateDailyRecordDto,
  ): Promise<SavedDailyEntryResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const recordDate = LocalDate.parse(dto.recordDate);
    const clientCreatedAt = dto.clientCreatedAt ? new Date(dto.clientCreatedAt) : null;
    const details = causesOf(dto.mortalityDetails);
    const photos = photosOf(dto.mortalityDetails);
    assertExplained(details, dto.mortality ?? 0);
    await this.assertCauses(details);
    const rules = await this.mortality.rules();

    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const batch = await this.ledger.lock(tx, tenantId, batchId);
        const existing = await this.records.find(tx, tenantId, id);
        const feed = await this.feed.lines(tx, tenantId, dto.feed ?? [], existing?.data.feed);
        const data = withFields(EMPTY, dto, feed);
        if (existing) {
          const same =
            existing.batchId === batchId &&
            existing.recordDate === recordDate.toString() &&
            sameContent(
              { data, details, photos },
              { data: existing.data, details: existing.details, photos: existing.photos },
            );
          if (!same) throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          return this.saved(tx, rules, tenantId, batch, existing);
        }
        this.ledger.assertRecordable(batch, now);
        await this.photos.assertAttachable(tx, ctx, tenantId, photos);
        assertRecordDate(recordDate, LocalDate.parse(batch.data.startDate), dhakaDate(batch.closedAt ?? now));
        const windowDays = backdateWindowDays(await this.ledger.tenantSettings(tx, tenantId));
        const late = lateEntry(recordDate, writtenOn(clientCreatedAt, now), windowDays);
        if (late.needsApproval && dto.lateReason === undefined) {
          throw new DomainError('BACKDATE_WINDOW_EXCEEDED', [
            { field: 'lateReason', issue: 'required', windowDays },
          ]);
        }
        // Who may approve late entries does not wait for themselves.
        const mayApprove = ctx.capabilities.has('daily.approve_late');
        const status = !late.needsApproval ? null : mayApprove ? 'APPROVED' : 'PENDING';
        if (status === 'PENDING') {
          const { population } = await this.ledger.figures(tx, tenantId, batch);
          const removed = data.mortality + data.culls;
          if (removed > population) {
            throw new DomainError('POPULATION_EXCEEDED', [
              { field: 'population', issue: 'belowZero', exceededBy: removed - population },
            ]);
          }
        }
        await this.records.create(tx, {
          id,
          tenantId,
          batchId,
          recordDate: recordDate.toString(),
          source: dto.source ?? 'WEB',
          deviceId: ctx.deviceId,
          enteredBy: ctx.userId,
          isLate: late.isLate,
          lateReason: late.isLate ? (dto.lateReason ?? null) : null,
          lateApprovalStatus: status,
          negativeStockReason: dto.negativeStockOverride?.reason.trim() ?? null,
          clientCreatedAt,
          createdAt: now,
          data,
        });
        await this.addDetails(
          tx,
          ctx,
          { tenantId, batchId, recordDate: recordDate.toString(), id },
          details,
          now,
          photos,
        );
        if (status) {
          await this.approvals.create(tx, {
            id: uuid7(now.getTime()),
            tenantId,
            entryId: id,
            batchId,
            status,
            requestedBy: ctx.userId,
            decidedBy: mayApprove ? ctx.userId : null,
            decidedAt: mayApprove ? now : null,
            createdAt: now,
          });
        }
        return this.rebuilt(tx, rules, ctx, tenantId, batch, id, dto.negativeStockOverride?.reason);
      }),
    );
  }

  /** M-44: an owner or manager with a reason for a past day; a worker only their own, on its day. */
  async update(
    ctx: RequestContext,
    entryId: string,
    dto: UpdateDailyRecordDto,
    version: number,
  ): Promise<SavedDailyEntryResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const editedOn = this.dayOf(dto.clientEditedAt, now);
    const wanted = dto.mortalityDetails ? causesOf(dto.mortalityDetails) : undefined;
    if (wanted) await this.assertCauses(wanted);
    const rules = await this.mortality.rules();
    return this.db.run(toDbContext(ctx), async (tx) => {
      const { batch, entry } = await this.editable(tx, ctx, tenantId, entryId, { now, editedOn });
      if (entry.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: entry.version },
        ]);
      }
      const isPast = entry.recordDate !== editedOn.toString();
      if (isPast && dto.reason === undefined) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'reason', issue: 'required' }]);
      }
      const feed = dto.feed && (await this.feed.lines(tx, tenantId, dto.feed, entry.data.feed));
      const data = withFields(entry.data, dto, feed ?? entry.data.feed);
      const details = wanted ?? entry.details;
      assertExplained(details, data.mortality);
      const before = { ...entry.data, mortalityDetails: entry.details };
      const after = { ...data, mortalityDetails: details };
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
        (k) => !sameContent({ v: before[k] }, { v: after[k] }),
      );
      if (changed.length === 0) return this.saved(tx, rules, tenantId, batch, entry);

      const override = dto.negativeStockOverride?.reason.trim();
      await this.records.update(tx, entryId, data, override);
      const place = { tenantId, batchId: batch.id, recordDate: entry.recordDate, id: entryId };
      await this.addDetails(tx, ctx, place, causeCorrections(entry.details, details), now);
      await this.records.addRevision(tx, {
        id: uuid7(now.getTime()),
        tenantId,
        entryId,
        changes: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: after[k] }])),
        reason: dto.reason ?? null,
        changedBy: ctx.userId,
        changedAt: now,
      });
      return this.rebuilt(tx, rules, ctx, tenantId, batch, entryId, override);
    });
  }

  /** M-42: a cause added after the count was saved. */
  async addDetail(
    ctx: RequestContext,
    entryId: string,
    dto: AddMortalityDetailDto,
  ): Promise<SavedDailyEntryResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const [added] = causesOf([dto]);
    const photos = photosOf([dto]);
    const mediaIds = photos[0]?.mediaIds ?? [];
    if (!added) throw new DomainError('VALIDATION_FAILED', [{ field: 'count', issue: 'min' }]);
    await this.assertCauses([added]);
    const rules = await this.mortality.rules();
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const editedOn = this.dayOf(dto.clientCreatedAt, now);
        const { batch, entry } = await this.editable(tx, ctx, tenantId, entryId, { now, editedOn });
        const existing = await this.records.findDetail(tx, tenantId, id);
        if (existing) {
          if (!sameContent(existing, { entryId, ...added, mediaIds })) {
            throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
          }
          return this.saved(tx, rules, tenantId, batch, entry);
        }
        assertExplained([...entry.details, added], entry.data.mortality);
        await this.photos.assertAttachable(tx, ctx, tenantId, photos);
        const place = { tenantId, batchId: batch.id, recordDate: entry.recordDate, id: entryId };
        await this.records.addDetails(tx, place, [{ id, ...added, mediaIds }], {
          createdBy: ctx.userId,
          createdAt: now,
        });
        await this.records.update(tx, entryId, entry.data);
        return this.rebuilt(tx, rules, ctx, tenantId, batch, entryId, undefined);
      }),
    );
  }

  /** The entry of a batch the member may see; no farm is in the path, so the guard cannot check it. */
  private async visible(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    entryId: string,
  ): Promise<{ readonly batch: BatchRow; readonly entry: EntryRow }> {
    const entry = await this.records.find(tx, tenantId, entryId);
    if (!entry) throw new DomainError('NOT_FOUND');
    const batch = await this.ledger.find(tx, tenantId, entry.batchId);
    assertCanSeePlace(ctx.farmAccess, batch);
    return { batch, entry };
  }

  /** The day of a correction: that of the phone, when it was offline (SyncProtocol §14.3). */
  private dayOf(onDevice: string | undefined, now: Date): LocalDate {
    return writtenOn(onDevice === undefined ? null : new Date(onDevice), now);
  }

  /** Locks the batch, then reads the entry again and checks who may change it (DomainModel §8.1). */
  private async editable(
    tx: TxClient,
    ctx: RequestContext,
    tenantId: string,
    entryId: string,
    { now, editedOn }: { readonly now: Date; readonly editedOn: LocalDate },
  ): Promise<{ readonly batch: BatchRow; readonly entry: EntryRow }> {
    const seen = await this.visible(tx, ctx, tenantId, entryId);
    const batch = await this.ledger.lock(tx, tenantId, seen.batch.id);
    const entry = await this.records.find(tx, tenantId, entryId);
    if (!entry) throw new DomainError('NOT_FOUND');
    if (!ctx.capabilities.has('daily.update_past')) {
      const own = entry.enteredBy === ctx.userId;
      if (!own || entry.recordDate !== editedOn.toString()) {
        throw new DomainError('FORBIDDEN_ROLE', [{ field: 'id', issue: own ? 'pastDay' : 'notOwnEntry' }]);
      }
    }
    this.ledger.assertRecordable(batch, now);
    if (entry.lateApprovalStatus === 'REJECTED') {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'id', issue: 'rejected' }]);
    }
    return { batch, entry };
  }

  /** After a write: the stock follows the entry, then the day and the figures of the batch. */
  private async rebuilt(
    tx: TxClient,
    rules: readonly AlertRule[],
    ctx: RequestContext,
    tenantId: string,
    batch: BatchRow,
    entryId: string,
    override: string | undefined,
  ): Promise<SavedDailyEntryResponse> {
    const entry = await this.records.find(tx, tenantId, entryId);
    if (!entry) throw new DomainError('NOT_FOUND');
    if (counts(entry)) await this.feed.take(tx, tenantId, ctx.userId, batch, entry, override ?? null);
    const { day, population } = await this.days.rebuild(tx, tenantId, batch, entry.recordDate);
    return this.savedView(tx, rules, tenantId, batch, entry, population, day.conflictFlag);
  }

  /** An entry that this request did not change (a repeated request). */
  private async saved(
    tx: TxClient,
    rules: readonly AlertRule[],
    tenantId: string,
    batch: BatchRow,
    entry: EntryRow,
  ): Promise<SavedDailyEntryResponse> {
    const { population } = await this.ledger.figures(tx, tenantId, batch);
    const day = await this.records.day(tx, tenantId, batch.id, entry.recordDate);
    return this.savedView(tx, rules, tenantId, batch, entry, population, day?.conflictFlag ?? false);
  }

  private async savedView(
    tx: TxClient,
    rules: readonly AlertRule[],
    tenantId: string,
    batch: BatchRow,
    entry: EntryRow,
    populationAfter: number,
    dayFlag: boolean,
  ): Promise<SavedDailyEntryResponse> {
    const names = await this.records.names(tx, [entry.enteredBy]);
    const media = await this.photos.statuses(tx, tenantId, [entry]);
    return {
      ...entryView(entry, names, media),
      populationAfter,
      conflictFlag: dayFlag && counts(entry),
      negativeStock: entry.negativeStockReason !== null && (await this.feed.isShort(tx, tenantId, entry.id)),
      mortalityHigh:
        counts(entry) &&
        entry.data.mortality > 0 &&
        (await this.mortality.isHigh(tx, rules, tenantId, batch, entry.recordDate)),
    };
  }

  private async addDetails(
    tx: TxClient,
    ctx: RequestContext,
    entry: Parameters<DailyRecordsRepository['addDetails']>[1],
    rows: readonly CauseCount[],
    now: Date,
    photos: readonly CausePhotos[] = [],
  ): Promise<void> {
    const withIds = rows.map((d) => ({
      id: uuid7(now.getTime()),
      ...d,
      mediaIds: photos.find((p) => p.causeId === d.causeId)?.mediaIds ?? [],
    }));
    await this.records.addDetails(tx, entry, withIds, { createdBy: ctx.userId, createdAt: now });
  }

  private async assertCauses(details: readonly CauseCount[]): Promise<void> {
    if (details.length === 0) return;
    const known = new Set((await this.catalog.mortalityCauses()).map((c) => c.id));
    const unknown = details.filter((d) => !known.has(d.causeId)).map((d) => d.causeId);
    if (unknown.length > 0) {
      throw new DomainError('VALIDATION_FAILED', [
        { field: 'causeId', issue: 'notFound', causeIds: unknown },
      ]);
    }
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
