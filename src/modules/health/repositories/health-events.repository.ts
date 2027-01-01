import { Injectable } from '@nestjs/common';
import {
  type HealthEventType,
  type HealthRoute,
  type Prisma,
  type QtyUnit,
  type SymptomSeverity,
} from '@prisma/client';
import { isUUID } from 'class-validator';

import { type Text } from '../../../common/i18n/format';
import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type GivenProduct } from '../domain/withdrawal.rules';
import { fromColumn, toColumn } from './schedule-tasks.repository';

export interface HealthEventData {
  readonly type: HealthEventType;
  readonly eventDate: string;
  readonly productId: string | null;
  readonly itemId: string | null;
  readonly lotId: string | null;
  /** Null for a disease. */
  readonly productName: string | null;
  readonly batchNo: string | null;
  readonly expiryDate: string | null;
  readonly dose: string | null;
  readonly doseUnit: string | null;
  readonly route: HealthRoute | null;
  readonly qty: string | null;
  readonly qtyUnit: QtyUnit | null;
  readonly durationDays: number | null;
  readonly withdrawalDays: number | null;
  readonly withdrawalUntil: string | null;
  readonly withdrawalVerified: boolean | null;
  readonly administeredBy: string;
  readonly negativeStockReason: string | null;
  readonly symptomIds: readonly string[];
  readonly severity: SymptomSeverity | null;
  readonly mediaIds: readonly string[];
  readonly notifiableSuspected: boolean;
  readonly notes: string | null;
}

export interface IncidentPlace {
  readonly unit: string;
  readonly species: Text;
}

const WITH_LINKS = {
  administrator: { select: { name: true } },
  task: { select: { id: true } },
  batch: {
    select: {
      unit: { select: { farm: { select: { district: true, upazila: true } } } },
      species: { select: { group: true } },
    },
  },
} satisfies Prisma.HealthEventInclude;

const toRow = (e: Prisma.HealthEventGetPayload<{ include: typeof WITH_LINKS }>) => ({
  id: e.id,
  batchId: e.batchId,
  data: {
    type: e.type,
    eventDate: fromColumn(e.eventDate),
    productId: e.productId,
    itemId: e.itemId,
    lotId: e.lotId,
    productName: e.productName,
    batchNo: e.batchNo,
    expiryDate: e.expiryDate && fromColumn(e.expiryDate),
    dose: e.dose?.toFixed(3) ?? null,
    doseUnit: e.doseUnit,
    route: e.route,
    qty: e.qty?.toFixed(3) ?? null,
    qtyUnit: e.qtyUnit,
    durationDays: e.durationDays,
    withdrawalDays: e.withdrawalDays,
    withdrawalUntil: e.withdrawalUntil && fromColumn(e.withdrawalUntil),
    withdrawalVerified: e.withdrawalVerified,
    administeredBy: e.administeredBy,
    negativeStockReason: e.negativeStockReason,
    symptomIds: e.symptomIds,
    severity: e.severity,
    mediaIds: e.mediaIds,
    notifiableSuspected: e.notifiableSuspected,
    notes: e.notes,
  } satisfies HealthEventData,
  administeredByName: e.administrator.name,
  scheduleTaskId: e.task?.id ?? null,
  farm: e.batch.unit.farm,
  speciesGroup: e.batch.species.group,
  cancelledAt: e.cancelledAt,
  cancelledBy: e.cancelledBy,
  cancelReason: e.cancelReason,
  version: e.version,
  createdBy: e.createdBy,
  createdAt: e.createdAt,
});
export type HealthEventRow = ReturnType<typeof toRow>;

/** Keyset condition for `ORDER BY event_date DESC, id DESC`. The cursor is client input. */
function olderThan(after: CursorPosition): Prisma.HealthEventWhereInput {
  if (typeof after.key !== 'string' || !LocalDate.tryParse(after.key) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  const eventDate = toColumn(after.key);
  return { OR: [{ eventDate: { lt: eventDate } }, { eventDate, id: { lt: after.id } }] };
}

/** A member without `disease.view` sees only what was given. */
const seen = (withDiseases: boolean): Prisma.HealthEventWhereInput =>
  withDiseases ? {} : { type: { not: 'DISEASE' } };

/** health_event access. Runs in the caller's RLS context. */
@Injectable()
export class HealthEventsRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<HealthEventRow | null> {
    const e = await db.healthEvent.findFirst({
      where: { tenantId, id, batch: { deletedAt: null } },
      include: WITH_LINKS,
    });
    return e && toRow(e);
  }

  async create(
    db: TxClient,
    event: {
      readonly id: string;
      readonly tenantId: string;
      readonly batchId: string;
      readonly data: HealthEventData;
      readonly clientCreatedAt: Date | null;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    const { data, ...row } = event;
    await db.healthEvent.create({
      data: {
        ...row,
        ...data,
        symptomIds: [...data.symptomIds],
        mediaIds: [...data.mediaIds],
        eventDate: toColumn(data.eventDate),
        expiryDate: data.expiryDate === null ? null : toColumn(data.expiryDate),
        withdrawalUntil: data.withdrawalUntil === null ? null : toColumn(data.withdrawalUntil),
      },
    });
  }

  async cancel(
    db: TxClient,
    id: string,
    why: { readonly cancelledAt: Date; readonly cancelledBy: string; readonly cancelReason: string },
  ): Promise<void> {
    await db.healthEvent.update({ where: { id }, data: why });
  }

  /** Newest day first, cancelled ones too. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly batchId: string;
      readonly type: HealthEventType | undefined;
      readonly withDiseases: boolean;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<HealthEventRow[]> {
    const { tenantId, batchId, type, withDiseases } = filter;
    const rows = await db.healthEvent.findMany({
      where: {
        AND: [{ tenantId, batchId }, type ? { type } : seen(withDiseases), after ? olderThan(after) : {}],
      },
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_LINKS,
    });
    return rows.map(toRow);
  }

  /** Where the animals of an incident are (FR-HLT-17). */
  async incidentPlace(db: TxClient, tenantId: string, batchId: string): Promise<IncidentPlace | null> {
    const batch = await db.batch.findFirst({
      where: { tenantId, id: batchId },
      select: { unit: { select: { name: true } }, species: { select: { nameBn: true, nameEn: true } } },
    });
    return (
      batch && { unit: batch.unit.name, species: { bn: batch.species.nameBn, en: batch.species.nameEn } }
    );
  }

  /** What was given to a batch and has, or may have, a withdrawal period; newest first. */
  async withWithdrawal(db: TxClient, tenantId: string, batchId: string): Promise<GivenProduct[]> {
    const rows = await db.healthEvent.findMany({
      where: { tenantId, batchId, cancelledAt: null, withdrawalVerified: { not: null } },
      orderBy: [{ eventDate: 'desc' }, { id: 'desc' }],
    });
    return rows.map((e) => ({
      healthEventId: e.id,
      type: e.type,
      eventDate: fromColumn(e.eventDate),
      durationDays: e.durationDays,
      productId: e.productId,
      itemId: e.itemId,
      productName: e.productName ?? '',
      withdrawalDays: e.withdrawalDays,
      withdrawalUntil: e.withdrawalUntil && fromColumn(e.withdrawalUntil),
      withdrawalVerified: e.withdrawalVerified,
    }));
  }

  /** The batches in which the uploader of a photo recorded it. */
  async placesOfPhoto(
    db: TxClient,
    tenantId: string,
    photo: { readonly id: string; readonly uploadedBy: string },
  ): Promise<{ farmId: string; unitId: string }[]> {
    const rows = await db.healthEvent.findMany({
      where: { tenantId, mediaIds: { has: photo.id }, createdBy: photo.uploadedBy },
      select: { batch: { select: { farmId: true, unitId: true } } },
    });
    return rows.map((r) => r.batch);
  }

  /** Whether a user works for the tenant; only members can have given something. */
  async isMember(db: TxClient, tenantId: string, userId: string): Promise<boolean> {
    return (await db.membership.count({ where: { tenantId, userId } })) > 0;
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    batch: Prisma.BatchWhereInput,
    withDiseases: boolean,
  ): Promise<{ readonly seq: bigint; readonly event: HealthEventRow }[]> {
    const rows = await db.healthEvent.findMany({
      where: { ...inFeedRange(range), ...seen(withDiseases), batch },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_LINKS,
    });
    return rows.map((e) => ({ seq: e.syncSeq, event: toRow(e) }));
  }
}
