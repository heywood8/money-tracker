// Unmock the split contexts to use real implementations
jest.unmock('../../app/contexts/OperationsDataContext');
jest.unmock('../../app/contexts/OperationsActionsContext');
jest.unmock('../../app/contexts/AccountsDataContext');
jest.unmock('../../app/contexts/AccountsActionsContext');

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { useOperationsActions } from '../../app/contexts/OperationsActionsContext';
import { useOperationsData } from '../../app/contexts/OperationsDataContext';
import { OperationsProvider } from '../../app/contexts/OperationsContext';
import * as OperationsDB from '../../app/services/OperationsDB';

jest.mock('../../app/services/OperationsDB');
jest.mock('../../app/services/PreferencesDB', () => ({
  setJsonPreference: jest.fn(() => Promise.resolve()),
  getJsonPreference: jest.fn(() => Promise.resolve(null)),
  setPreference: jest.fn(() => Promise.resolve()),
  getPreference: jest.fn(() => Promise.resolve(null)),
  deletePreference: jest.fn(() => Promise.resolve()),
  PREF_KEYS: { OPERATIONS_FILTERS: 'operations_active_filters' },
}));

jest.mock('../../app/services/eventEmitter', () => ({
  appEvents: { on: jest.fn(() => jest.fn()), emit: jest.fn() },
  EVENTS: { RELOAD_ALL: 'reload:all', OPERATION_CHANGED: 'operation:changed' },
}));

const mockAccounts = [
  { id: 'acc-rub', name: 'Card', currency: 'RUB' },
  { id: 'acc-usd', name: 'Dollars', currency: 'USD' },
];

jest.mock('../../app/contexts/AccountsDataContext', () => ({
  AccountsDataProvider: ({ children }) => children,
  useAccountsData: () => ({ accounts: mockAccounts, loading: false }),
}));

jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  AccountsActionsProvider: ({ children }) => children,
  useAccountsActions: () => ({ reloadAccounts: jest.fn() }),
}));

// Food > Groceries > Organic, Food > Cafe, and an unrelated Transport.
const mockCategories = [
  { id: 'cat-food', name: 'Food', type: 'folder', parentId: null },
  { id: 'cat-groceries', name: 'Groceries', type: 'folder', parentId: 'cat-food' },
  { id: 'cat-organic', name: 'Organic', type: 'expense', parentId: 'cat-groceries' },
  { id: 'cat-cafe', name: 'Cafe', type: 'expense', parentId: 'cat-food' },
  { id: 'cat-transport', name: 'Transport', type: 'expense', parentId: null },
];

jest.mock('../../app/contexts/CategoriesContext', () => ({
  CategoriesProvider: ({ children }) => children,
  useCategories: () => ({
    categories: mockCategories,
    getCategoryPath: (id) => {
      const path = [];
      let current = mockCategories.find(c => c.id === id);
      while (current) {
        path.unshift(current);
        current = mockCategories.find(c => c.id === current.parentId);
      }
      return path;
    },
    loading: false,
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  LocalizationProvider: ({ children }) => children,
  useLocalization: () => ({ t: (key) => key, currentLanguage: 'en' }),
}));

jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: jest.fn(), hideDialog: jest.fn() }),
}));

const wrapper = ({ children }) => <OperationsProvider>{children}</OperationsProvider>;

const op = (id, categoryId, overrides = {}) => ({
  id,
  type: 'expense',
  accountId: 'acc-rub',
  categoryId,
  amount: '100',
  description: id,
  date: '2026-11-10',
  ...overrides,
});

const lastAllDatesFilters = () => {
  const calls = OperationsDB.getFilteredOperationsAllDates.mock.calls;
  return calls[calls.length - 1][0];
};

const setup = async () => {
  const hook = await renderHook(
    () => ({ actions: useOperationsActions(), data: useOperationsData() }),
    { wrapper },
  );
  await waitFor(() => expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalled());
  return hook;
};

describe('category filter that names a folder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
    // The mock stands in for SQL and returns every row, so what the in-memory
    // pass keeps is what the test observes.
    OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([
      op('in-folder', 'cat-food'),
      op('in-child', 'cat-groceries'),
      op('in-grandchild', 'cat-organic'),
      op('in-sibling', 'cat-cafe'),
      op('elsewhere', 'cat-transport'),
    ]);
  });

  it('sends the folder and every descendant to SQL', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-food'] }); });

    await waitFor(() => {
      expect(lastAllDatesFilters().categoryIds).toEqual(
        ['cat-food', 'cat-groceries', 'cat-cafe', 'cat-organic'],
      );
    });
  });

  it('keeps the folder and its descendants in the in-memory pass', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-food'] }); });

    await waitFor(() => {
      expect(result.current.data.operations.map(o => o.id).sort()).toEqual(
        ['in-child', 'in-folder', 'in-grandchild', 'in-sibling'],
      );
    });
  });

  it('leaves the persisted category ids as the user picked them', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-food'] }); });

    await waitFor(() => expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalled());
    expect(result.current.data.searchState.categoryIds).toEqual(['cat-food']);
    expect(result.current.data.activeFilters.categoryIds).toEqual(['cat-food']);
  });

  it('does not widen a leaf category', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-cafe'] }); });

    await waitFor(() => {
      expect(result.current.data.operations.map(o => o.id)).toEqual(['in-sibling']);
    });
    expect(lastAllDatesFilters().categoryIds).toEqual(['cat-cafe']);
  });
});

describe('searchSummary', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
    OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([
      op('a', 'cat-cafe', { amount: '0.1' }),
      op('b', 'cat-cafe', { amount: '0.2' }),
      op('c', 'cat-cafe', { amount: '5', accountId: 'acc-usd' }),
      op('d', 'cat-cafe', { type: 'income', amount: '50' }),
      op('e', 'cat-cafe', { type: 'transfer', amount: '999', toAccountId: 'acc-usd' }),
    ]);
  });

  it('is null while no search is active', async () => {
    const { result } = await setup();
    expect(result.current.data.searchSummary).toBeNull();
  });

  it('counts and sums the filtered operations per currency once a search is active', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-cafe'] }); });

    await waitFor(() => {
      const summary = result.current.data.searchSummary;
      expect(summary.count).toBe(5);
      expect(summary.byCurrency.RUB.expense).toBe('0.30');
      expect(summary.byCurrency.RUB.income).toBe('50.00');
      expect(summary.byCurrency.USD.expense).toBe('5.00');
    });
  });

  it('is null while the rows on screen belong to the previous filters', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-cafe'] }); });
    await waitFor(() => expect(result.current.data.searchSummary).not.toBeNull());

    // The next load stays pending: the old rows are narrowed in memory through
    // the new filter, and a total over them would be the old answer.
    let finishLoad;
    OperationsDB.getFilteredOperationsAllDates.mockReturnValueOnce(
      new Promise((resolve) => { finishLoad = resolve; }),
    );
    await act(async () => { result.current.actions.updateSearchFilters({ types: ['expense'] }); });

    await waitFor(() => expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(2));
    expect(result.current.data.searchSummary).toBeNull();

    await act(async () => { finishLoad([op('a', 'cat-cafe', { amount: '7' })]); });

    await waitFor(() => {
      expect(result.current.data.searchSummary.count).toBe(1);
      expect(result.current.data.searchSummary.byCurrency.RUB.expense).toBe('7.00');
    });
  });

  it('is null for whitespace-only text, which loads only the current week', async () => {
    // A ledger with history: the current week is empty but older rows exist, so
    // the unfiltered load keeps paging (hasMoreOperations stays true).
    OperationsDB.getNextOldestOperation.mockResolvedValue(op('older', 'cat-cafe', { date: '2020-01-01' }));
    const { result } = await setup();

    await act(async () => { result.current.actions.setSearchText(' '); });

    await waitFor(() => expect(OperationsDB.getOperationsByWeekOffset.mock.calls.length).toBeGreaterThan(0));
    expect(result.current.data.hasActiveSearch).toBe(true);
    expect(result.current.data.searchSummary).toBeNull();
  });

  it('goes back to null when the search is cleared', async () => {
    const { result } = await setup();

    await act(async () => { result.current.actions.updateSearchFilters({ categoryIds: ['cat-cafe'] }); });
    await waitFor(() => expect(result.current.data.searchSummary).not.toBeNull());

    await act(async () => { result.current.actions.clearAllSearch(); });

    await waitFor(() => expect(result.current.data.searchSummary).toBeNull());
  });
});
