import { Injectable, type OnModuleInit } from '@nestjs/common';

import { JobRegistry } from '../../../infrastructure/queue';
import { DeliveryService } from '../services/delivery.service';
import { NoticeDispatchService } from '../services/notice-dispatch.service';

/** `notify-alert`, `notify-push` and `notify-sms`. Each channel has a queue, so that none holds up another. */
@Injectable()
export class NotifyProcessor implements OnModuleInit {
  constructor(
    private readonly jobs: JobRegistry,
    private readonly dispatch: NoticeDispatchService,
    private readonly delivery: DeliveryService,
  ) {}

  onModuleInit(): void {
    this.jobs.register('notify-alert', (j) => this.dispatch.dispatch(j.tenantId, j.alertId, j.reason));
    this.jobs.register('notify-push', (j) => this.delivery.sendPush(j.tenantId, j.notificationId));
    this.jobs.register('notify-sms', (j) => this.delivery.sendSms(j.tenantId, j.notificationId));
  }
}
