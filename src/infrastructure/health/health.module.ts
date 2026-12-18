import { Module } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { HealthController } from './health.controller';
import { databaseCheck, HEALTH_CHECKS, type HealthCheck, HealthService, redisCheck } from './health.service';

@Module({
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: HEALTH_CHECKS,
      inject: [PrismaService, RedisService],
      useFactory: (prisma: PrismaService, redis: RedisService): HealthCheck[] => [
        databaseCheck(prisma),
        redisCheck(redis),
      ],
    },
  ],
})
export class HealthModule {}
