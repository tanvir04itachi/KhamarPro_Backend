import { type OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Read-only client for long reports (CodingStandards §6). Inject it with @Inject(READ_DB).
 * At launch it points at DATABASE_REPLICA_URL. In the prototype that is unset, so the token resolves
 * to the primary PrismaService itself: no second connection pool or engine in 512 MB of RAM, and
 * launch needs no code change.
 */
export const READ_DB = Symbol('READ_DB');
export type ReadDb = PrismaClient;

export class ReplicaPrismaClient extends PrismaClient implements OnModuleDestroy {
  constructor(url: string) {
    super({ datasourceUrl: url });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
