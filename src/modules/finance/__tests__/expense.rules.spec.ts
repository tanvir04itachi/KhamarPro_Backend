import { DomainError } from '../../../shared/errors/domain-error';
import { LocalDate } from '../../../shared/money';
import { type ExpenseInput, ruleOf, toExpenseData } from '../domain/expense.rules';

const TODAY = LocalDate.parse('2027-01-01');
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({
  farmId: '0193D000-0001-7000-8000-00000000000A',
  category: 'ELECTRICITY',
  amount: '4500.5',
  expenseDate: '2026-12-31',
  paymentMethod: 'CASH',
  ...over,
});
const data = (over: Partial<ExpenseInput> = {}) => toExpenseData(input(over), 'POP_DAYS', TODAY);
const problem = (over: Partial<ExpenseInput>): unknown => {
  try {
    data(over);
  } catch (error) {
    if (error instanceof DomainError) return error.details[0];
    throw error;
  }
  return null;
};
const BATCH = '0193d000-0001-7000-8000-00000000000b';

describe('an expense (FR-FIN-01)', () => {
  it('without a batch is shared, for the month it was paid in', () => {
    expect(data()).toMatchObject({
      farmId: '0193d000-0001-7000-8000-00000000000a',
      batchId: null,
      amount: '4500.50',
      allocationRule: 'POP_DAYS',
      periodFrom: '2026-12-01',
      periodTo: '2026-12-31',
    });
  });

  it.each([
    ['2024-02-10', '2024-02-01', '2024-02-29'],
    ['2026-02-28', '2026-02-01', '2026-02-28'],
    ['2026-04-01', '2026-04-01', '2026-04-30'],
  ])('of %s is for %s to %s', (expenseDate, periodFrom, periodTo) => {
    expect(data({ expenseDate })).toMatchObject({ periodFrom, periodTo });
  });

  it('with a batch is a direct cost', () => {
    expect(data({ batchId: BATCH.toUpperCase() })).toMatchObject({
      batchId: BATCH,
      allocationRule: 'DIRECT',
      periodFrom: null,
      periodTo: null,
    });
  });

  it('keeps empty notes as none', () => {
    expect(data({ notes: '  ', reference: ' DESCO ' })).toMatchObject({ notes: null, reference: 'DESCO' });
  });

  it.each([
    [{ expenseDate: '2027-01-02' }, 'expenseDate', 'inFuture'],
    [{ periodFrom: '2026-12-01' }, 'periodTo', 'required'],
    [{ periodTo: '2026-12-01' }, 'periodFrom', 'required'],
    [{ periodFrom: '2026-12-02', periodTo: '2026-12-01' }, 'periodTo', 'beforeStart'],
    [{ periodFrom: '2026-01-01', periodTo: '2036-01-09' }, 'periodTo', 'tooLong'],
    [{ batchId: BATCH, unitId: BATCH }, 'unitId', 'onlyWithoutBatch'],
    [{ batchId: BATCH, allocationRule: 'DAYS' as const }, 'allocationRule', 'onlyWithoutBatch'],
    [{ batchId: BATCH, periodFrom: '2026-12-01' }, 'periodFrom', 'onlyWithoutBatch'],
  ])('refuses %j', (over, field, issue) => {
    expect(problem(over)).toMatchObject({ field, issue });
  });

  it('takes a period of ten years and one that is still to come', () => {
    expect(problem({ periodFrom: '2026-01-01', periodTo: '2036-01-08' })).toBeNull();
    expect(problem({ periodFrom: '2027-02-01', periodTo: '2027-02-28' })).toBeNull();
  });

  it('follows the rule the owner chose, else the default', () => {
    expect(ruleOf('LEASE', new Map())).toBe('DAYS');
    expect(ruleOf('LABOUR', new Map())).toBe('POP_DAYS');
    expect(ruleOf('LEASE', new Map([['LEASE', 'AREA']]))).toBe('AREA');
  });
});
