import { isUUID } from 'class-validator';

import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type CursorPosition } from '../../../shared/pagination/cursor';

export const toColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const fromColumn = (date: Date): string => date.toISOString().slice(0, 10);

export const betweenDays = (from?: string, to?: string): { gte?: Date; lte?: Date } => ({
  ...(from === undefined ? {} : { gte: toColumn(from) }),
  ...(to === undefined ? {} : { lte: toColumn(to) }),
});

/** The day and id of a cursor for `ORDER BY <day> DESC, id DESC`. The cursor is client input. */
export function dayOf(after: CursorPosition): { readonly day: Date; readonly id: string } {
  if (typeof after.key !== 'string' || !LocalDate.tryParse(after.key) || !isUUID(after.id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { day: toColumn(after.key), id: after.id };
}
