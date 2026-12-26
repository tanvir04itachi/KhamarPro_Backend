import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';

/**
 * Base Prisma client, connected as khamar_app (NOBYPASSRLS) to the validated DATABASE_URL from the
 * app config (not whatever process.env holds). It connects lazily on the first query, so the API can
 * boot (and report 503 on /health) while the database is unreachable. Request code must use
 * TenantPrismaService, never this client directly.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ datasourceUrl: config.database.url });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
