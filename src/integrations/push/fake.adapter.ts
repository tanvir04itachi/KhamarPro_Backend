import { Logger } from '@nestjs/common';

import { type PushMessage, type PushPort, type PushResult } from './push.port';

/** Local and test only (refused in production): keeps the messages and prints their text to the log. */
export class FakePushAdapter implements PushPort {
  private readonly logger = new Logger('FakePush');
  private readonly sent: PushMessage[] = [];
  private readonly failures: { readonly token: string; readonly error: Error }[] = [];

  send(message: PushMessage): Promise<PushResult> {
    const at = this.failures.findIndex((f) => f.token === message.token);
    const [failure] = at === -1 ? [] : this.failures.splice(at, 1);
    if (failure) return Promise.reject(failure.error);
    this.sent.push(message);
    this.logger.log(`Dev push (not sent): ${message.title} | ${message.body}`);
    return Promise.resolve({ providerId: `fake-${this.sent.length}` });
  }

  /** Messages sent so far, oldest first (tests). */
  messages(): readonly PushMessage[] {
    return this.sent;
  }

  /** The next message to this token fails (tests). */
  failNext(token: string, error: Error): void {
    this.failures.push({ token, error });
  }
}
