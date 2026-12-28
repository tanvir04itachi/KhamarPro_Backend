/** Why a message is sent; providers and logs use it, the text never leaves the adapter. */
export type SmsPurpose = 'OTP' | 'INVITATION' | 'ALERT' | 'DIGEST' | 'PAYMENT_LINK';

export interface SmsMessage {
  /** E.164, for example +8801712345678. */
  readonly to: string;
  readonly text: string;
  readonly purpose: SmsPurpose;
}

export interface SmsResult {
  /** The provider's message id, or a local id for the fake and log adapters. */
  readonly providerId: string;
}

/**
 * Outgoing SMS (DetailedFolderArchitecture §6). Paid providers (SSL Wireless, Alpha SMS) arrive at
 * launch; until then the fake adapter (local, test) or the log adapter sends nothing.
 */
export interface SmsPort {
  send(message: SmsMessage): Promise<SmsResult>;
}

export const SMS_PORT = Symbol('SMS_PORT');
