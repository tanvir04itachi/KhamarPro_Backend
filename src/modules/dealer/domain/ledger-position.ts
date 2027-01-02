import { isUUID } from 'class-validator';

import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';

/** Lines sort by day, then by when they were written down. */
export interface LedgerPosition {
  readonly day: string;
  readonly createdAt: Date;
  readonly id: string;
}

export const toPosition = ({ day, createdAt, id }: LedgerPosition): CursorPosition => ({
  key: `${day} ${createdAt.toISOString()}`,
  id,
});

/** The cursor is client input. */
export function fromPosition(after: CursorPosition): LedgerPosition {
  const [day = '', at = ''] = String(after.key).split(' ');
  const createdAt = new Date(at);
  if (!LocalDate.tryParse(day) || Number.isNaN(createdAt.getTime()) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { day, createdAt, id: after.id };
}
