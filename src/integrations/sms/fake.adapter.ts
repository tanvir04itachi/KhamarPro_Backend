import { Logger } from '@nestjs/common';

import { maskMobile } from '../../infrastructure/logging/redaction';
import { type SmsMessage, type SmsPort, type SmsResult } from './sms.port';

/**
 * Local and test only (SMS_PROVIDER=fake is refused in production). Keeps messages in memory for tests
 * and prints the text to the log, so a developer can read the OTP (EnvironmentAndDeployment §1.2).
 * This is the one place where a code reaches a log, on purpose; the number is still masked.
 */
export class FakeSmsAdapter implements SmsPort {
  private readonly logger = new Logger('FakeSms');
  private readonly sent: SmsMessage[] = [];
  private readonly failures: Error[] = [];

  send(message: SmsMessage): Promise<SmsResult> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    this.sent.push(message);
    this.logger.log(`Dev SMS (not sent) to ${maskMobile(message.to)}: ${message.text}`);
    return Promise.resolve({ providerId: `fake-${this.sent.length}` });
  }

  /** Messages sent so far, oldest first (tests). */
  messages(): readonly SmsMessage[] {
    return this.sent;
  }

  /** The next message fails (tests). */
  failNext(error: Error): void {
    this.failures.push(error);
  }

  /** The newest message to a number, if any (tests). */
  lastTo(mobile: string): SmsMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === mobile);
  }
}
