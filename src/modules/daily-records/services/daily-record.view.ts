import { type MediaStatus } from '@prisma/client';

import { type WarningCode } from '../../../shared';
import {
  type DailyEntryResponse,
  type PersonResponse,
  type SavedDailyEntryResponse,
} from '../dto/daily-record.response';
import { type EntryRow } from '../repositories/daily-records.repository';

export type Names = ReadonlyMap<string, string | null>;

export const person = (id: string, names: Names): PersonResponse => ({ id, name: names.get(id) ?? null });

/** What the person who saved an entry should hear about. */
export function savedEntryWarnings(
  saved: Pick<
    SavedDailyEntryResponse,
    'lateApprovalStatus' | 'conflictFlag' | 'negativeStock' | 'mortalityHigh'
  >,
): WarningCode[] {
  return [
    ...(saved.lateApprovalStatus === 'PENDING' ? (['LATE_ENTRY'] as const) : []),
    ...(saved.mortalityHigh ? (['MORTALITY_HIGH'] as const) : []),
    ...(saved.conflictFlag ? (['CONFLICT_FLAGGED'] as const) : []),
    ...(saved.negativeStock ? (['NEGATIVE_STOCK_OVERRIDE'] as const) : []),
  ];
}

export function entryView(
  e: EntryRow,
  names: Names,
  media: ReadonlyMap<string, MediaStatus>,
): DailyEntryResponse {
  const photosOf = (causeId: string) =>
    (e.photos.find((p) => p.causeId === causeId)?.mediaIds ?? []).map((mediaId) => ({
      mediaId,
      status: media.get(mediaId) ?? ('UPLOADING' as const),
    }));
  return {
    id: e.id,
    batchId: e.batchId,
    recordDate: e.recordDate,
    ...e.data,
    mortalityDetails: e.details.map((d) => ({ ...d, photos: photosOf(d.causeId) })),
    feedKg: e.feedKg,
    source: e.source,
    enteredBy: person(e.enteredBy, names),
    isLate: e.isLate,
    lateReason: e.lateReason,
    lateApprovalStatus: e.lateApprovalStatus,
    negativeStockReason: e.negativeStockReason,
    clientCreatedAt: e.clientCreatedAt?.toISOString() ?? null,
    version: e.version,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}
