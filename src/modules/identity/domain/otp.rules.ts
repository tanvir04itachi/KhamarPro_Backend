/**
 * OTP rules (SecurityAndAccessControl §2.1, APIEndpoint §3.1 and §35). Pure functions: the caller
 * passes the current time and the counts it read from otp_request.
 */
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_AFTER_SEC = 60;
export const OTP_LIMIT_PER_MOBILE = 3;
export const OTP_MOBILE_WINDOW_SEC = 10 * 60;
export const OTP_LIMIT_PER_IP = 10;
export const OTP_IP_WINDOW_SEC = 60 * 60;
/** How long a verified number may take to finish signup (signupToken lifetime). */
export const SIGNUP_WINDOW_SEC = 15 * 60;

export interface OtpRequestCounts {
  /** Requests for this mobile inside OTP_MOBILE_WINDOW_SEC. */
  readonly forMobile: number;
  /** Requests from this IP inside OTP_IP_WINDOW_SEC (0 when the IP is unknown). */
  readonly forIp: number;
  /** When the newest request for this mobile was made, if any. */
  readonly lastForMobileAt: Date | null;
  /** The oldest request for this mobile inside the window, if any. */
  readonly oldestForMobileAt: Date | null;
  /** The oldest request from this IP inside the window, if any. */
  readonly oldestForIpAt: Date | null;
}

/** Seconds the caller must wait before another OTP may be sent, or 0 when it may be sent now. */
export function otpRetryAfterSec(counts: OtpRequestCounts, now: Date): number {
  const waits: number[] = [];
  const secondsUntil = (from: Date | null, windowSec: number): number =>
    from ? Math.max(1, Math.ceil((from.getTime() + windowSec * 1000 - now.getTime()) / 1000)) : 1;
  if (counts.lastForMobileAt) {
    const since = (now.getTime() - counts.lastForMobileAt.getTime()) / 1000;
    if (since < OTP_RESEND_AFTER_SEC) waits.push(Math.ceil(OTP_RESEND_AFTER_SEC - since));
  }
  if (counts.forMobile >= OTP_LIMIT_PER_MOBILE) {
    waits.push(secondsUntil(counts.oldestForMobileAt, OTP_MOBILE_WINDOW_SEC));
  }
  if (counts.forIp >= OTP_LIMIT_PER_IP) {
    waits.push(secondsUntil(counts.oldestForIpAt, OTP_IP_WINDOW_SEC));
  }
  return waits.length === 0 ? 0 : Math.max(...waits);
}

export interface OtpState {
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly attempts: number;
}

export type OtpUsability = 'USABLE' | 'EXPIRED' | 'USED_UP';

/** Whether a code may still be checked against this OTP. */
export function otpUsability(otp: OtpState, now: Date): OtpUsability {
  if (otp.consumedAt !== null || otp.attempts >= OTP_MAX_ATTEMPTS) return 'USED_UP';
  if (otp.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
  return 'USABLE';
}
