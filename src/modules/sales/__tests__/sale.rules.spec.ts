import { DomainError } from '../../../shared/errors/domain-error';
import { type WithdrawalOverview } from '../../health';
import { assertParts, spread } from '../domain/allocation';
import { assertProductFits, type SaleInput, toSaleData } from '../domain/sale.rules';
import { decideWithdrawal, NOT_CONCERNED } from '../domain/withdrawal-check';

const problem = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return { code: error.code, ...error.details[0] };
    throw error;
  }
  return null;
};

describe('the amounts of a sale (FR-SAL-03, -04, -12)', () => {
  const birds: SaleInput = {
    buyerId: 'B',
    saleDate: '2026-12-28',
    productType: 'LIVE_BIRD',
    qtyUnits: 480,
    farmWeightKg: '962.5',
    buyerWeightKg: '958',
    settlementWeightKg: '960',
    pricingUnit: 'PER_KG',
    unitPrice: '135',
    deductions: [
      { type: 'COMMISSION', amount: '1200' },
      { type: 'TRANSPORT', amount: '500' },
    ],
  };

  it('uses the settlement weight and takes off the deductions', () => {
    expect(toSaleData(birds)).toMatchObject({
      buyerId: 'b',
      isFinal: false,
      farmWeightKg: '962.500',
      buyerWeightKg: '958.000',
      settlementWeightKg: '960.000',
      grossAmount: '129600.00',
      deductionTotal: '1700.00',
      netAmount: '127900.00',
      channel: 'DIRECT',
      vehicleNo: null,
    });
  });

  it.each([
    [{ pricingUnit: 'PER_MAUND', unitPrice: '5400', deductions: [] }, '138891.12'],
    [{ pricingUnit: 'PER_PIECE', unitPrice: '270', deductions: [] }, '129600.00'],
    [{ productType: 'EGG', pricingUnit: 'PER_DOZEN', unitPrice: '125.50', deductions: [] }, '5020.00'],
    [{ productType: 'EGG', pricingUnit: 'PER_HUNDRED', unitPrice: '1050', deductions: [] }, '5040.00'],
    [{ settlementWeightKg: '0.005', unitPrice: '1', deductions: [] }, '0.01'],
  ] as [Partial<SaleInput>, string][])('%j gives %s', (over, net) => {
    expect(toSaleData({ ...birds, ...over }).netAmount).toBe(net);
  });

  it.each([
    [{ qtyUnits: null }, 'qtyUnits', 'required'],
    [{ settlementWeightKg: null }, 'settlementWeightKg', 'required'],
    [{ settlementWeightKg: null, pricingUnit: 'PER_PIECE' }, 'settlementWeightKg', 'required'],
    [{ productType: 'LITTER', settlementWeightKg: null }, 'settlementWeightKg', 'required'],
    [{ productType: 'EGG', pricingUnit: 'PER_DOZEN', qtyUnits: null }, 'qtyUnits', 'required'],
    [{ productType: 'EGG', isFinal: true }, 'isFinal', 'onlyForAnimals'],
    [{ deductions: [{ type: 'OTHER', amount: '129600.01' }] }, 'deductions', 'moreThanGross'],
    [{ settlementWeightKg: '99999999', unitPrice: '9999999' }, 'unitPrice', 'totalTooHigh'],
  ] as [Partial<SaleInput>, string, string][])('refuses %j', (over, field, issue) => {
    expect(problem(() => toSaleData({ ...birds, ...over }))).toMatchObject({
      code: 'VALIDATION_FAILED',
      field,
      issue,
    });
  });

  it('a pond sells no eggs, a shed no fish', () => {
    expect(problem(() => assertProductFits('EGG', 'FISH'))).toMatchObject({ field: 'productType' });
    expect(problem(() => assertProductFits('LIVE_FISH', 'POULTRY'))).toMatchObject({ field: 'productType' });
    for (const p of ['LIVE_BIRD', 'SPENT_HEN', 'EGG', 'LITTER', 'FEED_BAG'] as const) {
      expect(problem(() => assertProductFits(p, 'POULTRY'))).toBeNull();
    }
    expect(problem(() => assertProductFits('LIVE_FISH', 'FISH'))).toBeNull();
  });
});

describe('the withdrawal check (BR-04, AC-06, AC-24)', () => {
  const product = (productName: string, withdrawalVerified: boolean) => ({
    healthEventId: productName,
    type: 'TREATMENT' as const,
    eventDate: '2026-12-25',
    durationDays: null,
    productId: null,
    itemId: null,
    productName,
    withdrawalDays: 7,
    withdrawalUntil: '2027-01-01',
    withdrawalVerified,
  });
  const status = (blocked: boolean, unverified: boolean): WithdrawalOverview => ({
    blocked,
    blockedUntil: blocked ? '2027-01-01' : null,
    needsVetConfirmation: unverified,
    unverifiedUntil: null,
    verified: !unverified,
    products: [...(blocked ? [product('A', true)] : []), ...(unverified ? [product('U', false)] : [])],
  });
  const seller = { userId: 'u', mayOverride: false, overrideReason: null, confirmed: false };
  const owner = { ...seller, mayOverride: true };

  it('lets a free batch go, and keeps no needless override', () => {
    const eager = { ...owner, overrideReason: 'x', confirmed: true };
    expect(decideWithdrawal(status(false, false), seller)).toEqual(NOT_CONCERNED);
    expect(decideWithdrawal(status(false, false), eager)).toEqual(NOT_CONCERNED);
  });

  it('blocks everybody, until the owner gives a reason', () => {
    const blocked = {
      code: 'WITHDRAWAL_PERIOD_ACTIVE',
      field: 'saleDate',
      issue: 'withdrawal',
      blockedUntil: '2027-01-01',
      products: ['A'],
    };
    for (const who of [seller, owner, { ...owner, confirmed: true }]) {
      expect(problem(() => decideWithdrawal(status(true, true), who))).toEqual(blocked);
    }
    const reason = { overrideReason: 'vet agreed' };
    expect(problem(() => decideWithdrawal(status(true, false), { ...seller, ...reason }))).toMatchObject({
      code: 'FORBIDDEN_ROLE',
      capability: 'sale.override_withdrawal',
    });
    expect(decideWithdrawal(status(true, false), { ...owner, ...reason })).toEqual({
      withdrawalOverrideReason: 'vet agreed',
      withdrawalOverrideBy: 'u',
      withdrawalBlockedUntil: '2027-01-01',
      withdrawalUnverifiedConfirmed: false,
    });
  });

  it('needs a confirmation for medicines nobody approved, also with an override', () => {
    const refused = { code: 'VALIDATION_FAILED', field: 'withdrawalUnverifiedConfirmed', products: ['U'] };
    expect(problem(() => decideWithdrawal(status(false, true), seller))).toMatchObject(refused);
    const overriding = { ...owner, overrideReason: 'x' };
    expect(problem(() => decideWithdrawal(status(true, true), overriding))).toMatchObject(refused);
    expect(decideWithdrawal(status(false, true), { ...seller, confirmed: true })).toEqual({
      ...NOT_CONCERNED,
      withdrawalUnverifiedConfirmed: true,
    });
  });
});

describe('what a payment settles (FR-SAL-06)', () => {
  const debts = [
    { saleId: null, due: '100.00' },
    { saleId: 's1', due: '250.50' },
    { saleId: 's2', due: '40.00' },
  ];

  it('the first debts first, and never more than is owed', () => {
    expect(spread('0', debts)).toEqual([]);
    expect(spread('150', debts)).toEqual([
      { saleId: null, amount: '100.00' },
      { saleId: 's1', amount: '50.00' },
    ]);
    expect(spread('1000', debts).map((p) => p.amount)).toEqual(['100.00', '250.50', '40.00']);
  });

  it.each([
    [[{ saleId: 's1', amount: '250.51' }], 'allocations.0.amount', 'moreThanDue'],
    [[{ saleId: 's3', amount: '1' }], 'allocations.0.saleId', 'nothingDue'],
    [
      [
        { saleId: 's2', amount: '1' },
        { saleId: 's2', amount: '1' },
      ],
      'allocations.1.saleId',
      'duplicate',
    ],
    [
      [
        { saleId: 's1', amount: '250' },
        { saleId: null, amount: '51' },
      ],
      'allocations',
      'moreThanAmount',
    ],
  ])('refuses the choice %j', (parts, field, issue) => {
    expect(problem(() => assertParts('300', parts, debts))).toMatchObject({ field, issue });
  });

  it('takes a choice that leaves something over', () => {
    expect(problem(() => assertParts('300', [{ saleId: 's2', amount: '40.00' }], debts))).toBeNull();
    expect(problem(() => assertParts('300', [], debts))).toBeNull();
  });
});
