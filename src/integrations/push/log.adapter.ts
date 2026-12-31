import { Logger } from '@nestjs/common';

import { type PushMessage, type PushPort, type PushResult } from './push.port';

/** Sends nothing and logs that there was a message, without its text. */
export class LogPushAdapter implements PushPort {
  private readonly logger = new Logger('LogPush');
  private count = 0;

  send(message: PushMessage): Promise<PushResult> {
    this.count += 1;
    this.logger.log({ urgent: message.urgent }, 'Push not sent (PUSH_PROVIDER=log)');
    return Promise.resolve({ providerId: `log-${this.count}` });
  }
}
