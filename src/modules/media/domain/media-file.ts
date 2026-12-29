import { DomainError } from '../../../shared/errors/domain-error';
import { mp4Seconds } from './mp4';

const MB = 1024 * 1024;

/** One chunk of an upload (APIEndpoint §27). */
export const CHUNK_BYTES = 256 * 1024;

/** What may be uploaded, up to which size (APIEndpoint §27, NFR-SEC-09). */
const MAX_BYTES = {
  'image/jpeg': 10 * MB,
  'image/png': 10 * MB,
  'image/webp': 10 * MB,
  'video/mp4': 15 * MB,
  'application/pdf': 10 * MB,
} as const;
export type MediaType = keyof typeof MAX_BYTES;

export const MAX_VIDEO_SECONDS = 30;

const isMediaType = (mime: string): mime is MediaType => Object.hasOwn(MAX_BYTES, mime);

export const isImage = (type: MediaType): boolean => type.startsWith('image/');

export const notAllowed = (issue: string, extra: Readonly<Record<string, unknown>> = {}): DomainError =>
  new DomainError('MEDIA_TYPE_NOT_ALLOWED', [{ field: 'file', issue, ...extra }]);

/** Checks what the client announces, before it sends anything. */
export function assertAnnounced(mime: string, sizeBytes: number): asserts mime is MediaType {
  if (!isMediaType(mime)) {
    throw new DomainError('MEDIA_TYPE_NOT_ALLOWED', [
      { field: 'mimeType', issue: 'isIn', allowed: Object.keys(MAX_BYTES) },
    ]);
  }
  const limit = MAX_BYTES[mime];
  if (sizeBytes > limit) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'sizeBytes', issue: 'max', limit }]);
  }
}

/** The type by the first bytes; the name and the announced type prove nothing. */
export function sniff(file: Buffer): MediaType | null {
  const text = (from: number, to: number): string => file.toString('latin1', from, to);
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(0, 5) === '%PDF-') return 'application/pdf';
  // 'qt  ' is QuickTime, which Android and most browsers cannot play.
  if (text(4, 8) === 'ftyp' && text(8, 12) !== 'qt  ') return 'video/mp4';
  return null;
}

/** The received file is what was announced, and a video is short enough. */
export function assertContent(file: Buffer, announced: MediaType): void {
  if (sniff(file) !== announced) throw notAllowed('contentMismatch');
  if (announced !== 'video/mp4') return;
  const seconds = mp4Seconds(file);
  if (seconds === null) throw notAllowed('unreadable');
  // A recorder stops a few frames after the 30th second.
  if (Math.round(seconds) > MAX_VIDEO_SECONDS)
    throw notAllowed('tooLong', { limitSeconds: MAX_VIDEO_SECONDS });
}

/** The bytes chunk `index` must have: a full chunk, or the rest of the file for the last one. */
export function chunkLength(sizeBytes: number, chunkSize: number, index: number): number {
  return Math.min(chunkSize, sizeBytes - index * chunkSize);
}

export function missingChunks(totalChunks: number, received: readonly number[]): number[] {
  const have = new Set(received);
  return Array.from({ length: totalChunks }, (_, i) => i).filter((i) => !have.has(i));
}
