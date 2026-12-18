import { Global, Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/configuration';
import { PrismaService } from './prisma.service';
import { READ_DB, type ReadDb, ReplicaPrismaClient } from './read-db.service';
import { TenantPrismaService } from './tenant-prisma.service';

@Global()
@Module({
  providers: [
    PrismaService,
    TenantPrismaService,
    {
      provide: READ_DB,
      inject: [APP_CONFIG, PrismaService],
      useFactory: (config: AppConfig, primary: PrismaService): ReadDb =>
        config.database.replicaUrl ? new ReplicaPrismaClient(config.database.replicaUrl) : primary,
    },
  ],
  exports: [PrismaService, TenantPrismaService, READ_DB],
})
export class PrismaModule {}
