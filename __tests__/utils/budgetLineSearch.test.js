import { budgetLineSearch } from '../../app/utils/budgetLineSearch';

const ACCOUNTS = [
  { id: 1, name: 'Card', currency: 'RUB' },
  { id: 2, name: 'Cash', currency: 'RUB' },
  { id: 3, name: 'Dollars', currency: 'USD' },
];
const DECEMBER = { startDate: '2026-12-01', endDate: '2026-12-31' };
const search = (line, options = {}) => budgetLineSearch(line, {
  month: '2026-12', accounts: ACCOUNTS, ...options,
});

describe('budgetLineSearch', () => {
  it('lists an expense line by its categories and accounts, in its month', () => {
    expect(search({ kind: 'expense', categoryIds: ['food', 'cafe'], sourceAccountIds: [1] })).toEqual({
      types: ['expense'], categoryIds: ['food', 'cafe'], accountIds: [1], dateRange: DECEMBER,
    });
  });

  it('ends on the last day of a short month', () => {
    const { dateRange } = search({ kind: 'expense', categoryIds: ['food'] }, { month: '2028-02' });
    expect(dateRange).toEqual({ startDate: '2028-02-01', endDate: '2028-02-29' });
  });

  it('reads the single category of a line stored before several were allowed', () => {
    expect(search({ kind: 'expense', categoryId: 'food' }).categoryIds).toEqual(['food']);
  });

  it('lists an income line by its categories and labels', () => {
    expect(search({ kind: 'income', categoryIds: ['salary'], trackedLabels: ['Аванс', 'Advance'] })).toEqual({
      types: ['income'], categoryIds: ['salary'], labels: ['Аванс', 'Advance'], accountIds: [], dateRange: DECEMBER,
    });
  });

  it('lists a transfer line by its destination account', () => {
    expect(search({ kind: 'transfer', categoryIds: [], sourceAccountIds: [], toAccountId: 3 })).toEqual({
      types: ['transfer'], accountIds: [3], dateRange: DECEMBER,
    });
  });

  it('has nothing to list for a line that tracks nothing', () => {
    expect(search(null)).toBeNull();
    expect(search({ kind: 'income', categoryIds: [], trackedLabels: [] })).toBeNull();
    expect(search({ kind: 'expense', categoryIds: [], sourceAccountIds: [], toAccountId: null })).toBeNull();
  });

  describe('when only one currency is counted', () => {
    it('keeps to the accounts in it', () => {
      expect(search({ kind: 'expense', categoryIds: ['food'] }, { onlyCurrency: 'RUB' }).accountIds).toEqual([1, 2]);
    });

    it('narrows the line\'s own accounts to it', () => {
      const line = { kind: 'expense', categoryIds: ['food'], sourceAccountIds: [1, 3] };
      expect(search(line, { onlyCurrency: 'RUB' }).accountIds).toEqual([1]);
    });

    it('has nothing to list when no account is in it, rather than listing every account', () => {
      const line = { kind: 'expense', categoryIds: ['food'], sourceAccountIds: [3] };
      expect(search(line, { onlyCurrency: 'RUB' })).toBeNull();
      expect(search({ kind: 'income', categoryIds: ['salary'] }, { onlyCurrency: 'EUR' })).toBeNull();
    });

    it('leaves a transfer target alone, which counts in any currency', () => {
      expect(search({ kind: 'transfer', toAccountId: 3 }, { onlyCurrency: 'RUB' }).accountIds).toEqual([3]);
    });
  });
});
