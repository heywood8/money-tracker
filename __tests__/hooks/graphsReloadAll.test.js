import React from 'react';
import { renderHook, act } from '@testing-library/react-native';
import { TabFocusProvider, useSetActiveTab } from '../../app/contexts/TabFocusContext';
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
  getBalanceHistory: jest.fn(() => Promise.resolve([])),
  getAccountBalanceOnOrBeforeDate: jest.fn(() => Promise.resolve(null)),
  formatDate: jest.fn(() => '2024-01-01'),
}));
jest.mock('../../app/services/CategoriesDB', () => ({
  getAllDescendants: jest.fn(() => Promise.resolve([])),
}));
jest.mock('../../app/services/OperationsDB', () => ({
  getSpendingByCategoryAndCurrency: jest.fn(() => Promise.resolve([])),
  getIncomeByCategoryAndCurrency: jest.fn(() => Promise.resolve([])),
  getOperationsByCategoryAndCurrency: jest.fn(() => Promise.resolve([])),
  getMonthlyTotalsHistoryByCategories: jest.fn(() => Promise.resolve([])),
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
];
const currentYearMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const HOOKS = [
  ['expenses by category', () => useExpenseData(2024, 0, 'USD', 'all', categories, colors, t),
    () => OperationsDB.getSpendingByCategoryAndCurrency],
  ['income by category', () => useIncomeData(2024, 0, 'USD', 'all', categories, colors, t),
    () => OperationsDB.getIncomeByCategoryAndCurrency],
  ['a category\'s operations', () => useCategoryOperations(2024, 0, 'USD', 'food', 'expense'),
    () => OperationsDB.getOperationsByCategoryAndCurrency],
  ['trends', () => useMonthlyTrendSeries('USD', 'all'),
    () => OperationsDB.getMonthlyTotalsHistoryByCategories],
  ['balance history', () => useBalanceHistory('account-1', 2024, 0),
    () => BalanceHistoryDB.getBalanceHistory],
];

/**
 * A fresh install opened the Graphs tab on zeros: its hooks read the database
 * before the demo operations were written, and the RELOAD_ALL that announces them
 * was not one of the events they listened to. Imports and automatically booked
 * bank notifications are announced the same way.
 */
describe('Graphs data after RELOAD_ALL', () => {
  const wrapper = ({ children }) => <TabFocusProvider>{children}</TabFocusProvider>;

  it.each(HOOKS)('%s: read again on the next visit to the tab', async (_, useData, getQuery) => {
    const { result } = await renderHook(() => {
      useData();
      return useSetActiveTab();
    }, { wrapper });
    await act(async () => {});
    getQuery().mockClear();

    await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
    expect(getQuery()).not.toHaveBeenCalled();

    await act(async () => { result.current('Graphs'); });
    expect(getQuery()).toHaveBeenCalled();
  });

  it.each(HOOKS)('%s: read again at once while the tab is open', async (_, useData, getQuery) => {
    const { result } = await renderHook(() => {
      useData();
      return useSetActiveTab();
    }, { wrapper });
    await act(async () => { result.current('Graphs'); });
    getQuery().mockClear();

    await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
    expect(getQuery()).toHaveBeenCalled();
  });

  // Two reloads in a row, the first read finishing last: the older answer is dropped.
  const RACES = [
    ['expenses', HOOKS[0], (data) => data.totalExpenses,
      (total) => [{ category_id: 'food', total }], 100],
    ['income', HOOKS[1], (data) => data.totalIncome,
      (total) => [{ category_id: 'food', total }], 100],
    ['a category\'s operations', HOOKS[2], (data) => data.operations,
      (total) => [{ id: 1, amount: total }], [{ id: 1, amount: '100' }]],
    ['trends', HOOKS[3], (data) => data.totalForWindow,
      (total) => [{ yearMonth: currentYearMonth(), total }], 100],
  ];

  it.each(RACES)('%s: a slow older read does not replace a newer one', async (_, [, useData, getQuery], read, rows, expected) => {
    const { result } = await renderHook(() => ({ data: useData(), setActiveTab: useSetActiveTab() }), { wrapper });
    await act(async () => { result.current.setActiveTab('Graphs'); });

    let finishOlder;
    getQuery()
      .mockImplementationOnce(() => new Promise(resolve => { finishOlder = resolve; }))
      .mockImplementationOnce(() => Promise.resolve(rows('100')));
    await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
    await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
    await act(async () => { finishOlder(rows('1')); });

    expect(read(result.current.data)).toEqual(expected);
  });
});
