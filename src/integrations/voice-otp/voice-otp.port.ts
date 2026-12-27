/** One voice call that reads an OTP aloud (FR-USR-08 voice fallback). */
export interface VoiceOtpCall {
  /** E.164, for example +8801712345678. */
  readonly to: string;
  /** The digits to read, for example "482913". */
  readonly code: string;
  readonly language: 'bn' | 'en';
}

export interface VoiceOtpResult {
  /** The provider's call id, or a local id for the fake adapter. */
  readonly providerId: string;
}

/**
 * Voice OTP for users whose phone cannot receive the SMS (FR-USR-08, SecurityAndAccessControl §2.4).
 * Only the interface and a fake adapter exist now; the provider adapter and POST /auth/otp/voice
 * arrive at launch, with the SMS providers.
 */
export interface VoiceOtpPort {
  call(request: VoiceOtpCall): Promise<VoiceOtpResult>;
}

export const VOICE_OTP_PORT = Symbol('VOICE_OTP_PORT');
