import { summarizeOperations } from '../../app/utils/searchSummary';

const currencies = new Map([
  ['card', 'RUB'],
  ['cash', 'RUB'],
  ['usd', 'USD'],
]);

const op = (id, overrides = {}) => ({
  id,
  type: 'expense',
  amount: '100',
  accountId: 'card',
  date: '2026-11-10',
  ...overrides,
});

// Currency.add hands back fixed-point strings ("150.00"); compare as numbers so
// the tests pin the arithmetic, not the padding.
const numbers = (byCurrency) => Object.fromEntries(
  Object.entries(byCurrency).map(([code, sums]) => [
    code,
    { expense: Number(sums.expense), income: Number(sums.income) },
  ]),
);

describe('summarizeOperations', () => {
  it('sums expenses of a single currency', () => {
    const summary = summarizeOperations([op('a', { amount: '420' }), op('b', { amount: '280', accountId: 'cash' })], currencies);
    expect(summary.count).toBe(2);
    expect(numbers(summary.byCurrency)).toEqual({ RUB: { expense: 700, income: 0 } });
  });

  it('keeps currencies apart and sums income next to expense', () => {
    const summary = summarizeOperations([
      op('a', { amount: '6480' }),
      op('b', { amount: '120', accountId: 'usd' }),
      op('c', { type: 'income', amount: '85000' }),
    ], currencies);
    expect(summary.count).toBe(3);
    expect(numbers(summary.byCurrency)).toEqual({
      RUB: { expense: 6480, income: 85000 },
      USD: { expense: 120, income: 0 },
    });
  });

  it('counts transfers but does not sum them', () => {
    const summary = summarizeOperations([
      op('a', { type: 'transfer', amount: '1000', toAccountId: 'cash' }),
      op('b', { type: 'transfer', amount: '500', toAccountId: 'cash' }),
      op('c', { type: 'transfer', amount: '300', toAccountId: 'usd' }),
      op('d', { amount: '40' }),
      op('e', { amount: '60' }),
    ], currencies);
    expect(summary.count).toBe(5);
    expect(numbers(summary.byCurrency)).toEqual({ RUB: { expense: 100, income: 0 } });
  });

  it('returns a zero count and no totals for no operations', () => {
    expect(summarizeOperations([], currencies)).toEqual({ count: 0, byCurrency: {} });
  });

  it('adds in exact decimal arithmetic', () => {
    const summary = summarizeOperations([op('a', { amount: '0.1' }), op('b', { amount: '0.2' })], currencies);
    expect(summary.byCurrency.RUB.expense).toBe('0.30');
  });

  it('lists only transfers as a count with no currency entry', () => {
    const summary = summarizeOperations([op('a', { type: 'transfer', toAccountId: 'cash' })], currencies);
    expect(summary).toEqual({ count: 1, byCurrency: {} });
  });
});
