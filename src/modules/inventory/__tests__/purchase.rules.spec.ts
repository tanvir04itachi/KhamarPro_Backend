import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate, sum, toFixedString } from '../../../shared/money';
import { feedStock } from '../domain/feed-stock';
import {
  afterReceipt,
  type ItemMeasure,
  type PurchaseInput,
  stockOfLines,
  toPurchaseData,
} from '../domain/purchase.rules';

const TODAY = LocalDate.parse('2026-12-28');
const detailsOf = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.details;
    throw e;
  }
  return null;
};

const FEED: ItemMeasure = { unit: 'KG', packSizeKg: '25.000', dosesPerVial: null };
const VACCINE: ItemMeasure = { unit: 'DOSE', packSizeKg: null, dosesPerVial: 1000 };
const LOOSE: ItemMeasure = { unit: 'KG', packSizeKg: null, dosesPerVial: null };
const ITEMS = new Map([
  ['feed', FEED],
  ['vaccine', VACCINE],
  ['loose', LOOSE],
]);
const line = (over: Partial<PurchaseInput['lines'][number]> = {}): PurchaseInput['lines'][number] => ({
  itemId: 'feed',
  qty: '50',
  qtyUnit: 'BAG',
  unitPrice: '3000',
  ...over,
});
const bill = (over: Partial<PurchaseInput> = {}): PurchaseInput => ({
  farmId: 'farm',
  supplierId: 'supplier',
  purchaseDate: '2026-12-02',
  lines: [line()],
  transportCost: '500',
  paymentStatus: 'CREDIT',
  ...over,
});

describe('toPurchaseData (FR-INV-02)', () => {
  it('adds up the bill', () => {
    const data = toPurchaseData(bill({ discount: '100.5', dueDate: '2026-12-30' }), TODAY);
    expect(data).toMatchObject({
      discount: '100.50',
      transportCost: '500.00',
      total: '150399.50',
      paid: '0.00',
      due: '150399.50',
      paymentMethod: null,
      lines: [{ qty: '50.000', unitPrice: '3000.00', lineTotal: '150000.00', cashUnitPrice: null }],
    });
  });

  it('takes PAID as the whole total and PARTIAL as named', () => {
    const paid = toPurchaseData(bill({ paymentStatus: 'PAID', paymentMethod: 'CASH' }), TODAY);
    expect(paid).toMatchObject({ paid: '150500.00', due: '0.00' });
    const partial = { paymentStatus: 'PARTIAL', paidAmount: '500', paymentMethod: 'BKASH' } as const;
    expect(toPurchaseData(bill(partial), TODAY)).toMatchObject({ paid: '500.00', due: '150000.00' });
  });

  it('takes goods given free', () => {
    const free = bill({ lines: [line({ unitPrice: '0' })], transportCost: '0', paymentStatus: 'PAID' });
    expect(toPurchaseData(free, TODAY)).toMatchObject({ total: '0.00', paid: '0.00', due: '0.00' });
  });

  it.each<[Partial<PurchaseInput>, string, string]>([
    [{ purchaseDate: '2026-12-29' }, 'purchaseDate', 'inFuture'],
    [{ lines: [line({ expiryDate: '2026-12-01' })] }, 'lines.0.expiryDate', 'beforePurchase'],
    [{ discount: '150000.01' }, 'discount', 'moreThanLines'],
    [{ lines: [line({ unitPrice: '0' })] }, 'transportCost', 'noLineValue'],
    [{ paymentStatus: 'PARTIAL', paymentMethod: 'CASH' }, 'paidAmount', 'notMatchingStatus'],
    [{ paymentStatus: 'PAID', paidAmount: '1', paymentMethod: 'CASH' }, 'paidAmount', 'notMatchingStatus'],
    [{ paidAmount: '1', paymentMethod: 'CASH' }, 'paidAmount', 'notMatchingStatus'],
    [
      { paymentStatus: 'PARTIAL', paidAmount: '150500.01', paymentMethod: 'CASH' },
      'paidAmount',
      'notMatchingStatus',
    ],
    [{ paymentStatus: 'PAID' }, 'paymentMethod', 'required'],
    [{ paymentMethod: 'CASH' }, 'paymentMethod', 'nothingPaid'],
    [{ lines: [line({ qty: '100000', unitPrice: '9999999.99' })] }, 'lines', 'totalTooHigh'],
    [{ dueDate: '2026-12-01' }, 'dueDate', 'beforePurchase'],
    [{ paymentStatus: 'PAID', paymentMethod: 'CASH', dueDate: '2026-12-30' }, 'dueDate', 'nothingDue'],
  ])('refuses %j', (over, field, issue) => {
    expect(detailsOf(() => toPurchaseData(bill(over), TODAY))).toMatchObject([{ field, issue }]);
  });
});

describe('stockOfLines (landed cost, DomainModel §5.8)', () => {
  it('counts bags in kg and carries the transport', () => {
    expect(stockOfLines(toPurchaseData(bill(), TODAY), ITEMS)).toEqual([
      { qtyBase: '1250.000', value: '150500.00', unitCost: '120.400000' },
    ]);
  });

  it('shares transport and discount without losing a paisa', () => {
    const lines = [
      line({ qty: '3', unitPrice: '100' }),
      line({ itemId: 'vaccine', qty: '2', qtyUnit: 'VIAL', unitPrice: '100' }),
      line({ itemId: 'loose', qty: '7', qtyUnit: 'KG', unitPrice: '33.33' }),
    ];
    const data = toPurchaseData(bill({ lines, transportCost: '100', discount: '33.34' }), TODAY);
    const stock = stockOfLines(data, ITEMS);
    expect(stock.map((s) => s.qtyBase)).toEqual(['75.000', '2000.000', '7.000']);
    expect(toFixedString(sum(stock.map((s) => s.value)), 2)).toBe(data.total);
  });

  it.each([
    [{ itemId: 'other' }, 'lines.0.itemId', 'notFound'],
    [{ itemId: 'loose' }, 'lines.0.qtyUnit', 'packSizeMissing'],
    [{ qtyUnit: 'LITRE' as const }, 'lines.0.qtyUnit', 'unitDoesNotFit'],
    [{ qty: '1', qtyUnit: 'G' as const, unitPrice: '9999999' }, 'lines.0.unitPrice', 'costTooHigh'],
    [{ qty: '0.4', qtyUnit: 'G' as const }, 'lines.0.qty', 'tooSmall'],
  ])('refuses %j', (over, field, issue) => {
    const data = toPurchaseData(bill({ lines: [line(over)] }), TODAY);
    expect(detailsOf(() => stockOfLines(data, ITEMS))).toMatchObject([{ field, issue }]);
  });
});

describe('afterReceipt (WAVG, FR-INV-08)', () => {
  it('averages by value and keeps the value exact', () => {
    const first = afterReceipt(
      { qtyOnHand: '0.000', avgCost: '0.000000', value: '0.00' },
      { qtyBase: '100.000', value: '5000.00', unitCost: '50.000000' },
    );
    expect(first).toEqual({ qtyOnHand: '100.000', avgCost: '50.000000', value: '5000.00' });
    expect(afterReceipt(first, { qtyBase: '200.000', value: '11000.01', unitCost: '55.000050' })).toEqual({
      qtyOnHand: '300.000',
      avgCost: '53.333367',
      value: '16000.01',
    });
  });
});

describe('feedStock (AC-10, FR-INV-04)', () => {
  it('TV-04: 280 kg at 100 kg a day is 2.8 days, which is low', () => {
    expect(feedStock({ onHandKg: '280', dailyUseKg: ['60', '40'], lowBelowDays: '3' })).toEqual({
      onHandKg: '280.000',
      dailyUseKg: '100.000',
      daysRemaining: '2.8',
      low: true,
      lowBelowDays: '3',
    });
  });

  it.each([
    ['300', ['100'], '3.0', false],
    ['0', ['100'], '0.0', true],
    ['280', [], null, false],
    [null, ['100'], null, false],
  ])('%s kg at %j', (onHandKg, dailyUseKg, daysRemaining, low) => {
    expect(feedStock({ onHandKg, dailyUseKg, lowBelowDays: '3' })).toMatchObject({ daysRemaining, low });
  });
});
