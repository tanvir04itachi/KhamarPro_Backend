import { Injectable } from '@nestjs/common';
import { type LateApprovalStatus, type Prisma } from '@prisma/client';

import { afterPosition, type TxClient } from '../../../infrastructure/prisma';
import { type CursorPosition } from '../../../shared/pagination/cursor';
import { type BatchScope, inBatchScope } from '../../batches';

const WITH_BATCH = {
  batch: { select: { code: true, name: true, farmId: true, unitId: true } },
} satisfies Prisma.LateEntryApprovalInclude;
export type ApprovalRow = Prisma.LateEntryApprovalGetPayload<{ include: typeof WITH_BATCH }>;

/** late_entry_approval access (BR-05). Runs in the caller's RLS context. */
@Injectable()
export class LateApprovalsRepository {
  async create(
    db: TxClient,
    approval: {
      readonly id: string;
      readonly tenantId: string;
      readonly entryId: string;
      readonly batchId: string;
      readonly status: LateApprovalStatus;
      readonly requestedBy: string;
      readonly decidedBy: string | null;
      readonly decidedAt: Date | null;
      readonly createdAt: Date;
    },
  ): Promise<void> {
    await db.lateEntryApproval.create({ data: approval });
  }

  async find(db: TxClient, tenantId: string, id: string): Promise<ApprovalRow | null> {
    return db.lateEntryApproval.findFirst({ where: { tenantId, id }, include: WITH_BATCH });
  }

  async decide(
    db: TxClient,
    id: string,
    decision: {
      readonly status: LateApprovalStatus;
      readonly note: string | null;
      readonly decidedBy: string;
      readonly decidedAt: Date;
    },
  ): Promise<ApprovalRow> {
    return db.lateEntryApproval.update({ where: { id }, data: decision, include: WITH_BATCH });
  }

  /** Oldest first. Returns one row more than `limit`. */
  async page(
    db: TxClient,
    where: { readonly tenantId: string; readonly status: LateApprovalStatus; readonly scope: BatchScope },
    limit: number,
    after: CursorPosition | null,
  ): Promise<ApprovalRow[]> {
    return db.lateEntryApproval.findMany({
      where: {
        tenantId: where.tenantId,
        status: where.status,
        batch: inBatchScope(where.scope),
        ...(after ? { OR: afterPosition(after) } : {}),
      },
      include: WITH_BATCH,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
  }
}
