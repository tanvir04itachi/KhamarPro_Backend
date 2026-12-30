import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type FeedRange, inFeedRange } from '../../sync';
import { type SampleData, type SampleFigures } from '../domain/sample.rules';

export interface SampleRow extends SampleFigures {
  readonly id: string;
  readonly batchId: string;
  readonly data: SampleData;
  readonly createdBy: { readonly id: string; readonly name: string | null };
  readonly version: number;
  readonly createdAt: Date;
}

const WITH_CREATOR = { creator: { select: { id: true, name: true } } } as const;
const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

const toRow = (s: Prisma.SampleGetPayload<{ include: typeof WITH_CREATOR }>): SampleRow => ({
  id: s.id,
  batchId: s.batchId,
  data: {
    sampleDate: s.sampleDate.toISOString().slice(0, 10),
    sampleCount: s.sampleCount,
    totalWeightKg: s.totalWeightKg.toFixed(3),
    individualWeightsKg: s.individualWeightsKg.map((w) => w.toFixed(3)),
    notes: s.notes,
  },
  avgWeightKg: s.avgWeightKg.toFixed(6),
  cvPct: s.cvPct?.toFixed(2) ?? null,
  createdBy: s.creator,
  version: s.version,
  createdAt: s.createdAt,
});

/** Keyset condition for `ORDER BY sample_date DESC, id DESC`. The cursor is client input. */
function olderThan(after: CursorPosition): Prisma.SampleWhereInput {
  if (typeof after.key !== 'string' || !LocalDate.tryParse(after.key) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  const sampleDate = toColumn(after.key);
  return { OR: [{ sampleDate: { lt: sampleDate } }, { sampleDate, id: { lt: after.id } }] };
}

/** sample access. Runs in the caller's RLS context. */
@Injectable()
export class SamplesRepository {
  async find(db: TxClient, tenantId: string, id: string): Promise<SampleRow | null> {
    const s = await db.sample.findFirst({ where: { tenantId, id }, include: WITH_CREATOR });
    return s && toRow(s);
  }

  async create(
    db: TxClient,
    sample: SampleFigures & {
      readonly id: string;
      readonly tenantId: string;
      readonly batchId: string;
      readonly data: SampleData;
      readonly clientCreatedAt: Date | null;
      readonly createdBy: string;
      readonly createdAt: Date;
    },
  ): Promise<SampleRow> {
    const { data, ...row } = sample;
    const { sampleDate, individualWeightsKg, ...values } = data;
    return toRow(
      await db.sample.create({
        data: {
          ...row,
          ...values,
          sampleDate: toColumn(sampleDate),
          individualWeightsKg: [...individualWeightsKg],
        },
        include: WITH_CREATOR,
      }),
    );
  }

  /** Newest day first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    filter: {
      readonly tenantId: string;
      readonly batchId: string;
      readonly from: string | undefined;
      readonly to: string | undefined;
    },
    limit: number,
    after: CursorPosition | null,
  ): Promise<SampleRow[]> {
    const { tenantId, batchId, from, to } = filter;
    const sampleDate = {
      ...(from === undefined ? {} : { gte: toColumn(from) }),
      ...(to === undefined ? {} : { lte: toColumn(to) }),
    };
    const rows = await db.sample.findMany({
      where: { AND: [{ tenantId, batchId, sampleDate }, after ? olderThan(after) : {}] },
      orderBy: [{ sampleDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: WITH_CREATOR,
    });
    return rows.map(toRow);
  }

  /** The last sample of every day, oldest day first; the order of BatchKpiRepository.latestSamples. */
  async lastPerDay(
    db: TxClient,
    tenantId: string,
    batchId: string,
  ): Promise<{ readonly id: string; readonly sampleDate: string; readonly avgWeightKg: string }[]> {
    return db.$queryRaw`
      SELECT DISTINCT ON (sample_date)
             id::text AS "id", sample_date::text AS "sampleDate", avg_weight_kg::text AS "avgWeightKg"
        FROM sample
       WHERE tenant_id = ${tenantId}::uuid AND batch_id = ${batchId}::uuid
       ORDER BY sample_date, sync_seq DESC`;
  }

  async changes(
    db: TxClient,
    range: FeedRange,
    batch: Prisma.BatchWhereInput,
  ): Promise<{ readonly seq: bigint; readonly sample: SampleRow }[]> {
    const rows = await db.sample.findMany({
      where: { ...inFeedRange(range), batch },
      orderBy: { syncSeq: 'asc' },
      take: range.limit,
      include: WITH_CREATOR,
    });
    return rows.map((s) => ({ seq: s.syncSeq, sample: toRow(s) }));
  }
}
