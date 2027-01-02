import { assertMayAskAgain, assertMayRecord, linkSms } from '../domain/link.rules';
import { fromPosition, toPosition } from '../domain/ledger-position';
import { type EntryInput, toEntryData } from '../domain/ledger.rules';

const NOW = new Date('2026-12-28T04:00:00Z');
const ago = (hours: number): Date => new Date(NOW.getTime() - hours * 3_600_000);

describe('dealer links', () => {
  it('asks once a day, and at once after a farm that shared before stopped', () => {
    expect(() => assertMayAskAgain({ status: 'PENDING', smsSentAt: ago(23) }, NOW)).toThrow();
    expect(() => assertMayAskAgain({ status: 'DECLINED', smsSentAt: ago(23) }, NOW)).toThrow();
    expect(() => assertMayAskAgain({ status: 'DECLINED', smsSentAt: ago(24) }, NOW)).not.toThrow();
    expect(() => assertMayAskAgain({ status: 'REVOKED', smsSentAt: ago(0) }, NOW)).not.toThrow();
  });

  const supply = { type: 'CREDIT_SUPPLY', amount: '1.00' } as const;
  it.each([
    ['PENDING', null, supply, 'CONSENT_REQUIRED'],
    ['PENDING', null, { type: 'PAYMENT', amount: '1.00' }, 'CONSENT_REQUIRED'],
    ['REVOKED', NOW, supply, 'CONSENT_REVOKED'],
    ['PENDING', NOW, supply, 'CONSENT_REVOKED'],
    ['REVOKED', NOW, { type: 'ADJUSTMENT', amount: '1.00' }, 'CONSENT_REVOKED'],
    ['REVOKED', NOW, { type: 'ADJUSTMENT', amount: '-1.00' }, null],
    ['REVOKED', NOW, { type: 'PAYMENT', amount: '1.00' }, null],
    ['REVOKED', NOW, { type: 'BUYBACK', amount: '1.00' }, null],
    ['ACTIVE', NOW, supply, null],
  ] as const)('%s, linked %s: %j gives %s', (status, linkedAt, entry, code) => {
    const attempt = (): void => assertMayRecord({ status, linkedAt }, entry);
    if (code) expect(attempt).toThrow(expect.objectContaining({ code }));
    else expect(attempt).not.toThrow();
  });

  it('writes both languages, with a short name', () => {
    const text = linkSms('ক'.repeat(60), 'https://app.example/', true);
    expect(text).toContain('https://app.example/settings/sharing');
    expect(text).toContain(`${'ক'.repeat(39)}…`);
    expect(text).not.toContain('ক'.repeat(40));
    expect(linkSms('A', 'https://app.example', false)).toContain('https://app.example/login');
  });
});

describe('lines of an account', () => {
  const base: EntryInput = { type: 'BUYBACK', entryDate: '2026-12-28' };

  it('works a buy-back out: weight × price − deductions', () => {
    const buyback = {
      qtyUnits: 480,
      weightKg: '962.5',
      unitPrice: '135.5',
      deductions: [{ type: 'TRANSPORT', amount: '500' }] as const,
    };
    expect(toEntryData({ ...base, buyback })).toMatchObject({
      amount: '129918.75',
      buyback: { weightKg: '962.500', unitPrice: '135.50', grossAmount: '130418.75', pricingUnit: 'PER_KG' },
    });
    const more = { ...buyback, deductions: [{ type: 'OTHER', amount: '999999' }] as const };
    expect(() => toEntryData({ ...base, buyback: more })).toThrow();
  });

  it('adds the rounded totals of the goods', () => {
    const line = { itemName: ' ফিড ', qty: '0.333', unit: 'KG', creditPrice: '10.05' } as const;
    const data = toEntryData({ type: 'CREDIT_SUPPLY', entryDate: '2026-12-28', lines: [line, line, line] });
    expect(data).toMatchObject({ amount: '10.05', lines: [{ itemName: 'ফিড', cashPrice: null }, {}, {}] });
  });

  it('keeps its place in the list in a cursor', () => {
    const at = { day: '2026-12-28', createdAt: NOW, id: '0193d000-0001-7000-8000-000000000001' };
    expect(fromPosition(toPosition(at))).toEqual(at);
    expect(() => fromPosition({ key: '2026-12-28', id: at.id })).toThrow();
    expect(() => fromPosition({ key: `x ${NOW.toISOString()}`, id: at.id })).toThrow();
  });
});
