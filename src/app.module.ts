import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import {
  ConsentGuard,
  FarmScopeGuard,
  JwtAuthGuard,
  RolesGuard,
  TenantContextGuard,
  TenantContextInterceptor,
} from './common/auth';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { ConfigModule } from './config/config.module';
import { type AppConfig } from './config/configuration';
import { ClockModule } from './infrastructure/clock/clock.module';
import { HealthModule } from './infrastructure/health/health.module';
import { LoggingModule } from './infrastructure/logging/logging.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { QueueModule } from './infrastructure/queue';
import { RedisModule } from './infrastructure/redis/redis.module';
import { StorageModule } from './infrastructure/storage';
import { PdfModule } from './integrations/pdf';
import { PushModule } from './integrations/push';
import { SmsModule } from './integrations/sms/sms.module';
import { AlertThresholdsModule } from './modules/alert-thresholds';
import { AlertsModule } from './modules/alerts';
import { BatchesModule } from './modules/batches';
import { CatalogModule } from './modules/catalog';
import { ConsentsModule } from './modules/consents';
import { DailyRecordsModule } from './modules/daily-records';
import { DealerModule } from './modules/dealer';
import { DealerAccountsModule } from './modules/dealer-accounts';
import { FarmsModule } from './modules/farms';
import { FinanceModule } from './modules/finance';
import { IdentityModule } from './modules/identity/identity.module';
import { HealthRecordsModule } from './modules/health';
import { InventoryModule } from './modules/inventory';
import { MediaModule } from './modules/media';
import { NotificationsModule } from './modules/notifications';
import { PaymentsModule } from './modules/payments';
import { SalesModule } from './modules/sales';
import { SamplingModule } from './modules/sampling';
import { SuppliersModule } from './modules/suppliers';
import { SyncModule } from './modules/sync';
import { TenancyModule } from './modules/tenancy';

/**
 * Root module (modular monolith). Feature modules from src/modules are added step by step from B08.
 * The same module serves the api, worker and scheduler roles (PROCESS_ROLES).
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule.forRoot(config),
        ClockModule,
        PrismaModule,
        RedisModule,
        QueueModule,
        HealthModule,
        StorageModule,
        PdfModule,
        PushModule,
        SmsModule,
        IdentityModule,
        AlertThresholdsModule,
        AlertsModule,
        BatchesModule,
        CatalogModule,
        ConsentsModule,
        DailyRecordsModule,
        DealerModule,
        DealerAccountsModule,
        FarmsModule,
        FinanceModule,
        HealthRecordsModule,
        InventoryModule,
        MediaModule,
        NotificationsModule,
        PaymentsModule,
        SalesModule,
        SamplingModule,
        SuppliersModule,
        SyncModule,
        TenancyModule,
      ],
      // Guards run in this order (KhamarProBackendArchitecture §5): token, tenant context, role, farm, consent.
      providers: [
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: TenantContextGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: FarmScopeGuard },
        { provide: APP_GUARD, useClass: ConsentGuard },
        { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
      ],
    };
  }
}
