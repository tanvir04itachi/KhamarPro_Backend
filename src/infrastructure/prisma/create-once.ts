import { Prisma } from '@prisma/client';

import { DomainError } from '../../shared/errors/domain-error';

/**
 * Creates a row under a client-generated id exactly once (FR-SYN-03, APIEndpoint §2): the same content
 * again returns the first row, other content under the id is 409 DUPLICATE_CLIENT_ID. `attempt` runs in
 * its own transaction and first looks for the id; it runs a second time when a parallel request (or
 * another tenant, whose rows are invisible here) took the id in between.
 */
export async function createOnce<T>(attempt: () => Promise<T>): Promise<T> {
  const isTaken = (error: unknown): boolean =>
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  try {
    return await attempt();
  } catch (error) {
    if (!isTaken(error)) throw error;
  }
  try {
    return await attempt();
  } catch (error) {
    if (isTaken(error)) throw new DomainError('DUPLICATE_CLIENT_ID', [{ field: 'id', issue: 'taken' }]);
    throw error;
  }
}

/** Same content, whatever the key order (JSONB does not keep it). */
export function sameContent(a: object, b: object): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  // A Date has no entries of its own, so any two would look the same.
  if (value instanceof Date) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
