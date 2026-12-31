import { Injectable, type OnModuleInit } from '@nestjs/common';

import { SYSTEM_DB, TenantPrismaService } from '../../../infrastructure/prisma';
import { CleanupService, daysBefore, deleteAll } from '../../../infrastructure/queue';
import { NotificationsRepository } from '../repositories/notifications.repository';

/** The alerts themselves stay (BackgroundJobsAndIntegrations §2). */
const KEEP_DAYS = 90;

@Injectable()
export class NotificationsCleanup implements OnModuleInit {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly notifications: NotificationsRepository,
    private readonly cleanup: CleanupService,
  ) {}

  onModuleInit(): void {
    this.cleanup.register('notification', (now) =>
      deleteAll((limit) =>
        this.db.run(SYSTEM_DB, (tx) =>
          this.notifications.deleteBefore(tx, daysBefore(now, KEEP_DAYS), limit),
        ),
      ),
    );
  }
}
