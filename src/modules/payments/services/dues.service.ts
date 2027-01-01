import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { type TxClient } from '../../../infrastructure/prisma';
import { dueAging } from '../../../shared/calculations';
import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, sum, toDecimal, toFixedString } from '../../../shared/money';
import { type CursorPosition, decodeCursor, type Page, toPage } from '../../../shared/pagination/cursor';
import {
  LedgerRepository,
  type LedgerLine,
  type LedgerScope,
  type LinePosition,
} from '../repositories/ledger.repository';

/** What is owed: openingDue + the three ages − advance. */
export interface Dues {
  readonly balance: string;
  readonly openingDue: string;
  readonly days0To30: string;
  readonly days31To60: string;
  readonly over60: string;
  readonly advance: string;
}

export interface PartyDues {
  readonly dues: Dues;
  /** The part whose agreed day of payment has passed. */
  readonly overdue: string;
  /** The day of the oldest sale or purchase that is not paid. */
  readonly oldestDueOn: string | null;
}

/** The sums and lines of the ledgers of buyers and suppliers (FR-SAL-02, FR-FIN-04). */
@Injectable()
export class DuesService {
  constructor(private readonly ledger: LedgerRepository) {}

  /** Only who has a debt or an advance. */
  async dues(tx: TxClient, scope: LedgerScope, today: LocalDate): Promise<Map<string, PartyDues>> {
    const open = await this.ledger.openDues(tx, scope);
    const advances = await this.ledger.advances(tx, scope);
    const openings =
      scope.farmIds === null ? await this.ledger.openingDues(tx, scope) : new Map<string, string>();
    const openOf = new Map<string, (typeof open)[number][]>();
    for (const o of open) openOf.set(o.partyId, [...(openOf.get(o.partyId) ?? []), o]);
    const ids = new Set([...openOf.keys(), ...advances.keys(), ...openings.keys()]);
    return new Map(
      [...ids].map((id) => {
        const own = openOf.get(id) ?? [];
        const { days0To30, days31To60, over60 } = dueAging(own, today);
        const openingDue = toDecimal(openings.get(id) ?? 0);
        const advance = toDecimal(advances.get(id) ?? 0);
        const late = own.filter((o) => o.dueDate?.isBefore(today));
        return [
          id,
          {
            dues: {
              balance: toFixedString(
                openingDue.plus(days0To30).plus(days31To60).plus(over60).minus(advance),
                2,
              ),
              openingDue: toFixedString(openingDue, 2),
              days0To30: toFixedString(days0To30, 2),
              days31To60: toFixedString(days31To60, 2),
              over60: toFixedString(over60, 2),
              advance: toFixedString(advance, 2),
            },
            overdue: toFixedString(sum(late.map((o) => o.due)), 2),
            oldestDueOn: own.map((o) => o.date.toString()).sort()[0] ?? null,
          },
        ];
      }),
    );
  }

  /** What is left of one opening balance. */
  async openingDue(tx: TxClient, scope: Omit<LedgerScope, 'farmIds'> & { partyId: string }): Promise<string> {
    return (await this.ledger.openingDues(tx, scope)).get(scope.partyId) ?? '0.00';
  }

  /** An opening balance cannot go below what payments have settled of it. */
  async assertOpeningCovers(
    tx: TxClient,
    scope: Omit<LedgerScope, 'farmIds'> & { partyId: string },
    from: string,
    to: string,
  ): Promise<void> {
    const settled = toDecimal(from).minus(toDecimal(await this.openingDue(tx, scope)));
    if (toDecimal(to).lessThan(settled)) {
      throw new DomainError('VALIDATION_FAILED', [{ field: 'openingBalance', issue: 'belowPaid' }]);
    }
  }

  /** Newest first, with the balance after each line. */
  async lines(
    tx: TxClient,
    scope: LedgerScope & { readonly partyId: string },
    openingBalance: string,
    limit: number,
    cursor: string | undefined,
  ): Promise<Page<LedgerLine>> {
    const after = cursor ? positionOf(decodeCursor(cursor)) : null;
    const rows = await this.ledger.lines(tx, scope, openingBalance, limit, after);
    return toPage(rows, limit, (l) => ({ key: `${l.day}:${l.rank}`, id: l.id }));
  }
}

export const NO_DUES: PartyDues = { dues: totalDues([]), overdue: '0.00', oldestDueOn: null };

export function totalDues(all: readonly Dues[]): Dues {
  const of = (key: keyof Dues): string => toFixedString(sum(all.map((d) => d[key])), 2);
  return {
    balance: of('balance'),
    openingDue: of('openingDue'),
    days0To30: of('days0To30'),
    days31To60: of('days31To60'),
    over60: of('over60'),
    advance: of('advance'),
  };
}

/** The largest balances first. */
export const largestFirst = (dues: ReadonlyMap<string, PartyDues>, limit: number): [string, PartyDues][] =>
  [...dues]
    .sort(
      ([a, x], [b, y]) => toDecimal(y.dues.balance).comparedTo(toDecimal(x.dues.balance)) || (a < b ? -1 : 1),
    )
    .slice(0, limit);

/** The line of a cursor. The cursor is client input. */
function positionOf({ key, id }: CursorPosition): LinePosition {
  const [day = '', rank] = String(key).split(':');
  if (!LocalDate.tryParse(day) || (rank !== '0' && rank !== '1') || !isUUID(id)) {
    throw new DomainError('VALIDATION_FAILED', [{ field: 'cursor', issue: 'invalid' }]);
  }
  return { day, rank: Number(rank), id };
}
