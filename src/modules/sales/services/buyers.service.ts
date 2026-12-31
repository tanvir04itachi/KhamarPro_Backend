import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toDecimal, toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { tenantOf } from '../domain/tenant-of';
import {
  type BuyerDetailsDto,
  BuyerResponse,
  type CreateBuyerDto,
  type ListBuyersQuery,
  type UpdateBuyerDto,
} from '../dto/buyer.dto';
import { type BuyerData, type BuyerRow, BuyersRepository } from '../repositories/buyers.repository';
import { LedgerRepository } from '../repositories/ledger.repository';

/** Applies the optional details of a request: left out = keep, null = clear. */
const withDetails = (base: BuyerData, dto: BuyerDetailsDto): BuyerData => ({
  ...base,
  ...(dto.mobile !== undefined ? { mobile: dto.mobile } : {}),
  ...(dto.address !== undefined ? { address: dto.address } : {}),
  ...(dto.openingBalance !== undefined ? { openingBalance: toFixedString(dto.openingBalance, 2) } : {}),
});

/** A class instance: @FinanceField() is read from the class. */
export const buyerView = (b: BuyerRow): BuyerResponse =>
  Object.assign(new BuyerResponse(), {
    id: b.id,
    ...b.data,
    version: b.version,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  });

/** Buyers of the tenant, shared by its farms (FR-SAL-02; wireframe M-85). */
@Injectable()
export class BuyersService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly buyers: BuyersRepository,
    private readonly ledger: LedgerRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListBuyersQuery): Promise<Page<BuyerResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await this.db.run(toDbContext(ctx), (tx) =>
      this.buyers.page(tx, { tenantId, type: query.type }, limit, after),
    );
    const page = toPage(rows, limit, (b) => ({ key: b.createdAt.toISOString(), id: b.id }));
    return { ...page, items: page.items.map(buyerView) };
  }

  async get(ctx: RequestContext, id: string): Promise<BuyerResponse> {
    const tenantId = tenantOf(ctx);
    const buyer = await this.db.run(toDbContext(ctx), (tx) => this.buyers.find(tx, tenantId, id));
    if (!buyer) throw new DomainError('NOT_FOUND');
    return buyerView(buyer);
  }

  /** For the sync: a buyer made offline may still be on its way, so the record is sent again. */
  async assertArrived(ctx: RequestContext, id: string, field: string): Promise<void> {
    const tenantId = tenantOf(ctx);
    const buyer = await this.db.run(toDbContext(ctx), (tx) => this.buyers.find(tx, tenantId, id));
    if (!buyer) throw new DomainError('PARENT_MISSING', [{ field, issue: 'notFound' }]);
  }

  async create(ctx: RequestContext, dto: CreateBuyerDto): Promise<BuyerResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = withDetails(
      { type: dto.type, name: dto.name.trim(), mobile: null, address: null, openingBalance: '0.00' },
      dto,
    );
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.buyers.find(tx, tenantId, id);
        if (existing && !sameContent(existing.data, data)) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        const row = { id, tenantId, createdBy: ctx.userId, createdAt: now, data };
        return buyerView(existing ?? (await this.buyers.create(tx, row)));
      }),
    );
  }

  async update(
    ctx: RequestContext,
    id: string,
    dto: UpdateBuyerDto,
    version: number,
  ): Promise<BuyerResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const old = await this.buyers.getForUpdate(tx, tenantId, id);
      if (!old) throw new DomainError('NOT_FOUND');
      if (old.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: old.version },
        ]);
      }
      const base = { ...old.data, type: dto.type ?? old.data.type, name: dto.name?.trim() ?? old.data.name };
      const data = withDetails(base, dto);
      if (sameContent(old.data, data)) return buyerView(old);
      const due = (await this.ledger.openingDues(tx, tenantId, id)).get(id) ?? '0';
      const settled = toDecimal(old.data.openingBalance).minus(toDecimal(due));
      if (toDecimal(data.openingBalance).lessThan(settled)) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'openingBalance', issue: 'belowPaid' }]);
      }
      return buyerView(await this.buyers.update(tx, id, data));
    });
  }
}
