import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { CatalogService } from '../../catalog';
import {
  type CreateItemDto,
  type ItemDetailsDto,
  type ItemResponse,
  type ListItemsQuery,
  type UpdateItemDto,
} from '../dto/item.dto';
import { type ItemData, type ItemRow, ItemsRepository } from '../repositories/items.repository';

/** Applies the optional details of a request: left out = keep, null = clear. */
const withDetails = (base: ItemData, dto: ItemDetailsDto): ItemData => ({
  ...base,
  ...(dto.packSizeKg !== undefined ? { packSizeKg: dto.packSizeKg && toFixedString(dto.packSizeKg, 3) } : {}),
  ...(dto.dosesPerVial !== undefined ? { dosesPerVial: dto.dosesPerVial } : {}),
  ...(dto.productId !== undefined ? { productId: dto.productId?.toLowerCase() ?? null } : {}),
  ...(dto.withdrawalDays !== undefined ? { withdrawalDays: dto.withdrawalDays } : {}),
  ...(dto.shelfLifeDays !== undefined ? { shelfLifeDays: dto.shelfLifeDays } : {}),
});

export const itemView = (i: ItemRow): ItemResponse => ({
  id: i.id,
  ...i.data,
  verifiedWithdrawalDays: i.verifiedWithdrawalDays,
  restricted: i.restricted,
  version: i.version,
  createdAt: i.createdAt.toISOString(),
  updatedAt: i.updatedAt.toISOString(),
});

/** The item master of the tenant, shared by its farms (FR-INV-01; wireframes M-50, W-25). */
@Injectable()
export class ItemsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly items: ItemsRepository,
    private readonly catalog: CatalogService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListItemsQuery): Promise<Page<ItemResponse>> {
    const tenantId = this.tenant(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const filter = { tenantId, category: query.category, q: query.q };
    const rows = await this.db.run(toDbContext(ctx), (tx) => this.items.page(tx, filter, limit, after));
    const page = toPage(rows, limit, (i) => ({ key: i.createdAt.toISOString(), id: i.id }));
    return { ...page, items: page.items.map(itemView) };
  }

  async get(ctx: RequestContext, id: string): Promise<ItemResponse> {
    const tenantId = this.tenant(ctx);
    const item = await this.db.run(toDbContext(ctx), (tx) => this.items.find(tx, tenantId, id));
    if (!item) throw new DomainError('NOT_FOUND');
    return itemView(item);
  }

  async create(ctx: RequestContext, dto: CreateItemDto): Promise<ItemResponse> {
    const tenantId = this.tenant(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = withDetails(
      {
        name: dto.name.trim(),
        category: dto.category,
        unit: dto.unit,
        packSizeKg: null,
        dosesPerVial: null,
        productId: null,
        withdrawalDays: null,
        shelfLifeDays: null,
      },
      dto,
    );
    await this.assertFits(data);
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.items.find(tx, tenantId, id);
        if (existing && !sameContent(existing.data, data)) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        const row = { id, tenantId, createdBy: ctx.userId, createdAt: now, data };
        return itemView(existing ?? (await this.items.create(tx, row)));
      }),
    );
  }

  async update(ctx: RequestContext, id: string, dto: UpdateItemDto, version: number): Promise<ItemResponse> {
    const tenantId = this.tenant(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.items.lock(tx, tenantId, id);
      const old = await this.items.find(tx, tenantId, id);
      if (!old) throw new DomainError('NOT_FOUND');
      if (old.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: old.version },
        ]);
      }
      const data = withDetails(
        {
          ...old.data,
          name: dto.name?.trim() ?? old.data.name,
          category: dto.category ?? old.data.category,
          unit: dto.unit ?? old.data.unit,
        },
        dto,
      );
      if (sameContent(old.data, data)) return itemView(old);
      await this.assertFits(data);
      // The stock is counted in this unit.
      if (data.unit !== old.data.unit && (await this.items.hasMoved(tx, tenantId, id))) {
        throw new DomainError('VALIDATION_FAILED', [{ field: 'unit', issue: 'hasStock' }]);
      }
      return itemView(await this.items.update(tx, id, data));
    });
  }

  private async assertFits(data: ItemData): Promise<void> {
    const invalid = (field: string, issue: string) =>
      new DomainError('VALIDATION_FAILED', [{ field, issue }]);
    // Days of feed remaining are counted in kg.
    if (data.category === 'FEED' && data.unit !== 'KG') throw invalid('unit', 'feedInKg');
    if (data.packSizeKg !== null && data.unit !== 'KG') throw invalid('packSizeKg', 'onlyForKg');
    if (data.dosesPerVial !== null && data.unit !== 'DOSE') throw invalid('dosesPerVial', 'onlyForDose');
    if (data.productId === null) return;
    const type = await this.catalog.productType(data.productId);
    if (type === null) throw invalid('productId', 'notFound');
    if (type !== data.category) throw invalid('productId', 'otherCategory');
  }

  private tenant(ctx: RequestContext): string {
    if (!ctx.tenantId)
      throw new DomainError('VALIDATION_FAILED', [{ field: 'X-Tenant-Id', issue: 'required' }]);
    return ctx.tenantId;
  }
}
