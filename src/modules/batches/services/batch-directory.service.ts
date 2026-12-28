import { Injectable } from '@nestjs/common';

import { type BatchPlace, type BatchScopePort, type RequestContext, toDbContext } from '../../../common/auth';
import { TenantPrismaService } from '../../../infrastructure/prisma';
import { BatchesRepository } from '../repositories/batches.repository';

/** Where a batch runs, for the farm scope guard. */
@Injectable()
export class BatchDirectoryService implements BatchScopePort {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly batches: BatchesRepository,
  ) {}

  async placeOfBatch(ctx: RequestContext, batchId: string): Promise<BatchPlace | null> {
    const tenantId = ctx.tenantId;
    if (!tenantId) return null;
    return this.db.run(toDbContext(ctx), (tx) => this.batches.place(tx, tenantId, batchId));
  }
}
