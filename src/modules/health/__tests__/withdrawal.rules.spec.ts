import { LocalDate } from '../../../shared/money';
import { type GivenProduct, withdrawalOf, withdrawalOn } from '../domain/withdrawal.rules';

type Given = Parameters<typeof withdrawalOf>[0];
const given = (over: Partial<Given> = {}): Given => ({
  eventDate: '2026-12-10',
  durationDays: null,
  category: 'MEDICINE',
  labelDays: null,
  product: null,
  ...over,
});
const product = (withdrawalDays: number | null, withdrawalVerified: boolean) => ({
  withdrawalDays,
  withdrawalVerified,
});
const known = (withdrawalDays: number, withdrawalUntil: string, withdrawalVerified: boolean) => ({
  withdrawalDays,
  withdrawalUntil,
  withdrawalVerified,
});
const UNKNOWN = { withdrawalDays: null, withdrawalUntil: null, withdrawalVerified: false };
const NONE = { withdrawalDays: null, withdrawalUntil: null, withdrawalVerified: null };

describe('withdrawal of what was given (FR-HLT-07, FR-HLT-18)', () => {
  it.each<[string, Partial<Given>, object]>([
    ['approved days (TV-05)', { product: product(7, true) }, known(7, '2026-12-17', true)],
    [
      'counted from the last day of the treatment',
      { product: product(7, true), durationDays: 5 },
      known(7, '2026-12-22', true),
    ],
    [
      'approved days before the label',
      { product: product(7, true), labelDays: 3 },
      known(7, '2026-12-17', true),
    ],
    [
      'the label before days nobody approved',
      { product: product(7, false), labelDays: 10 },
      known(10, '2026-12-20', false),
    ],
    ['days nobody approved', { product: product(7, false) }, known(7, '2026-12-17', false)],
    ['approved as zero', { product: product(0, true) }, known(0, '2026-12-10', true)],
    ['zero on the label', { labelDays: 0 }, known(0, '2026-12-10', false)],
    ['a medicine without data', {}, UNKNOWN],
    ['a vaccine without data', { category: 'VACCINE', product: product(null, false) }, UNKNOWN],
    ['approved without days', { product: product(null, true) }, UNKNOWN],
    ['only a name', { category: null }, UNKNOWN],
    ['other goods', { category: 'MINERAL' }, NONE],
    ['other goods with days', { category: 'MINERAL', labelDays: 2 }, known(2, '2026-12-12', false)],
  ])('%s', (_name, over, expected) => {
    expect(withdrawalOf(given(over))).toEqual(expected);
  });
});

describe('selling on a day (BR-04, BR-12)', () => {
  const row = (over: Partial<GivenProduct> = {}): GivenProduct => ({
    healthEventId: 'e1',
    type: 'TREATMENT',
    eventDate: '2026-12-10',
    durationDays: null,
    productId: null,
    itemId: null,
    productName: 'Tylosin',
    ...known(7, '2026-12-17', true),
    ...over,
  });
  const on = (date: string, ...rows: GivenProduct[]) => withdrawalOn(LocalDate.parse(date), rows);
  const FREE = {
    blocked: false,
    blockedUntil: null,
    needsVetConfirmation: false,
    unverifiedUntil: null,
    verified: true,
    products: [],
  };

  it('is blocked up to and including the last day', () => {
    expect(on('2026-12-15', row())).toMatchObject({ blocked: true, blockedUntil: '2026-12-17' });
    expect(on('2026-12-17', row()).blocked).toBe(true);
    expect(on('2026-12-18', row())).toEqual(FREE);
    expect(on('2026-12-15')).toEqual(FREE);
  });

  it('does not look at what was given after that day', () => {
    expect(on('2026-12-09', row())).toEqual(FREE);
    expect(on('2026-12-10', row()).blocked).toBe(true);
  });

  it('asks for a vet, and does not block, without approved data', () => {
    const label = row({ withdrawalVerified: false });
    expect(on('2026-12-17', label)).toMatchObject({
      blocked: false,
      blockedUntil: null,
      needsVetConfirmation: true,
      unverifiedUntil: '2026-12-17',
      verified: false,
    });
    expect(on('2026-12-18', label)).toEqual(FREE);
  });

  it('never ends a period that is not known', () => {
    const [unknown, label] = [row(UNKNOWN), row({ withdrawalVerified: false })];
    expect(on('2027-06-30', unknown)).toMatchObject({ needsVetConfirmation: true, unverifiedUntil: null });
    expect(on('2026-12-15', unknown, label).unverifiedUntil).toBeNull();
    expect(on('2027-06-30', row(NONE))).toEqual(FREE);
  });

  it('takes the latest day of several, each kind for itself', () => {
    const longer = row({ healthEventId: 'e2', withdrawalUntil: '2026-12-21', withdrawalDays: 11 });
    const label = row({ healthEventId: 'e3', withdrawalUntil: '2026-12-25', withdrawalVerified: false });
    const all = on('2026-12-15', longer, row(), label);
    expect(all).toMatchObject({
      blocked: true,
      blockedUntil: '2026-12-21',
      needsVetConfirmation: true,
      unverifiedUntil: '2026-12-25',
      verified: false,
    });
    expect(all.products).toHaveLength(3);
    expect(on('2026-12-19', longer, row(), label).products.map((p) => p.healthEventId)).toEqual(['e2', 'e3']);
  });
});
