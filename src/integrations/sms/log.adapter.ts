import { Logger } from '@nestjs/common';

import { maskMobile } from '../../infrastructure/logging/redaction';
import { type SmsMessage, type SmsPort, type SmsResult } from './sms.port';

/** Sends nothing and logs a masked summary without the text (no OTP ever reaches this log). */
export class LogSmsAdapter implements SmsPort {
  private readonly logger = new Logger('LogSms');
  private count = 0;

  send(message: SmsMessage): Promise<SmsResult> {
    this.count += 1;
    this.logger.log(
      { purpose: message.purpose, chars: message.text.length },
      `SMS not sent (SMS_PROVIDER=log) to ${maskMobile(message.to)}`,
    );
    return Promise.resolve({ providerId: `log-${this.count}` });
  }
}
