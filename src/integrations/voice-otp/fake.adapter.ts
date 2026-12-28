import { Logger } from '@nestjs/common';

import { maskMobile } from '../../infrastructure/logging/redaction';
import { type VoiceOtpCall, type VoiceOtpPort, type VoiceOtpResult } from './voice-otp.port';

/** Local and test only: keeps calls in memory and places none. The code is never logged. */
export class FakeVoiceOtpAdapter implements VoiceOtpPort {
  private readonly logger = new Logger('FakeVoiceOtp');
  private readonly placed: VoiceOtpCall[] = [];

  call(request: VoiceOtpCall): Promise<VoiceOtpResult> {
    this.placed.push(request);
    this.logger.log(`Voice OTP call not placed (fake) to ${maskMobile(request.to)}`);
    return Promise.resolve({ providerId: `fake-voice-${this.placed.length}` });
  }

  /** Calls placed so far, oldest first (tests). */
  calls(): readonly VoiceOtpCall[] {
    return this.placed;
  }
}
