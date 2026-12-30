import { sum, toFixedString } from '../../../shared/money';
import {
  type Balance,
  type CostingMethod,
  costingMethodOf,
  type Lot,
  type Owed,
  type Purpose,
  StockAccount,
  type Taken,
} from '../domain/costing';

const EMPTY: Balance = { qtyOnHand: '0.000', avgCost: '0.000000', value: '0.00' };
const TWO_LOTS: readonly Lot[] = [
  { id: 'old', receivedOn: '2026-12-01', qtyRemaining: '100', unitCost: '50' },
  { id: 'new', receivedOn: '2026-12-05', qtyRemaining: '200', unitCost: '56' },
];
const STOCK: Balance = { qtyOnHand: '300.000', avgCost: '54.000000', value: '16200.00' };

const eaten = (refId: string, batchId = `batch-${refId}`): Purpose => ({
  type: 'CONSUME',
  refType: 'DAILY_RECORD',
  refId,
  batchId,
  movedOn: '2026-12-10',
  reason: null,
});
const bought = (movedOn = '2026-12-12'): Purpose => ({
  type: 'PURCHASE',
  refType: 'PURCHASE',
  refId: 'bill',
  batchId: null,
  movedOn,
  reason: null,
});
const stocked = (method: CostingMethod): StockAccount => new StockAccount(method, STOCK, TWO_LOTS, []);
const short = (a: StockAccount) => a.moves.map((m) => [m.lotId, m.qty, m.value]);

/** What a record has taken, the way the repository adds its movements up. */
function takenBy(account: StockAccount, refId: string): Taken[] {
  const own = account.moves.filter((m) => m.refId === refId && m.type === 'CONSUME');
  return [...new Set(own.map((m) => m.lotId))]
    .map((lotId) => {
      const rows = own.filter((m) => m.lotId === lotId);
      return {
        lotId,
        qty: toFixedString(sum(rows.map((m) => m.qty)).negated(), 3),
        value: toFixedString(sum(rows.map((m) => m.value)).negated(), 2),
      };
    })
    .filter((t) => t.qty !== '0.000');
}

describe('taking from a chosen lot', () => {
  it('leaves the older one alone, at the average cost', () => {
    const account = stocked('WAVG');
    expect([account.leftIn('new'), account.leftIn('other')]).toEqual(['200.000', '0.000']);
    account.consume(eaten('v1'), '50', 'new');
    expect(short(account)).toEqual([['new', '-50.000', '-2700.00']]);
    expect(account.leftIn('new')).toBe('150.000');
    expect(account.balance()).toMatchObject({ qtyOnHand: '250.000', value: '13500.00' });
  });

  it('costs what that lot cost with FIFO', () => {
    const account = stocked('FIFO');
    account.consume(eaten('v1'), '50', 'new');
    expect(short(account)).toEqual([['new', '-50.000', '-2800.00']]);
  });
});

describe('costingMethodOf', () => {
  it.each([
    [{ costingMethod: 'FIFO' }, 'FIFO'],
    [{ costingMethod: 'WAVG' }, 'WAVG'],
    [{ costingMethod: 'LIFO' }, 'WAVG'],
    [{}, 'WAVG'],
    [null, 'WAVG'],
  ])('%j → %s', (settings, method) => {
    expect(costingMethodOf(settings)).toBe(method);
  });
});

describe('consume (FR-INV-08)', () => {
  it('FIFO: the oldest lot first, each at its own cost', () => {
    const account = stocked('FIFO');
    account.consume(eaten('e1'), '150');
    expect(short(account)).toEqual([
      ['old', '-100.000', '-5000.00'],
      ['new', '-50.000', '-2800.00'],
    ]);
    expect(account.balance()).toEqual({ qtyOnHand: '150.000', avgCost: '56.000000', value: '8400.00' });
    expect(account.changedLots()).toEqual([
      { id: 'old', qtyRemaining: '0.000' },
      { id: 'new', qtyRemaining: '150.000' },
    ]);
  });

  it('WAVG: the same lots, at the average, which stays as it was', () => {
    const account = stocked('WAVG');
    account.consume(eaten('e1'), '150');
    expect(short(account)).toEqual([
      ['old', '-100.000', '-5400.00'],
      ['new', '-50.000', '-2700.00'],
    ]);
    expect(account.balance()).toEqual({ qtyOnHand: '150.000', avgCost: '54.000000', value: '8100.00' });
  });

  it.each([
    ['WAVG', ['-33.33', '-33.34', '-33.33']],
    ['FIFO', ['-33.33', '-33.33', '-33.34']],
  ] as const)('%s: who takes the last takes all that is left', (method, values) => {
    const account = new StockAccount(
      method,
      { qtyOnHand: '3.000', avgCost: '33.333333', value: '100.00' },
      [{ id: 'l', receivedOn: '2026-12-01', qtyRemaining: '3', unitCost: '33.333333' }],
      [],
    );
    for (const id of ['a', 'b', 'c']) account.consume(eaten(id), '1');
    expect(account.moves.map((m) => m.value)).toEqual(values);
    expect(account.balance()).toMatchObject({ qtyOnHand: '0.000', value: '0.00' });
  });
});

describe('receive', () => {
  it('averages by value and keeps the value exact', () => {
    const account = new StockAccount('WAVG', EMPTY, [], []);
    account.receive(bought(), { id: 'a', qty: '100', unitCost: '50.000000', value: '5000.00' });
    account.receive(bought(), { id: 'b', qty: '200', unitCost: '55.000050', value: '11000.01' });
    expect(account.balance()).toEqual({ qtyOnHand: '300.000', avgCost: '53.333367', value: '16000.01' });
    expect(account.changedLots()).toEqual([]);
  });

  it('a bill of an earlier day is used up before later ones', () => {
    const account = stocked('FIFO');
    account.receive(bought('2026-12-03'), { id: 'mid', qty: '10', unitCost: '52.000000', value: '520.00' });
    account.consume(eaten('e1'), '120');
    expect(
      short(account)
        .slice(1)
        .map(([lot]) => lot),
    ).toEqual(['old', 'mid', 'new']);
  });
});

describe('used without stock (BR-03)', () => {
  it('is owed at the last known cost and gets its real cost when the goods arrive', () => {
    const account = stocked('WAVG');
    account.consume(eaten('e1'), '310');
    expect(account.balance()).toEqual({ qtyOnHand: '-10.000', avgCost: '54.000000', value: '-540.00' });
    expect(account.available).toBe('0.000');
    expect(account.settledBatches.size).toBe(0);

    account.receive(bought(), { id: 'bill', qty: '100', unitCost: '60.000000', value: '6000.00' });
    expect(account.balance()).toEqual({ qtyOnHand: '90.000', avgCost: '60.000000', value: '5400.00' });
    expect(short(account).slice(-3)).toEqual([
      ['bill', '100.000', '6000.00'],
      [null, '10.000', '540.00'],
      ['bill', '-10.000', '-600.00'],
    ]);
    expect([...account.settledBatches]).toEqual(['batch-e1']);
    expect(account.moves.at(-1)).toMatchObject({ refId: 'e1', movedOn: '2026-12-10' });
  });

  it('works for feed that was never bought, and is covered in the order it was used', () => {
    const owed: Owed[] = ['a', 'b'].map((id) => ({ purpose: eaten(id), qty: '30', value: '0' }));
    const start = { qtyOnHand: '-60.000', avgCost: '0.000000', value: '0.00' };
    const account = new StockAccount('FIFO', start, [], owed);
    account.receive(bought(), { id: 'bill', qty: '40', unitCost: '50.000000', value: '2000.00' });
    expect(account.balance()).toEqual({ qtyOnHand: '-20.000', avgCost: '50.000000', value: '0.00' });
    expect(takenBy(account, 'a')).toContainEqual({ lotId: 'bill', qty: '30.000', value: '1500.00' });
    expect(takenBy(account, 'b')).toContainEqual({ lotId: 'bill', qty: '10.000', value: '500.00' });
  });

  it('adds to what the same record owes already', () => {
    const account = new StockAccount('WAVG', EMPTY, [], []);
    account.consume(eaten('e1'), '5');
    account.consume(eaten('e1'), '7');
    account.receive(bought(), { id: 'bill', qty: '12', unitCost: '10.000000', value: '120.00' });
    expect(account.balance()).toMatchObject({ qtyOnHand: '0.000', value: '0.00' });
    expect(takenBy(account, 'e1')).toEqual([{ lotId: 'bill', qty: '12.000', value: '120.00' }]);
  });
});

describe('giveBack', () => {
  it('returns the newest lot first, at the cost it was taken for', () => {
    const account = stocked('FIFO');
    account.consume(eaten('e1'), '150');
    account.giveBack(eaten('e1'), takenBy(account, 'e1'), '80');
    expect(short(account).slice(2)).toEqual([
      ['new', '50.000', '2800.00'],
      ['old', '30.000', '1500.00'],
    ]);
    expect(account.balance()).toMatchObject({ qtyOnHand: '230.000', value: '12700.00' });
    expect(account.changedLots()).toEqual([
      { id: 'old', qtyRemaining: '30.000' },
      { id: 'new', qtyRemaining: '200.000' },
    ]);
  });

  it('first of all what was used without stock', () => {
    const account = stocked('WAVG');
    account.consume(eaten('e1'), '310');
    account.giveBack(eaten('e1'), takenBy(account, 'e1'), '15');
    expect(account.balance()).toEqual({ qtyOnHand: '5.000', avgCost: '54.000000', value: '270.00' });
  });

  it('covers with it what another record used without stock', () => {
    const account = stocked('WAVG');
    account.consume(eaten('e1'), '300');
    account.consume(eaten('e2'), '20');
    account.giveBack(eaten('e1'), takenBy(account, 'e1'), '50');
    expect(account.balance()).toEqual({ qtyOnHand: '30.000', avgCost: '54.000000', value: '1620.00' });
    expect([...account.settledBatches]).toEqual(['batch-e2']);
    expect(takenBy(account, 'e2')).toEqual([{ lotId: 'new', qty: '20.000', value: '1080.00' }]);
  });

  it('refuses more than was taken', () => {
    const account = stocked('WAVG');
    account.consume(eaten('e1'), '10');
    expect(() => account.giveBack(eaten('e1'), takenBy(account, 'e1'), '11')).toThrow('More was given back');
  });

  it('needs the lots and debts it returns', () => {
    const account = stocked('WAVG');
    const from = (lotId: string | null): Taken[] => [{ lotId, qty: '1', value: '54' }];
    expect(() => account.giveBack(eaten('e1'), from('gone'), '1')).toThrow('not loaded');
    expect(() => account.giveBack(eaten('e1'), from(null), '1')).toThrow('not loaded');
  });
});

describe('any order of events (INV-04)', () => {
  it.each(['WAVG', 'FIFO'] as const)('%s: quantity and value are the sum of the movements', (method) => {
    // A fixed pseudo-random sequence, so a failure can be repeated.
    let seed = 7;
    const next = (max: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % max;
    };
    const account = new StockAccount(method, EMPTY, [], []);
    let [seen, qtyMoved, valueMoved] = [0, sum([]), sum([])];
    for (let i = 0; i < 150; i += 1) {
      const kind = next(4);
      if (kind === 0) {
        const [qty, value] = [next(5000) + 1, next(900000) + 1];
        const lot = {
          id: `lot-${i}`,
          qty: (qty / 10).toFixed(1),
          unitCost: (value / 10 / qty).toFixed(6),
          value: (value / 100).toFixed(2),
        };
        account.receive(bought(`2026-12-${String(next(28) + 1).padStart(2, '0')}`), lot);
      } else if (kind < 3) {
        account.consume(eaten(`e${next(9)}`), ((next(3000) + 1) / 10).toFixed(1));
      } else {
        const refId = `e${next(9)}`;
        const taken = takenBy(account, refId);
        const total = sum(taken.map((t) => t.qty));
        if (total.isZero()) continue;
        account.giveBack(eaten(refId), taken, toFixedString(total.dividedBy(next(3) + 1), 1));
      }
      const { qtyOnHand, value, avgCost } = account.balance();
      const moves = account.moves.slice(seen);
      seen += moves.length;
      qtyMoved = qtyMoved.plus(sum(moves.map((m) => m.qty)));
      valueMoved = valueMoved.plus(sum(moves.map((m) => m.value)));
      expect([qtyOnHand, value]).toEqual([toFixedString(qtyMoved, 3), toFixedString(valueMoved, 2)]);
      expect(avgCost.startsWith('-')).toBe(false);
      if (Number(qtyOnHand) === 0) expect(value).toBe('0.00');
    }
  });
});
