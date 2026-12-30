import { Injectable } from '@nestjs/common';

import { type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService, type TxClient } from '../../../infrastructure/prisma';
import { DomainError } from '../../../shared/errors/domain-error';
import { SuppliersRepository } from '../repositories/suppliers.repository';

/** Which suppliers exist, for the modules whose records name one. */
@Injectable()
export class SupplierDirectoryService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly suppliers: SuppliersRepository,
  ) {}

  async assertExists(tx: TxClient, tenantId: string, id: string, field: string): Promise<void> {
    if (!(await this.suppliers.find(tx, tenantId, id))) {
      throw new DomainError('VALIDATION_FAILED', [{ field, issue: 'notFound' }]);
    }
  }

  /** For the sync: a supplier made offline may still be on its way, so the record is sent again. */
  async assertArrived(ctx: RequestContext, id: string, field: string): Promise<void> {
    const { tenantId } = ctx;
    const found =
      tenantId && (await this.db.run(toDbContext(ctx), (tx) => this.suppliers.find(tx, tenantId, id)));
    if (!found) throw new DomainError('PARENT_MISSING', [{ field, issue: 'notFound' }]);
  }
}
