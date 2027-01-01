import { DomainError } from '../../../shared/errors/domain-error';
import { assertParts, spread } from '../domain/allocation';

const problem = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return { code: error.code, ...error.details[0] };
    throw error;
  }
  return null;
};

describe('what a payment settles (FR-SAL-06)', () => {
  const debts = [
    { debtId: null, due: '100.00' },
    { debtId: 's1', due: '250.50' },
    { debtId: 's2', due: '40.00' },
  ];

  it('the first debts first, and never more than is owed', () => {
    expect(spread('0', debts)).toEqual([]);
    expect(spread('150', debts)).toEqual([
      { debtId: null, amount: '100.00' },
      { debtId: 's1', amount: '50.00' },
    ]);
    expect(spread('1000', debts).map((p) => p.amount)).toEqual(['100.00', '250.50', '40.00']);
  });

  it.each([
    [[{ debtId: 's1', amount: '250.51' }], 'allocations.0.amount', 'moreThanDue'],
    [[{ debtId: 's3', amount: '1' }], 'allocations.0.saleId', 'nothingDue'],
    [
      [
        { debtId: 's2', amount: '1' },
        { debtId: 's2', amount: '1' },
      ],
      'allocations.1.saleId',
      'duplicate',
    ],
    [
      [
        { debtId: 's1', amount: '250' },
        { debtId: null, amount: '51' },
      ],
      'allocations',
      'moreThanAmount',
    ],
  ])('refuses the choice %j', (parts, field, issue) => {
    expect(problem(() => assertParts('300', parts, debts, 'saleId'))).toMatchObject({ field, issue });
  });

  it('takes a choice that leaves something over', () => {
    expect(
      problem(() => assertParts('300', [{ debtId: 's2', amount: '40.00' }], debts, 'saleId')),
    ).toBeNull();
    expect(problem(() => assertParts('300', [], debts, 'saleId'))).toBeNull();
  });
});
