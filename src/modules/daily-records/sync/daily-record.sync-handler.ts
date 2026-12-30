import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { BATCH_SCOPE_PORT, type BatchScopePort, type RequestContext } from '../../../common/auth';
import { validateDto } from '../../../common/validation/validate-dto';
import { DomainError } from '../../../shared/errors/domain-error';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { onDevicesOf } from '../../batches';
import { FeedStockService } from '../../inventory';
import {
  assertParentPlace,
  idIn,
  omit,
  type Payload,
  type Saved,
  type SaveReview,
  SyncRegistryService,
} from '../../sync';
import { AddMortalityDetailDto, CreateDailyRecordDto, UpdateDailyRecordDto } from '../dto/daily-record.dto';
import { type SavedDailyEntryResponse } from '../dto/daily-record.response';
import { DailyRecordsRepository } from '../repositories/daily-records.repository';
import { entryView, savedEntryWarnings } from '../services/daily-record.view';
import { DailyRecordsService } from '../services/daily-records.service';
import { MortalityPhotosService } from '../services/mortality-photos.service';

/**
 * Daily entries in the sync (SyncProtocol §6.2). Entries of several devices for one day stay apart and are
 * added up by DayService, as in REST; the device gets the merged day too.
 */
@Injectable()
export class DailyRecordSyncHandler implements OnModuleInit {
  constructor(
    private readonly registry: SyncRegistryService,
    private readonly records: DailyRecordsService,
    private readonly repository: DailyRecordsRepository,
    private readonly photos: MortalityPhotosService,
    private readonly feedStock: FeedStockService,
    @Inject(BATCH_SCOPE_PORT) private readonly batches: BatchScopePort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.registry.registerHandler({
      entity: 'daily_record',
      table: 'daily_record_entry',
      create: {
        capability: 'daily.create',
        returnsRow: false,
        assertParent: async (ctx, payload) => {
          assertOwnEntry(ctx, payload);
          const place = await this.batches.placeOfBatch(ctx, idIn(payload, 'batchId'));
          assertParentPlace(ctx, 'batchId', place);
          await this.feedStock.assertArrived(ctx, itemsIn(payload));
        },
        save: (ctx, id, payload) =>
          this.records.create(
            ctx,
            idIn(payload, 'batchId'),
            validateDto(CreateDailyRecordDto, { ...omit(payload, ['batchId', 'enteredBy']), id }),
          ),
      },
      edit: {
        capability: 'daily.update_today',
        fixed: [
          'id',
          'version',
          'batchId',
          'recordDate',
          'enteredBy',
          'source',
          'clientCreatedAt',
          'lateReason',
        ],
        remarks: ['reason', 'clientEditedAt', 'negativeStockOverride'],
        // Causes are rows of their own.
        columns: { mortalityDetails: ['*'] },
        read: (ctx, id) => this.records.get(ctx, id),
        write: (ctx, id, changes, version) =>
          this.records.update(ctx, id, validateDto(UpdateDailyRecordDto, changes), version),
      },
      review: reviewEntry,
    });
    this.registry.registerHandler({
      entity: 'mortality_detail',
      table: null,
      create: {
        capability: 'daily.update_today',
        returnsRow: false,
        assertParent: async (ctx, payload) =>
          assertParentPlace(ctx, 'entryId', await this.records.placeOf(ctx, idIn(payload, 'entryId'))),
        save: (ctx, id, payload) =>
          this.records.addDetail(
            ctx,
            idIn(payload, 'entryId'),
            validateDto(AddMortalityDetailDto, { ...omit(payload, ['entryId']), id }),
          ),
      },
    });
    this.registerFeeds();
  }

  private registerFeeds(): void {
    this.registry.registerFeed({
      entity: 'daily_record',
      capability: 'daily.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.repository.changes(tx, range, onDevicesOf(ctx, this.clock.now()));
        const entries = rows.map((r) => r.entry);
        const names = await this.repository.names(
          tx,
          entries.map((e) => e.enteredBy),
        );
        const media = await this.photos.statuses(tx, range.tenantId, entries);
        return rows.map(({ seq, entry }) => ({
          id: entry.id,
          seq,
          version: entry.version,
          row: entryView(entry, names, media),
        }));
      },
    });
    this.registry.registerFeed({
      entity: 'daily_record_day',
      capability: 'daily.view',
      changes: async (tx, ctx, range) => {
        const rows = await this.repository.dayChanges(tx, range, onDevicesOf(ctx, this.clock.now()));
        return rows.map(({ seq, version, batchId, day }) => ({
          id: `${batchId}:${day.recordDate}`,
          seq,
          version,
          row: { batchId, ...day },
        }));
      },
    });
  }
}

/** The feeds an entry names. What is no id is refused with the other fields. */
function itemsIn({ feed }: Payload): string[] {
  const lines: unknown[] = Array.isArray(feed) ? feed : [];
  const ids = lines.map((l) => (l as { itemId?: unknown } | null)?.itemId);
  return ids.flatMap((id) => (typeof id === 'string' && isUUID(id) ? [id.toLowerCase()] : []));
}

/** The entry belongs to who is signed in: each account has its own database on the phone. */
function assertOwnEntry(ctx: RequestContext, payload: Payload): void {
  const { enteredBy } = payload;
  if (enteredBy === undefined) return;
  if (typeof enteredBy !== 'string' || enteredBy.toLowerCase() !== ctx.userId.toLowerCase()) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'enteredBy', issue: 'notTheUser' }]);
  }
}

/** On a day of several devices the phone replaces its row and shows the flag. */
function reviewEntry(saved: Saved): SaveReview {
  const entry = saved as SavedDailyEntryResponse;
  return { status: entry.conflictFlag ? 'MERGED' : 'APPLIED', warnings: savedEntryWarnings(entry) };
}
