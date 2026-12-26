/**
 * Bangladesh mobile numbers (SRS §1.4: farmers log in with their mobile number). Stored as E.164
 * (+8801XXXXXXXXX, operator digit 3–9). Clients may send the local form; it is normalised here.
 */
const BD_MOBILE_E164 = /^\+8801[3-9]\d{8}$/;

/** "01712-345678", "8801712345678" or "+8801712345678" → "+8801712345678"; null when not a BD mobile. */
export function normalizeBdMobile(input: string): string | null {
  const compact = input.replace(/[\s-]/g, '');
  let e164: string;
  if (compact.startsWith('+')) e164 = compact;
  else if (compact.startsWith('880')) e164 = `+${compact}`;
  else if (compact.startsWith('01')) e164 = `+88${compact}`;
  else return null;
  return BD_MOBILE_E164.test(e164) ? e164 : null;
}

export function isBdMobile(value: unknown): value is string {
  return typeof value === 'string' && BD_MOBILE_E164.test(value);
}
