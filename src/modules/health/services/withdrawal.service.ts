import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { BatchLedgerService } from '../../batches';
import { type WithdrawalOverview, withdrawalOn } from '../domain/withdrawal.rules';
import { type WithdrawalStatusResponse } from '../dto/withdrawal.dto';
import { HealthEventsRepository } from '../repositories/health-events.repository';

/** Whether a batch may be sold (FR-HLT-07, FR-HLT-18; BR-04, BR-12). */
@Injectable()
export class WithdrawalService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly events: HealthEventsRepository,
    private readonly ledger: BatchLedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async status(
    ctx: RequestContext,
    batchId: string,
    day: string | undefined,
  ): Promise<WithdrawalStatusResponse> {
    const { tenantId } = ctx;
    if (!tenantId) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    }
    const date = day === undefined ? dhakaDate(this.clock.now()) : LocalDate.parse(day);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.ledger.find(tx, tenantId, batchId);
      return { batchId, date: date.toString(), ...(await this.on(tx, tenantId, batchId, date)) };
    });
  }

  /** For a sale, in its transaction. */
  async on(tx: TxClient, tenantId: string, batchId: string, date: LocalDate): Promise<WithdrawalOverview> {
    return withdrawalOn(date, await this.events.withWithdrawal(tx, tenantId, batchId));
  }
}
