import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { curveTargetAt, lateEntry } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, toFixedString } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { assertRecordDate, backdateWindowDays } from '../domain/daily-record.rules';
import { type PrefillResponse } from '../dto/daily-record.response';
import { DailyRecordsRepository } from '../repositories/daily-records.repository';
import { counts } from './day.service';

/** What the entry screen shows before anything is typed (FR-DLY-04, M-40). */
@Injectable()
export class PrefillService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly records: DailyRecordsRepository,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(ctx: RequestContext, batchId: string, requested: string | undefined): Promise<PrefillResponse> {
    const tenantId = ctx.tenantId;
    if (!tenantId) throw new DomainError('NOT_FOUND');
    const now = this.clock.now();
    const today = dhakaDate(now);
    const date = requested ? LocalDate.parse(requested) : today;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const batch = await this.ledger.find(tx, tenantId, batchId);
      this.ledger.assertRecordable(batch, now);
      const start = LocalDate.parse(batch.data.startDate);
      assertRecordDate(date, start, dhakaDate(batch.closedAt ?? now));

      const before = date.addDays(-1).toString();
      const entries = await this.records.ofDays(tx, tenantId, batchId, [before, date.toString()]);
      const previous = await this.records.day(tx, tenantId, batchId, before);
      const { population } = await this.ledger.figures(tx, tenantId, batch);
      const age = start.daysUntil(date);
      const curves = batch.template?.curves ?? [];
      const feedG = curveTargetAt(
        curves.map((c) => ({ day: c.day, value: c.feedGPerDay })),
        age,
      );
      const weightG = curveTargetAt(
        curves.map((c) => ({ day: c.day, value: c.weightG })),
        age,
      );
      const windowDays = backdateWindowDays(await this.ledger.tenantSettings(tx, tenantId));
      return {
        recordDate: date.toString(),
        ageDays: age,
        population,
        entryCount: entries.filter((e) => e.recordDate === date.toString()).length,
        ...lateEntry(date, today, windowDays),
        yesterday:
          previous && previous.entryCount > 0
            ? {
                mortality: previous.mortality,
                culls: previous.culls,
                feed: entries.filter((e) => e.recordDate === before && counts(e)).flatMap((e) => e.data.feed),
                feedKg: previous.feedKg,
                waterL: previous.waterL,
                tempC: previous.tempC,
                humidityPct: previous.humidityPct,
              }
            : null,
        target: {
          feedGPerUnit: feedG && toFixedString(feedG, 3),
          feedKg: feedG && toFixedString(feedG.times(population).dividedBy(1000), 3),
          avgWeightKg: weightG && toFixedString(weightG.dividedBy(1000), 3),
        },
      };
    });
  }
}
