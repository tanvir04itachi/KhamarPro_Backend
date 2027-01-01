import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate } from '../../../shared/money';
import { type Page, pageLimit } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { DuesService, farmsOf, largestFirst, NO_DUES, tenantOf, totalDues } from '../../payments';
import {
  AgingResponse,
  type AgingQuery,
  BuyerDuesResponse,
  BuyerLedgerResponse,
  DuesResponse,
  LEDGER_LINES,
  LedgerLineResponse,
  type LedgerQuery,
} from '../dto/ledger.dto';
import { type BuyerRow, BuyersRepository } from '../repositories/buyers.repository';

const MAX_BUYERS = 200;

/** What buyers owe and how it came about (FR-SAL-02, FR-SAL-06; wireframe W-41). */
@Injectable()
export class BuyerLedgerService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly buyers: BuyersRepository,
    private readonly ledger: DuesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async aging(ctx: RequestContext, query: AgingQuery): Promise<AgingResponse> {
    const tenantId = tenantOf(ctx);
    const today = dhakaDate(this.clock.now());
    const farmIds = farmsOf(ctx, query.farmId);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const scope = { tenantId, partyType: 'BUYER', partyId: null, farmIds } as const;
      const dues = await this.ledger.dues(tx, scope, today);
      const largest = largestFirst(dues, MAX_BUYERS);
      const ids = largest.map(([id]) => id);
      const rows = await this.buyers.findMany(tx, tenantId, ids);
      return Object.assign(new AgingResponse(), {
        asOf: today.toString(),
        complete: farmIds === null,
        buyers: largest.flatMap(([id, own]) => {
          const buyer = rows.get(id);
          return buyer ? [Object.assign(new BuyerDuesResponse(), about(buyer), own.dues)] : [];
        }),
        buyerCount: dues.size,
        totals: Object.assign(new DuesResponse(), totalDues([...dues.values()].map((d) => d.dues))),
      });
    });
  }

  async of(
    ctx: RequestContext,
    buyerId: string,
    query: LedgerQuery,
  ): Promise<
    Page<LedgerLineResponse> & {
      readonly ledger: BuyerLedgerResponse;
    }
  > {
    const tenantId = tenantOf(ctx);
    const today = dhakaDate(this.clock.now());
    const limit = pageLimit(query.limit);
    const farmIds = farmsOf(ctx, query.farmId);
    const complete = farmIds === null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const buyer = await this.buyers.find(tx, tenantId, buyerId);
      if (!buyer) throw new DomainError('NOT_FOUND');
      const scope = { tenantId, partyType: 'BUYER', partyId: buyerId, farmIds } as const;
      const openingBalance = complete ? buyer.data.openingBalance : '0.00';
      const { dues } = (await this.ledger.dues(tx, scope, today)).get(buyerId) ?? NO_DUES;
      const page = await this.ledger.lines(tx, scope, openingBalance, limit, query.cursor);
      const lines = page.items.map(({ day, rank, discount: _discount, dueDate: _dueDate, ...line }) =>
        Object.assign(new LedgerLineResponse(), { type: LEDGER_LINES[rank], date: day, ...line }),
      );
      const ledger = Object.assign(new BuyerLedgerResponse(), about(buyer), dues, {
        asOf: today.toString(),
        complete,
        openingBalance,
        lines,
      });
      return { ...page, items: lines, ledger };
    });
  }
}

const about = ({ id, data }: BuyerRow): Omit<BuyerDuesResponse, keyof DuesResponse> => ({
  buyerId: id,
  buyerName: data.name,
  buyerType: data.type,
  mobile: data.mobile,
});
