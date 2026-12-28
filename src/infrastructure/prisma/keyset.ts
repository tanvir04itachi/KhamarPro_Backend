import { isUUID } from 'class-validator';

import { DomainError } from '../../shared/errors/domain-error';
import { type CursorPosition } from '../../shared/pagination/cursor';

/** Keyset condition for `ORDER BY created_at, id`. */
export function afterPosition(after: CursorPosition): [object, object] {
  const createdAt = new Date(after.key);
  // The cursor is client input: a hand-made one must not reach the database as a bad date or uuid.
  if (Number.isNaN(createdAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return [{ createdAt: { gt: createdAt } }, { createdAt, id: { gt: after.id } }];
}
