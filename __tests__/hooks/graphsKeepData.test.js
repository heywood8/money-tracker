/**
 * What the Graphs hooks hand over while they load again: the figures already on
 * screen, still marked as what they are, and no spinner in their place.
 */
import { renderHook, act } from '@testing-library/react-native';
import useBalanceHistory from '../../app/hooks/useBalanceHistory';
import useCategoryOperations from '../../app/hooks/useCategoryOperations';
import useExpenseData from '../../app/hooks/useExpenseData';
import useIncomeData from '../../app/hooks/useIncomeData';
import useMonthlyTrendSeries from '../../app/hooks/useMonthlyTrendSeries';
import * as BalanceHistoryDB from '../../app/services/BalanceHistoryDB';
import * as OperationsDB from '../../app/services/OperationsDB';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';

jest.unmock('../../app/services/eventEmitter');
jest.mock('../../app/services/BalanceHistoryDB', () => ({
  formatDate: jest.requireActual('../../app/utils/dateUtils').formatLocalDate,
  getBalanceHistory: jest.fn(() => Promise.resolve([])),
  getAccountBalanceOnOrBeforeDate: jest.fn(() => Promise.resolve(null)),
}));
jest.mock('../../app/services/CategoriesDB', () => ({
  getAllDescendants: jest.fn(() => Promise.resolve([])),
}));
jest.mock('../../app/services/OperationsDB', () => ({
  getSpendingByCategoryAndCurrency: jest.fn(),
  getIncomeByCategoryAndCurrency: jest.fn(),
  getOperationsByCategoryAndCurrency: jest.fn(),
  getMonthlyTotalsHistoryByCategories: jest.fn(),
  getEarliestTrendMonth: jest.fn(() => Promise.resolve(null)),
  getTotalExpenses: jest.fn(() => Promise.resolve('0')),
  getTotalIncome: jest.fn(() => Promise.resolve('0')),
  getTransferTotals: jest.fn(() => Promise.resolve({ incoming: '0', outgoing: '0' })),
  getMonthlyExpenseTotals: jest.fn(() => Promise.resolve({})),
  getAccountDayDeltas: jest.fn(() => Promise.resolve([])),
  getFirstOperationDate: jest.fn(() => Promise.resolve(null)),
  getDailyExpenseTotals: jest.fn(() => Promise.resolve({})),
}));

const colors = { text: '#000' };
const t = (key) => key;
const categories = [
  { id: 'food', name: 'Food', parentId: null, icon: 'food', categoryType: 'expense', isShadow: false },
  { id: 'fun', name: 'Fun', parentId: null, icon: 'star', categoryType: 'expense', isShadow: false },
];
const thisMonth = () => BalanceHistoryDB.formatDate(new Date()).slice(0, 7);
const totalsOf = (total) => [{ category_id: 'food', total }];

// Each: the hook over { month, currency }, its query, rows holding one amount,
// and that amount read back out of the hook with its currency and its spinner.
const HOOKS = {
  expenses: {
    use: ({ month, currency }) => useExpenseData(2024, month, currency, 'all', categories, colors, t),
    query: OperationsDB.getSpendingByCategoryAndCurrency,
    rows: totalsOf,
    read: (r) => [r.totalExpenses, r.currency, r.loading],
    reload: (r) => r.loadExpenseData(),
  },
  income: {
    use: ({ month, currency }) => useIncomeData(2024, month, currency, 'all', categories, colors, t),
    query: OperationsDB.getIncomeByCategoryAndCurrency,
    rows: totalsOf,
    read: (r) => [r.totalIncome, r.currency, r.loadingIncome],
    reload: (r) => r.loadIncomeData(),
  },
  'a category\'s operations': {
    use: ({ month, currency }) => useCategoryOperations(2024, month, currency, 'food', 'expense'),
    query: OperationsDB.getOperationsByCategoryAndCurrency,
    rows: (amount) => [{ id: 1, amount }],
    read: (r) => [Number(r.operations[0]?.amount), r.currency, r.loadingOperations],
  },
  trends: {
    use: ({ currency }) => useMonthlyTrendSeries(currency, 'all'),
    query: OperationsDB.getMonthlyTotalsHistoryByCategories,
    rows: (total) => [{ yearMonth: thisMonth(), total }],
    read: (r) => [r.monthlyData.at(-1)?.total, r.currency, r.loading],
  },
};

describe.each(Object.keys(HOOKS))('Graphs data while loading again: %s', (name) => {
  const { use, query, rows, read, reload } = HOOKS[name];

  const loaded = async () => {
    query.mockReset().mockResolvedValue(rows('10'));
    const view = await renderHook(use, { initialProps: { month: 0, currency: 'USD' } });
    if (reload) await act(async () => { await reload(view.result.current); });
    expect(read(view.result.current)).toEqual([10, 'USD', false]);

    let land;
    query.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    return { ...view, land: (amount) => act(async () => { land(rows(amount)); }) };
  };

  it('an event swaps the figures without a spinner', async () => {
    const { result, land } = await loaded();
    await act(async () => { appEvents.emit(EVENTS.OPERATION_CHANGED); });
    expect(read(result.current)).toEqual([10, 'USD', false]);
    await land('25');
    expect(read(result.current)).toEqual([25, 'USD', false]);
  });

  it('another currency leaves the old figures in their own until the new ones land', async () => {
    const { result, rerender, land } = await loaded();
    await rerender({ month: 0, currency: 'EUR' });
    if (reload) await act(async () => { reload(result.current); });
    expect(read(result.current)).toEqual([10, 'USD', false]);
    await land('9');
    expect(read(result.current)).toEqual([9, 'EUR', false]);
  });
});

it('another category\'s operations are never shown under this one\'s name', async () => {
  OperationsDB.getOperationsByCategoryAndCurrency.mockReset().mockResolvedValue([{ id: 1, amount: '10' }]);
  const { result, rerender } = await renderHook(
    ({ id }) => useCategoryOperations(2024, 0, 'USD', id, 'expense'), { initialProps: { id: 'food' } },
  );
  await act(async () => {});
  OperationsDB.getOperationsByCategoryAndCurrency.mockReturnValue(new Promise(() => {}));
  await rerender({ id: 'fun' });
  expect(result.current.loadingOperations).toBe(true);
});

it('another series\' bars are never shown under this one\'s name', async () => {
  OperationsDB.getMonthlyTotalsHistoryByCategories.mockReset().mockResolvedValue([]);
  const { result, rerender } = await renderHook(
    ({ type }) => useMonthlyTrendSeries('USD', 'all', false, type), { initialProps: { type: 'income' } },
  );
  await act(async () => {});
  expect(result.current.loading).toBe(false);
  OperationsDB.getMonthlyTotalsHistoryByCategories.mockReturnValue(new Promise(() => {}));
  await rerender({ type: 'expense' });
  expect(result.current.loading).toBe(true);
});

it('the balance keeps the month and the account it belongs to until the next one lands', async () => {
  BalanceHistoryDB.getBalanceHistory.mockResolvedValue([{ date: '2024-01-05', balance: '10' }]);
  const { result, rerender } = await renderHook(
    ({ account, month }) => useBalanceHistory(account, 2024, month), { initialProps: { account: 'a', month: 0 } },
  );
  await act(async () => { await result.current.loadBalanceHistory(); });
  const january = result.current.balanceHistoryData;
  expect(january.shownFor).toMatchObject({ accountId: 'a', year: 2024, month: 0 });
  expect(result.current.loadingBalanceHistory).toBe(false);

  let land;
  BalanceHistoryDB.getBalanceHistory.mockReturnValue(new Promise((resolve) => { land = resolve; }));
  await rerender({ account: 'b', month: 1 });
  await act(async () => { result.current.loadBalanceHistory(); });
  expect(result.current.balanceHistoryData).toBe(january);
  expect(result.current.loadingBalanceHistory).toBe(false);

  await act(async () => { land([{ date: '2024-02-05', balance: '20' }]); });
  expect(result.current.balanceHistoryData.shownFor).toMatchObject({ accountId: 'b', year: 2024, month: 1 });
});
