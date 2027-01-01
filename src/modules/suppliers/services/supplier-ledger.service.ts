import { Inject, Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { dhakaDate, sum, toFixedString } from '../../../shared/money';
import { pageLimit } from '../../../shared/pagination/cursor';
import { CLOCK, type Clock } from '../../../shared/time/clock';
import {
  DuesService,
  farmsOf,
  largestFirst,
  NO_DUES,
  type PartyDues,
  tenantOf,
  totalDues,
} from '../../payments';
import {
  SUPPLIER_LINES,
  SupplierAccountResponse,
  type SupplierAgingQuery,
  SupplierAgingResponse,
  SupplierDuesResponse,
  SupplierLedgerLineResponse,
  type SupplierLedgerQuery,
  SupplierLedgerResponse,
} from '../dto/supplier-ledger.dto';
import { type SupplierRow, SuppliersRepository } from '../repositories/suppliers.repository';

const MAX_SUPPLIERS = 200;

/** What is owed to suppliers, how old it is and how it came about (FR-FIN-04, -08; wireframes M-88, W-44). */
@Injectable()
export class SupplierLedgerService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly suppliers: SuppliersRepository,
    private readonly ledger: DuesService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async aging(ctx: RequestContext, query: SupplierAgingQuery): Promise<SupplierAgingResponse> {
    const tenantId = tenantOf(ctx);
    const today = dhakaDate(this.clock.now());
    const farmIds = farmsOf(ctx, query.farmId);
    return this.db.run(toDbContext(ctx), async (tx) => {
      const scope = { tenantId, partyType: 'SUPPLIER', partyId: null, farmIds } as const;
      const dues = await this.ledger.dues(tx, scope, today);
      const largest = largestFirst(dues, MAX_SUPPLIERS);
      const rows = await this.suppliers.findMany(
        tx,
        tenantId,
        largest.map(([id]) => id),
      );
      const all = [...dues.values()];
      return Object.assign(new SupplierAgingResponse(), {
        asOf: today.toString(),
        complete: farmIds === null,
        suppliers: largest.flatMap(([id, own]) => {
          const supplier = rows.get(id);
          return supplier ? [Object.assign(new SupplierAccountResponse(), account(supplier, own))] : [];
        }),
        supplierCount: dues.size,
        totals: Object.assign(new SupplierDuesResponse(), totalDues(all.map((d) => d.dues)), {
          overdue: toFixedString(sum(all.map((d) => d.overdue)), 2),
        }),
      });
    });
  }

  async of(
    ctx: RequestContext,
    supplierId: string,
    query: SupplierLedgerQuery,
  ): Promise<{
    readonly ledger: SupplierLedgerResponse;
    readonly nextCursor: string | null;
    readonly limit: number;
  }> {
    const tenantId = tenantOf(ctx);
    const today = dhakaDate(this.clock.now());
    const limit = pageLimit(query.limit);
    const farmIds = farmsOf(ctx, query.farmId);
    const complete = farmIds === null;
    return this.db.run(toDbContext(ctx), async (tx) => {
      const supplier = await this.suppliers.find(tx, tenantId, supplierId);
      if (!supplier) throw new DomainError('NOT_FOUND');
      const scope = { tenantId, partyType: 'SUPPLIER', partyId: supplierId, farmIds } as const;
      const openingBalance = complete ? supplier.data.openingBalance : '0.00';
      const dues = (await this.ledger.dues(tx, scope, today)).get(supplierId) ?? NO_DUES;
      const page = await this.ledger.lines(tx, scope, openingBalance, limit, query.cursor);
      const lines = page.items.map(({ day, rank, productType: _product, qtyUnits: _qty, ...line }) =>
        Object.assign(new SupplierLedgerLineResponse(), { type: SUPPLIER_LINES[rank], date: day, ...line }),
      );
      const ledger = Object.assign(new SupplierLedgerResponse(), account(supplier, dues), {
        asOf: today.toString(),
        complete,
        openingBalance,
        lines,
      });
      return { ledger, nextCursor: page.nextCursor, limit: page.limit };
    });
  }
}

const account = (
  { id, data }: SupplierRow,
  { dues, overdue, oldestDueOn }: PartyDues,
): SupplierAccountResponse => ({
  supplierId: id,
  supplierName: data.name,
  supplierType: data.type,
  mobile: data.mobile,
  ...dues,
  overdue,
  oldestDueOn,
});
