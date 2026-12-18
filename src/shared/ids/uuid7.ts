import { randomBytes } from 'node:crypto';

/**
 * UUID version 7 (RFC 9562): 48-bit Unix-millisecond timestamp, then random bits. IDs sort by
 * creation time, and clients may generate them offline (DatabaseSchema §1.1, APIEndpoint §1.2).
 */
export function uuid7(nowMs: number = Date.now(), random: (n: number) => Uint8Array = randomBytes): string {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new RangeError('Invalid timestamp');
  const bytes = new Uint8Array(16);
  let ts = nowMs;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes.set(random(10), 6);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70; // version 7
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid7(value: unknown): value is string {
  return typeof value === 'string' && UUID7.test(value);
}

/** Creation time encoded in a UUID v7. */
export function uuid7Timestamp(id: string): Date {
  if (!isUuid7(id)) throw new RangeError('Not a UUID v7');
  return new Date(parseInt(id.replace(/-/g, '').slice(0, 12), 16));
}
