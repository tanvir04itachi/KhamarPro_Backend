import { sum, toDecimal, toFixedString } from '../../../shared/money';
import { type CostingMethod, type Move, type Purpose, StockAccount, type Taken } from '../domain/costing';
import { type Booked, type Correction, type History, withoutLots } from '../domain/replay';

/**
 * Cancelling a purchase must leave the books as if it had never been written (owner, 30 Dec 2026). The same
 * steps are booked twice, with and without the purchase, and the corrected books must equal the second.
 */
type Step =
  | {
      readonly kind: 'buy';
      readonly id: string;
      readonly qty: string;
      readonly price: string;
      readonly day?: string;
    }
  | { readonly kind: 'eat'; readonly id: string; readonly qty: string; readonly lot?: string }
  | { readonly kind: 'less'; readonly id: string; readonly qty: string };

const buy = (id: string, qty: string, price: string, day = '2026-12-01'): Step => ({
  kind: 'buy',
  id,
  qty,
  price,
  day,
});
const eat = (id: string, qty: string, lot?: string): Step => ({
  kind: 'eat',
  id,
  qty,
  ...(lot ? { lot } : {}),
});
/** A record is corrected downwards. */
const less = (id: string, qty: string): Step => ({ kind: 'less', id, qty });

const purpose = (type: Purpose['type'], refId: string, movedOn = '2026-12-10'): Purpose => ({
  type,
  refType: type,
  refId,
  batchId: type === 'CONSUME' ? `batch-${refId}` : null,
  movedOn,
  reason: null,
});

function takenBy(moves: readonly Move[], refId: string): Taken[] {
  const own = moves.filter((m) => m.refId === refId && m.type === 'CONSUME');
  return [...new Set(own.map((m) => m.lotId))]
    .map((lotId) => {
      const rows = own.filter((m) => m.lotId === lotId);
      const total = (of: 'qty' | 'value') => sum(rows.map((m) => m[of])).negated();
      return { lotId, qty: toFixedString(total('qty'), 3), value: toFixedString(total('value'), 2) };
    })
    .filter((t) => t.qty !== '0.000');
}

/** Books the steps; every step is one request. */
function book(method: CostingMethod, steps: readonly Step[]): { account: StockAccount; booked: Booked[] } {
  const empty = { qtyOnHand: '0', avgCost: '0', value: '0' };
  const account = new StockAccount(method, empty, [], []);
  const booked: Booked[] = [];
  for (const [i, step] of steps.entries()) {
    const seen = account.moves.length;
    if (step.kind === 'buy') {
      const value = toFixedString(toDecimal(step.qty).times(toDecimal(step.price)), 2);
      const lot = { id: step.id, qty: step.qty, unitCost: step.price, value };
      account.receive(purpose('PURCHASE', `bill-${step.id}`, step.day), lot);
    } else if (step.kind === 'eat') {
      const refType = step.lot ? 'HEALTH_EVENT' : 'CONSUME';
      account.consume({ ...purpose('CONSUME', step.id), refType }, step.qty, step.lot ?? null);
    } else {
      account.giveBack(purpose('CONSUME', step.id), takenBy(account.moves, step.id), step.qty);
    }
    booked.push(...account.moves.slice(seen).map((m) => ({ ...m, request: String(i) })));
  }
  return { account, booked };
}

/** What the repository reads: the state just before the lot came in, and everything since. */
function historyOf(booked: readonly Booked[], lotId: string): History {
  const from = booked.findIndex((m) => m.lotId === lotId);
  const [before, since] = [booked.slice(0, from), booked.slice(from)];
  const lotIds = [...new Set(before.flatMap((m) => m.lotId ?? []))];
  const bought = (id: string): Booked => {
    const receipt = before.find((m) => m.lotId === id);
    if (!receipt) throw new Error('no receipt');
    return receipt;
  };
  return {
    balance: {
      qtyOnHand: '0',
      avgCost: before.at(-1)?.unitCost ?? '0',
      value: toFixedString(sum(before.map((m) => m.value)), 2),
    },
    lots: lotIds
      .map((id) => ({
        id,
        receivedOn: bought(id).movedOn,
        unitCost: bought(id).unitCost,
        qtyRemaining: toFixedString(sum(before.filter((m) => m.lotId === id).map((m) => m.qty)), 3),
      }))
      .sort((a, b) => (a.receivedOn < b.receivedOn ? -1 : a.receivedOn > b.receivedOn ? 1 : 0)),
    parts: [...new Set(before.filter((m) => m.type === 'CONSUME').map((m) => m.refId))].flatMap((refId) => {
      const rest = { type: 'CONSUME', refType: 'CONSUME', batchId: `batch-${refId}`, reason: null } as const;
      return takenBy(before, refId).map((t) => ({
        ...t,
        purpose: { ...rest, refId, movedOn: '2026-12-10' },
      }));
    }),
    since,
  };
}

const costsOf = (moves: readonly Move[]): Record<string, string> =>
  Object.fromEntries(
    [...new Set(moves.filter((m) => m.type === 'CONSUME').map((m) => m.refId))]
      .sort()
      .map((id) => [id, toFixedString(sum(takenBy(moves, id).map((t) => t.value)), 2)]),
  );

function cancelled(method: CostingMethod, steps: readonly Step[], lotId: string) {
  const { booked } = book(method, steps);
  const correction = withoutLots(method, historyOf(booked, lotId), new Set([lotId]));
  const never = book(
    method,
    steps.filter((s) => !(s.kind === 'buy' && s.id === lotId)),
  );
  return { booked, correction, all: [...booked, ...correction.moves], never };
}

/** The movements still add up to the balance and the lots (INV-04). */
function expectBooksBalance(all: readonly Move[], correction: Correction): void {
  expect(toFixedString(sum(all.map((m) => m.qty)), 3)).toBe(correction.balance.qtyOnHand);
  expect(toFixedString(sum(all.map((m) => m.value)), 2)).toBe(correction.balance.value);
  for (const [id, left] of correction.lots) {
    expect(toFixedString(sum(all.filter((m) => m.lotId === id).map((m) => m.qty)), 3)).toBe(left);
  }
  for (const m of correction.moves) expect(m.qty).not.toBe('0.000');
}

describe('a purchase that was cancelled', () => {
  const WRONG_PRICE = [
    buy('a', '100', '50'),
    buy('b', '100', '5000'),
    eat('e1', '50'),
    buy('c', '100', '60'),
  ];

  it('gives what was eaten the cost it would have had', () => {
    const { correction, all } = cancelled('WAVG', WRONG_PRICE, 'b');
    expect(costsOf(all)).toEqual({ e1: '2500.00' });
    expect([...correction.batches]).toEqual(['batch-e1']);
    expect(Object.fromEntries(correction.lots)).toEqual({ a: '50.000', b: '0.000', c: '100.000' });
    expect(correction.balance).toMatchObject({ qtyOnHand: '150.000', value: '8500.00' });
    expectBooksBalance(all, correction);
  });

  it('only takes the goods out when nothing was used since', () => {
    const { correction } = cancelled('WAVG', [buy('a', '100', '50'), buy('b', '10', '70')], 'b');
    expect(correction.moves).toMatchObject([
      { type: 'PURCHASE', refId: 'bill-b', lotId: 'b', qty: '-10.000', value: '-700.00' },
    ]);
    expect(correction.batches.size).toBe(0);
  });

  it('leaves without stock what only its goods covered, until the right bill covers it', () => {
    const steps = [eat('e1', '20'), buy('b', '100', '5000'), eat('e2', '30')];
    const { correction, booked } = cancelled('WAVG', steps, 'b');
    expect(correction.balance).toMatchObject({ qtyOnHand: '-50.000', value: '0.00' });
    const after = [...booked, ...correction.moves];
    expect(takenBy(after, 'e1')).toEqual([{ lotId: null, qty: '20.000', value: '0.00' }]);
    expect(takenBy(after, 'e2')).toEqual([{ lotId: null, qty: '30.000', value: '0.00' }]);
  });

  it('keeps the lot a treatment was given from', () => {
    const steps = [buy('a', '10', '5'), buy('b', '10', '90'), buy('c', '10', '7'), eat('v1', '4', 'c')];
    const { all } = cancelled('FIFO', steps, 'b');
    expect(takenBy(all, 'v1')).toEqual([{ lotId: 'c', qty: '4.000', value: '28.00' }]);
  });

  it('can be cancelled twice in a row, the newer bill first or last', () => {
    for (const order of [
      ['b', 'c'],
      ['c', 'b'],
    ]) {
      const steps = [
        buy('a', '100', '50'),
        buy('b', '40', '80'),
        eat('e1', '110'),
        buy('c', '60', '90'),
        eat('e2', '60'),
      ];
      const { booked } = book('WAVG', steps);
      for (const [i, lotId] of order.entries()) {
        const since = withoutLots('WAVG', widened(booked, lotId), new Set([lotId]));
        booked.push(...since.moves.map((m) => ({ ...m, request: `cancel-${i}` })));
      }
      const never = book('WAVG', [buy('a', '100', '50'), eat('e1', '110'), eat('e2', '60')]);
      expect(costsOf(booked)).toEqual(costsOf(never.booked));
      expect(toFixedString(sum(booked.map((m) => m.value)), 2)).toBe(never.account.balance().value);
    }
  });

  /** As the repository does: back to before any purchase that was cancelled after this one came in. */
  function widened(booked: readonly Booked[], lotId: string): History {
    const gone = booked.filter((m) => m.type === 'PURCHASE' && m.qty.startsWith('-')).map((m) => m.lotId);
    const first = booked.find((m) => m.lotId !== null && (m.lotId === lotId || gone.includes(m.lotId)));
    return historyOf(booked, first?.lotId ?? lotId);
  }

  /** A small generator with a fixed seed, so a failure can be repeated. */
  const randomSteps = (seed: number): Step[] => {
    let state = seed * 7919 + 17;
    const next = (n: number): number => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * n);
    };
    const steps: Step[] = [];
    const eaten = new Map<string, number>();
    const lots: string[] = [];
    for (let i = 0; i < 12; i++) {
      const pick = next(10);
      if (pick < 4 || lots.length === 0) {
        const id = `lot${i}`;
        lots.push(id);
        steps.push(
          buy(id, String(10 + next(90)), `${20 + next(60)}.${next(10)}5`, `2026-12-0${1 + next(8)}`),
        );
      } else if (pick < 8 || eaten.size === 0) {
        const qty = 1 + next(70);
        eaten.set(`e${i}`, qty);
        steps.push(eat(`e${i}`, String(qty)));
      } else {
        const [id, qty] = [...eaten][next(eaten.size)] ?? ['', 0];
        if (qty < 2) continue;
        const back = 1 + next(qty - 1);
        eaten.set(id, qty - back);
        steps.push(less(id, String(back)));
      }
    }
    return steps;
  };

  it.each(['WAVG', 'FIFO'] as const)('equals the books without it, whatever happened (%s)', (method) => {
    for (let seed = 1; seed <= 150; seed++) {
      const steps = randomSteps(seed);
      const bought = steps.flatMap((s) => (s.kind === 'buy' ? [s.id] : []));
      for (const lotId of bought) {
        const { correction, all, never } = cancelled(method, steps, lotId);
        const wanted = never.account.balance();
        expect({ seed, lotId, qty: correction.balance.qtyOnHand }).toEqual({
          seed,
          lotId,
          qty: wanted.qtyOnHand,
        });
        expectBooksBalance(all, correction);
        // Which cent falls on which record may differ where the last known cost was rounded.
        const [a, b] = [costsOf(all), costsOf(never.booked)];
        for (const id of Object.keys(b)) {
          const gap = toDecimal(a[id] ?? '0')
            .minus(toDecimal(b[id] ?? '0'))
            .abs();
          expect({ seed, lotId, id, a: a[id], b: b[id], near: gap.lte(toDecimal('0.10')) }).toMatchObject({
            near: true,
          });
        }
      }
    }
  });
});
