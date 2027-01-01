import { Inject, Injectable } from '@nestjs/common';

import { assertCanSeePlace, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { dhakaDate } from '../../../shared/money';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { FarmDirectoryService } from '../../farms';
import { tenantOf } from '../../payments';
import { cashBook, cashPeriod } from '../domain/cash-book';
import {
  CashAccountResponse,
  CashBookResponse,
  type CashBookQuery,
  CashDayResponse,
  CashLineResponse,
} from '../dto/cash-book.dto';
import { CashBookRepository } from '../repositories/cash-book.repository';

/** Money in and out of a farm, day by day (FR-FIN-06; M-90, W-46). */
@Injectable()
export class CashBookService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly repository: CashBookRepository,
    private readonly farms: FarmDirectoryService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(ctx: RequestContext, query: CashBookQuery): Promise<CashBookResponse> {
    const tenantId = tenantOf(ctx);
    const farmId = query.farmId.toLowerCase();
    assertCanSeePlace(ctx.farmAccess, await this.farms.farmPlace(ctx, farmId));
    const { from, to } = cashPeriod(dhakaDate(this.clock.now()), query.date, query.from);
    const method = query.method ?? null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const before = await this.repository.before(tx, tenantId, farmId, from.toString());
      const rows = await this.repository.between(tx, tenantId, farmId, from.toString(), to.toString());
      const book = cashBook(before, rows, method);
      return Object.assign(new CashBookResponse(), {
        ...book,
        farmId,
        from: from.toString(),
        to: to.toString(),
        method,
        accounts: book.accounts.map((a) => Object.assign(new CashAccountResponse(), a)),
        days: book.days.map((d) => Object.assign(new CashDayResponse(), d)),
        lines: book.lines.map((l) =>
          Object.assign(new CashLineResponse(), { ...l, recordedAt: l.recordedAt.toISOString() }),
        ),
      });
    });
  }
}
