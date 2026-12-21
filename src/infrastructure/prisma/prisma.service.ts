import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Base Prisma client, connected as khamar_app (NOBYPASSRLS) through the transaction pooler.
 * It connects lazily on the first query, so the API can boot (and report 503 on /health) while
 * the database is unreachable. Request code must use TenantPrismaService, never this client directly.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
