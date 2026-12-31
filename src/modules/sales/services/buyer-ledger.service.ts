import { Inject, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { dueAging } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import {
  type CursorPosition,
  decodeCursor,
  type Page,
  pageLimit,
  toPage,
} from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { farmsOf } from '../domain/farms-of';
import { tenantOf } from '../domain/tenant-of';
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
import { LedgerRepository, type LedgerScope, type LinePosition } from '../repositories/ledger.repository';

const MAX_BUYERS = 200;
type Dues = Readonly<Record<keyof DuesResponse, string>>;

/** What buyers owe and how it came about (FR-SAL-02, FR-SAL-06; wireframe W-41). */
@Injectable()
export class BuyerLedgerService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly buyers: BuyersRepository,
    private readonly ledger: LedgerRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async aging(ctx: RequestContext, query: AgingQuery): Promise<AgingResponse> {
    const tenantId = tenantOf(ctx);
    const today = dhakaDate(this.clock.now());
    const farmIds = farmsOf(ctx, query.farmId);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const dues = await this.dues(tx, { tenantId, buyerId: null, farmIds }, today);
      const largest = [...dues]
        .sort(([a, x], [b, y]) => toDecimal(y.balance).comparedTo(toDecimal(x.balance)) || (a < b ? -1 : 1))
        .slice(0, MAX_BUYERS);
      const rows = await this.buyers.findMany(
        tx,
        tenantId,
        largest.map(([id]) => id),
      );
      return Object.assign(new AgingResponse(), {
        asOf: today.toString(),
        complete: farmIds === null,
        buyers: largest.flatMap(([id, own]) => {
          const buyer = rows.get(id);
          return buyer ? [Object.assign(new BuyerDuesResponse(), about(buyer), own)] : [];
        }),
        buyerCount: dues.size,
        totals: Object.assign(new DuesResponse(), total([...dues.values()])),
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
    const after = query.cursor ? positionOf(decodeCursor(query.cursor)) : null;
    const farmIds = farmsOf(ctx, query.farmId);
    const complete = farmIds === null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const buyer = await this.buyers.find(tx, tenantId, buyerId);
      if (!buyer) throw new DomainError('NOT_FOUND');
      const scope = { tenantId, buyerId, farmIds };
      const openingBalance = complete ? buyer.data.openingBalance : '0.00';
      const dues = (await this.dues(tx, scope, today)).get(buyerId) ?? total([]);
      const rows = await this.ledger.lines(tx, scope, openingBalance, limit, after);
      const page = toPage(rows, limit, (l) => ({ key: `${l.day}:${l.rank}`, id: l.id }));
      const lines = page.items.map(({ day, rank, ...line }) =>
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

  /** Only buyers with a debt or an advance. */
  private async dues(tx: TxClient, scope: LedgerScope, today: LocalDate): Promise<Map<string, Dues>> {
    const open = await this.ledger.openDues(tx, scope);
    const advances = await this.ledger.advances(tx, scope);
    const openings =
      scope.farmIds === null
        ? await this.ledger.openingDues(tx, scope.tenantId, scope.buyerId)
        : new Map<string, string>();
    const ofSales = new Map<string, (typeof open)[number][]>();
    for (const o of open) ofSales.set(o.buyerId, [...(ofSales.get(o.buyerId) ?? []), o]);
    const ids = new Set([...ofSales.keys(), ...advances.keys(), ...openings.keys()]);
    return new Map(
      [...ids].map((id) => {
        const ages = dueAging(ofSales.get(id) ?? [], today);
        const openingDue = toDecimal(openings.get(id) ?? 0);
        const advance = toDecimal(advances.get(id) ?? 0);
        const { days0To30, days31To60, over60 } = ages;
        const balance = openingDue.plus(days0To30).plus(days31To60).plus(over60).minus(advance);
        const figures = { balance, openingDue, days0To30, days31To60, over60, advance };
        const texts = Object.entries(figures).map(([k, v]) => [k, toFixedString(v, 2)]);
        return [id, Object.fromEntries(texts) as Dues];
      }),
    );
  }
}

const about = ({ id, data }: BuyerRow): Omit<BuyerDuesResponse, keyof DuesResponse> => ({
  buyerId: id,
  buyerName: data.name,
  buyerType: data.type,
  mobile: data.mobile,
});

function total(all: readonly Dues[]): Dues {
  const of = (key: keyof Dues): string => toFixedString(sum(all.map((d) => d[key])), 2);
  return {
    balance: of('balance'),
    openingDue: of('openingDue'),
    days0To30: of('days0To30'),
    days31To60: of('days31To60'),
    over60: of('over60'),
    advance: of('advance'),
  };
}

/** The line of a cursor. The cursor is client input. */
function positionOf({ key, id }: CursorPosition): LinePosition {
  const [day = '', rank] = String(key).split(':');
  if (!LocalDate.tryParse(day) || (rank !== '0' && rank !== '1') || !isUUID(id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { day, rank: Number(rank), id };
}
