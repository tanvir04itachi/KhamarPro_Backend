import { DomainError } from '../errors/domain-error';

/** Cursor pagination (APIEndpoint §1.3): ?limit=50&cursor=<opaque>, limit ≤ 200. */
export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

/** Position after the last row of a page: its sort key and its id as a tie-breaker. */
export interface CursorPosition {
  readonly key: string | number;
  readonly id: string;
}

export function encodeCursor(position: CursorPosition): string {
  return Buffer.from(JSON.stringify([position.key, position.id]), 'utf8').toString('base64url');
}

/** Decodes an opaque cursor; a malformed one is a client error (400 VALIDATION_FAILED). */
export function decodeCursor(cursor: string): CursorPosition {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      (typeof value[0] === 'string' || typeof value[0] === 'number') &&
      typeof value[1] === 'string'
    ) {
      return { key: value[0], id: value[1] };
    }
  } catch {
    // fall through
  }
  throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
}

/** Clamps a requested page size to 1…200 (default 50). */
export function pageLimit(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return DEFAULT_PAGE_LIMIT;
  return Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.trunc(requested)));
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
  readonly limit: number;
}

/**
 * Builds a page from rows fetched with `limit + 1`: the extra row only tells us a next page exists.
 */
export function toPage<T>(
  rows: readonly T[],
  limit: number,
  positionOf: (row: T) => CursorPosition,
): Page<T> {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor = rows.length > limit && last !== undefined ? encodeCursor(positionOf(last)) : null;
  return { items, nextCursor, limit };
}
