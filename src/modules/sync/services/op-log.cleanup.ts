import { Injectable, type OnModuleInit } from '@nestjs/common';

import { SYSTEM_DB, TenantPrismaService } from '../../../infrastructure/prisma';
import { CleanupService, daysBefore, deleteAll } from '../../../infrastructure/queue';
import { SyncRepository } from '../repositories/sync.repository';

/** The op log answers DUPLICATE for 30 days (SyncProtocol §14). */
const KEEP_DAYS = 30;

@Injectable()
export class OpLogCleanup implements OnModuleInit {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly sync: SyncRepository,
    private readonly cleanup: CleanupService,
  ) {}

  onModuleInit(): void {
    this.cleanup.register('sync_op_log', (now) =>
      deleteAll((limit) =>
        this.db.run(SYSTEM_DB, (tx) => this.sync.deleteOpsBefore(tx, daysBefore(now, KEEP_DAYS), limit)),
      ),
    );
  }
}
