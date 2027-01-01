import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { createOnce, sameContent, TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { uuid7 } from '../../../shared/ids/uuid7';
import { toFixedString } from '../../../shared/money';
import { decodeCursor, type Page, pageLimit, toPage } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import { DuesService, tenantOf } from '../../payments';
import {
  type CreateSupplierDto,
  type ListSuppliersQuery,
  type SupplierDetailsDto,
  SupplierResponse,
  type UpdateSupplierDto,
} from '../dto/supplier.dto';
import {
  type SupplierData,
  type SupplierRow,
  SuppliersRepository,
} from '../repositories/suppliers.repository';

/** Applies the optional details of a request: left out = keep, null = clear. */
const withDetails = (base: SupplierData, dto: SupplierDetailsDto): SupplierData => ({
  ...base,
  ...(dto.mobile !== undefined ? { mobile: dto.mobile } : {}),
  ...(dto.address !== undefined ? { address: dto.address } : {}),
  ...(dto.openingBalance !== undefined ? { openingBalance: toFixedString(dto.openingBalance, 2) } : {}),
});

/** A class instance: @FinanceField() is read from the class. */
export const supplierView = (s: SupplierRow): SupplierResponse =>
  Object.assign(new SupplierResponse(), {
    id: s.id,
    ...s.data,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  });

/** Suppliers of the tenant, shared by its farms (wireframe M-88). */
@Injectable()
export class SuppliersService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly suppliers: SuppliersRepository,
    private readonly dues: DuesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(ctx: RequestContext, query: ListSuppliersQuery): Promise<Page<SupplierResponse>> {
    const tenantId = tenantOf(ctx);
    const limit = pageLimit(query.limit);
    const after = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await this.db.run(toDbContext(ctx), (tx) =>
      this.suppliers.page(tx, { tenantId, type: query.type }, limit, after),
    );
    const page = toPage(rows, limit, (s) => ({ key: s.createdAt.toISOString(), id: s.id }));
    return { ...page, items: page.items.map(supplierView) };
  }

  async get(ctx: RequestContext, id: string): Promise<SupplierResponse> {
    const tenantId = tenantOf(ctx);
    const supplier = await this.db.run(toDbContext(ctx), (tx) => this.suppliers.find(tx, tenantId, id));
    if (!supplier) throw new DomainError('NOT_FOUND');
    return supplierView(supplier);
  }

  async create(ctx: RequestContext, dto: CreateSupplierDto): Promise<SupplierResponse> {
    const tenantId = tenantOf(ctx);
    const now = this.clock.now();
    const id = dto.id?.toLowerCase() ?? uuid7(now.getTime());
    const data = withDetails(
      { type: dto.type, name: dto.name.trim(), mobile: null, address: null, openingBalance: '0.00' },
      dto,
    );
    return createOnce(() =>
      this.db.run(toDbContext(ctx), async (tx) => {
        const existing = await this.suppliers.find(tx, tenantId, id);
        if (existing && !sameContent(existing.data, data)) {
          throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
        }
        const row = { id, tenantId, createdBy: ctx.userId, createdAt: now, data };
        return supplierView(existing ?? (await this.suppliers.create(tx, row)));
      }),
    );
  }

  async update(
    ctx: RequestContext,
    id: string,
    dto: UpdateSupplierDto,
    version: number,
  ): Promise<SupplierResponse> {
    const tenantId = tenantOf(ctx);
    return this.db.run(toDbContext(ctx), async (tx) => {
      await this.suppliers.lock(tx, tenantId, id);
      const old = await this.suppliers.find(tx, tenantId, id);
      if (!old) throw new DomainError('NOT_FOUND');
      if (old.version !== version) {
        throw new DomainError('VERSION_CONFLICT', [
          { field: 'version', issue: 'stale', current: old.version },
        ]);
      }
      const base = { ...old.data, type: dto.type ?? old.data.type, name: dto.name?.trim() ?? old.data.name };
      const data = withDetails(base, dto);
      const party = { tenantId, partyType: 'SUPPLIER', partyId: id } as const;
      await this.dues.assertOpeningCovers(tx, party, old.data.openingBalance, data.openingBalance);
      return supplierView(sameContent(old.data, data) ? old : await this.suppliers.update(tx, id, data));
    });
  }
}
