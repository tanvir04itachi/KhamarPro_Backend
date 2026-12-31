import { Module } from '@nestjs/common';

import { AlertsModule } from '../alerts';
import { IdentityModule } from '../identity';
import { NotificationsController } from './controllers/notifications.controller';
import { NotifyProcessor } from './processors/notify.processor';
import { NotificationsRepository } from './repositories/notifications.repository';
import { PreferencesRepository } from './repositories/preferences.repository';
import { SmsUsageRepository } from './repositories/sms-usage.repository';
import { DeliveryService } from './services/delivery.service';
import { NoticeDispatchService } from './services/notice-dispatch.service';
import { NotificationsCleanup } from './services/notifications.cleanup';
import { NotificationsService } from './services/notifications.service';

/** Tells people about alerts by push, SMS and in the app (B27; DetailedFolderArchitecture: notifications/). */
@Module({
  imports: [AlertsModule, IdentityModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsRepository,
    PreferencesRepository,
    SmsUsageRepository,
    DeliveryService,
    NoticeDispatchService,
    NotificationsCleanup,
    NotificationsService,
    NotifyProcessor,
  ],
})
export class NotificationsModule {}
