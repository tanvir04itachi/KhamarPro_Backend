import { type Decimal, toDecimal, toFixedString } from '../../../shared/money';
import {
  type Balance,
  type CostingMethod,
  type Lot,
  type Move,
  type Purpose,
  StockAccount,
  type Taken,
} from './costing';

/** A movement as it was booked; `request` is the same for all movements of one request. */
export interface Booked extends Purpose {
  readonly request: string;
  readonly lotId: string | null;
  readonly qty: string;
  readonly unitCost: string;
  readonly value: string;
}

/** What one record had taken from a lot. */
export interface Part extends Taken {
  readonly purpose: Purpose;
}

/** The stock of an item on a farm just before a purchase came in, and everything since, in order. */
export interface History {
  readonly balance: Balance;
  /** Oldest first, with what they held then. */
  readonly lots: readonly Lot[];
  /**
   * In the order it was taken: what was used without stock and not covered yet, and all that the records
   * that moved something since had taken.
   */
  readonly parts: readonly Part[];
  readonly since: readonly Booked[];
}

/** The corrections that lead from the booked history to the one without the cancelled purchase. */
export interface Correction {
  readonly moves: readonly Move[];
  /** What every lot that was touched has now. */
  readonly lots: ReadonlyMap<string, string>;
  readonly balance: Balance;
  /** Batches whose feed or medicine has another cost now. */
  readonly batches: ReadonlySet<string>;
}

interface Net {
  readonly purpose: Purpose;
  readonly lotId: string | null;
  qty: Decimal;
  value: Decimal;
}

const keyOf = (refId: string, lotId: string | null): string => `${refId}:${lotId ?? ''}`;

/**
 * Works out the stock as if the lots `gone` had never come in (owner, 30 Dec 2026). Everything that
 * happened since is done again in its order with the lots that are left, so what was used gets the cost it
 * would have had. What only the cancelled goods covered is used without stock again, until a corrected bill
 * covers it. A treatment keeps the lot it took from, where that lot is still there: a member may have chosen it.
 */
export function withoutLots(method: CostingMethod, history: History, gone: ReadonlySet<string>): Correction {
  const { since, parts } = history;
  const owed = parts.filter((p) => p.lotId === null);
  const account = new StockAccount(method, history.balance, history.lots, owed);
  const before = new Map(
    parts.map((p): [string, Net] => [
      keyOf(p.purpose.refId, p.lotId),
      { purpose: p.purpose, lotId: p.lotId, qty: toDecimal(p.qty), value: toDecimal(p.value) },
    ]),
  );
  const receipts = receiptsIn(history);
  // A purchase that was cancelled since: it never came in either.
  const cancelled = new Set(since.flatMap((m) => (isReversal(m) && m.lotId ? [m.lotId] : [])));
  const uses = since.filter((m) => !receipts.has(m) && m.type !== 'PURCHASE');
  const own = (refId: string): Taken[] =>
    [...addMoves(copy(before), account.moves).values()]
      .filter((n) => n.purpose.refId === refId && !n.qty.isZero())
      .map((n) => ({ lotId: n.lotId, qty: toFixedString(n.qty, 3), value: toFixedString(n.value, 2) }));

  for (const moves of inRequests(since)) {
    for (const m of moves) {
      if (!receipts.has(m) || m.lotId === null || gone.has(m.lotId) || cancelled.has(m.lotId)) continue;
      account.receive(purposeOf(m), { id: m.lotId, qty: m.qty, unitCost: m.unitCost, value: m.value });
    }
    const used = moves.filter((m) => uses.includes(m));
    for (const refId of new Set(used.map((m) => m.refId))) {
      const ofRecord = used.filter((m) => m.refId === refId);
      const [first] = ofRecord;
      const qty = ofRecord.reduce((all, m) => all.minus(toDecimal(m.qty)), toDecimal(0));
      // Nothing: goods that came in covered what it had used without stock. That happens by itself.
      if (!first || qty.isZero()) continue;
      const purpose = purposeOf(ofRecord.find((m) => m.reason !== null) ?? first);
      if (qty.isNegative()) {
        account.giveBack(purpose, own(refId), toFixedString(qty.negated(), 3));
        continue;
      }
      let rest = qty;
      for (const m of ofRecord) {
        if (m.refType !== 'HEALTH_EVENT' || m.lotId === null || !m.qty.startsWith('-')) continue;
        const left = toDecimal(account.leftIn(m.lotId));
        const wanted = toDecimal(m.qty).negated();
        const part = [left, wanted, rest].reduce((a, b) => (b.lessThan(a) ? b : a));
        if (part.isZero()) continue;
        account.consume(purpose, toFixedString(part, 3), m.lotId);
        rest = rest.minus(part);
      }
      if (!rest.isZero()) account.consume(purpose, toFixedString(rest, 3));
    }
  }

  const booked = addMoves(copy(before), uses);
  const found = new Set([...receipts].map((m) => keyOf(m.refId, m.lotId)));
  const wanted = addMoves(
    copy(before),
    account.moves.filter((m) => !found.has(keyOf(m.refId, m.lotId))),
  );
  const changed = [...new Set([...booked.keys(), ...wanted.keys()])].filter((key) => {
    const [a, b] = [booked.get(key), wanted.get(key)];
    return !(a?.qty ?? NONE).equals(b?.qty ?? NONE) || !(a?.value ?? NONE).equals(b?.value ?? NONE);
  });
  const moves = [
    ...changed.flatMap((key) => bookedAs(booked.get(key), 1)),
    ...since.flatMap((m): Move[] =>
      receipts.has(m) && m.lotId !== null && gone.has(m.lotId)
        ? [{ ...moveOf(m), qty: negative(m.qty), value: negative(m.value) }]
        : [],
    ),
    ...changed.flatMap((key) => bookedAs(wanted.get(key), -1)),
  ];
  const cost = (nets: ReadonlyMap<string, Net>, batchId: string): Decimal =>
    [...nets.values()]
      .filter((n) => n.purpose.batchId === batchId)
      .reduce((all, n) => all.plus(n.value), NONE);
  const batches = new Set(
    changed.flatMap((key) => (booked.get(key) ?? wanted.get(key))?.purpose.batchId ?? []),
  );
  return {
    moves,
    lots: new Map([
      ...history.lots.map((l) => [l.id, account.leftIn(l.id)] as const),
      ...[...receipts].flatMap((m) => (m.lotId ? [[m.lotId, account.leftIn(m.lotId)] as const] : [])),
    ]),
    balance: account.balance(),
    batches: new Set([...batches].filter((id) => !cost(booked, id).equals(cost(wanted, id)))),
  };
}

const NONE = toDecimal(0);
const isReversal = (m: Booked): boolean => m.type === 'PURCHASE' && m.qty.startsWith('-');

/** The first movement of a lot is the one that brought it in. */
function receiptsIn({ lots, since }: History): ReadonlySet<Booked> {
  const known = new Set<string | null>([null, ...lots.map((l) => l.id)]);
  return new Set(
    since.filter((m) => {
      const isNew = !known.has(m.lotId);
      known.add(m.lotId);
      return isNew;
    }),
  );
}
const negative = (value: string): string => (value.startsWith('-') ? value.slice(1) : `-${value}`);
const purposeOf = ({ type, refType, refId, batchId, movedOn, reason }: Purpose): Purpose => ({
  type,
  refType,
  refId,
  batchId,
  movedOn,
  reason,
});
const moveOf = (m: Booked): Move => ({
  ...purposeOf(m),
  lotId: m.lotId,
  qty: m.qty,
  unitCost: m.unitCost,
  value: m.value,
});

/** The movements of each request together, in the order of the requests. */
function inRequests(since: readonly Booked[]): readonly Booked[][] {
  const requests: Booked[][] = [];
  for (const m of since) {
    const last = requests.at(-1);
    if (last?.[0]?.request === m.request) last.push(m);
    else requests.push([m]);
  }
  return requests;
}

const copy = (nets: ReadonlyMap<string, Net>): Map<string, Net> =>
  new Map([...nets].map(([key, net]) => [key, { ...net }]));

/** What each record has of each lot; taken is positive. */
function addMoves(
  nets: Map<string, Net>,
  moves: readonly (Purpose & { lotId: string | null; qty: string; value: string })[],
): Map<string, Net> {
  for (const m of moves) {
    if (m.type === 'PURCHASE') continue;
    const key = keyOf(m.refId, m.lotId);
    const net = nets.get(key) ?? { purpose: purposeOf(m), lotId: m.lotId, qty: NONE, value: NONE };
    net.qty = net.qty.minus(toDecimal(m.qty));
    net.value = net.value.minus(toDecimal(m.value));
    nets.set(key, net);
  }
  return nets;
}

/** `sign` 1 gives a part back, -1 takes it. */
function bookedAs(net: Net | undefined, sign: 1 | -1): Move[] {
  if (!net || net.qty.isZero()) return [];
  const of = (v: Decimal): Decimal => v.times(sign);
  return [
    {
      ...net.purpose,
      lotId: net.lotId,
      qty: toFixedString(of(net.qty), 3),
      unitCost: toFixedString(net.value.dividedBy(net.qty), 6),
      value: toFixedString(of(net.value), 2),
    },
  ];
}
