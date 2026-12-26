// Unmock the split contexts to use real implementations
jest.unmock('../../app/contexts/OperationsDataContext');
jest.unmock('../../app/contexts/OperationsActionsContext');
jest.unmock('../../app/contexts/AccountsDataContext');
jest.unmock('../../app/contexts/AccountsActionsContext');

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { useOperationsData } from '../../app/contexts/OperationsDataContext';
import { useOperationsActions } from '../../app/contexts/OperationsActionsContext';
import { OperationsProvider } from '../../app/contexts/OperationsContext';
import * as OperationsDB from '../../app/services/OperationsDB';
import * as PreferencesDB from '../../app/services/PreferencesDB';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import { formatLocalDate } from '../../app/utils/dateUtils';

jest.mock('../../app/services/OperationsDB');
jest.mock('../../app/services/PreferencesDB', () => ({
  setJsonPreference: jest.fn(() => Promise.resolve()),
  getJsonPreference: jest.fn(() => Promise.resolve(null)),
  setPreference: jest.fn(() => Promise.resolve()),
  getPreference: jest.fn(() => Promise.resolve(null)),
  deletePreference: jest.fn(() => Promise.resolve()),
  PREF_KEYS: {
    OPERATIONS_FILTERS: 'operations_active_filters',
    LANGUAGE: 'language',
    THEME: 'theme',
    GOOGLE_SHEETS_ID: 'google_sheets_id',
    DAILY_BACKUP_ENABLED: 'daily_backup_enabled',
    LAST_BACKUP_DATE: 'last_backup_date',
    HIDE_BALANCES: 'hide_balances',
  },
}));

jest.mock('../../app/services/eventEmitter', () => ({
  appEvents: {
    on: jest.fn(() => jest.fn()),
    emit: jest.fn(),
  },
  EVENTS: {
    RELOAD_ALL: 'reload:all',
    OPERATION_CHANGED: 'operation:changed',
  },
}));

const mockAccounts = [
  { id: 'acc-1', name: 'Cash', balance: '100', currency: 'USD' },
];

jest.mock('../../app/contexts/AccountsDataContext', () => ({
  AccountsDataProvider: ({ children }) => children,
  useAccountsData: () => ({ accounts: mockAccounts, loading: false }),
}));

const mockReloadAccounts = jest.fn();
jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  AccountsActionsProvider: ({ children }) => children,
  useAccountsActions: () => ({ reloadAccounts: mockReloadAccounts }),
}));

const mockCategories = [
  { id: 'cat-1', name: 'Food', type: 'expense', parentId: null },
  { id: 'cat-2', name: 'Transport', type: 'expense', parentId: null },
  { id: 'cat-1-1', name: 'Snacks', type: 'expense', parentId: 'cat-1' },
];

jest.mock('../../app/contexts/CategoriesContext', () => ({
  CategoriesProvider: ({ children }) => children,
  useCategories: () => ({
    categories: mockCategories,
    getCategoryPath: (id) => {
      const cats = mockCategories;
      const path = [];
      let current = cats.find(c => c.id === id);
      while (current) {
        path.unshift(current);
        current = cats.find(c => c.id === current.parentId);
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

describe('OperationsActionsContext - structural filter reload detection', () => {
  let mockSetJsonPreference;

  beforeEach(() => {
    jest.clearAllMocks();
    OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
    OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
    OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
    mockSetJsonPreference = PreferencesDB.setJsonPreference;
  });

  const wrapper = ({ children }) => (
    <OperationsProvider>{children}</OperationsProvider>
  );

  const setupHook = async () => await renderHook(
    () => ({
      data: useOperationsData(),
      actions: useOperationsActions(),
    }),
    { wrapper },
  );

  // The list pages back on its own while it is short, so a page may still be on its
  // way when a reload, a search or a jump replaces the list under it.
  describe('a page of history overtaken by a new list', () => {
    const op = (id, date) => ({ id, type: 'expense', amount: '1', date, accountId: 'a1' });
    const ids = (result) => result.current.data.operations.map((o) => o.id);

    const startPage = async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([op('w0', '2025-03-20')]);
      const { result } = await setupHook();
      await waitFor(() => expect(ids(result)).toEqual(['w0']));
      OperationsDB.getOperationsBefore.mockImplementation(async (before) => {
        if (before === '2025-03-20') return [op('w1', '2025-03-12')];
        return before === '2025-03-12' ? [op('w2', '2025-03-04')] : [];
      });
      await act(async () => { await result.current.actions.loadMoreOperations(); });
      expect(ids(result)).toEqual(['w0', 'w1']);

      let land;
      OperationsDB.getOperationsBefore.mockImplementationOnce(
        () => new Promise((resolve) => { land = () => resolve([op('w2', '2025-03-04')]); }),
      );
      let page;
      await act(async () => { page = result.current.actions.loadMoreOperations(); });
      return { result, landPage: () => act(async () => { land(); await page; }) };
    };

    afterEach(() => OperationsDB.getOperationsBefore.mockReset());

    it('leaves no hole after a reload, and goes on from the new end', async () => {
      const { result, landPage } = await startPage();
      await act(async () => { await result.current.actions.loadInitialOperations(undefined, false); });
      expect(ids(result)).toEqual(['w0']);

      await landPage();
      expect(ids(result)).toEqual(['w0', 'w1']);
      expect(result.current.data.loadingMore).toBe(false);
    });

    it('waits for a reload already under way before it reads where to go on from', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      expect(ids(result)).toEqual(['w0', 'w1', 'w2']);

      let landReload;
      OperationsDB.getOperationsByWeekOffset.mockReturnValueOnce(new Promise((resolve) => { landReload = resolve; }));
      let reload; let page;
      await act(async () => {
        reload = result.current.actions.loadInitialOperations(undefined, false);
        page = result.current.actions.loadMoreOperations();
      });
      await act(async () => { landReload([op('w0', '2025-03-20')]); await reload; await page; });

      expect(ids(result)).toEqual(['w0', 'w1']);
    });

    it('a jump that fails makes good the load it cancelled', async () => {
      const { result, landPage } = await startPage();
      let landSearch;
      OperationsDB.getFilteredOperationsAllDates.mockReturnValueOnce(new Promise((resolve) => { landSearch = resolve; }));
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([op('hit', '2024-01-01')]);
      await act(async () => { result.current.actions.updateFilters({ types: ['expense'] }); });
      OperationsDB.getFilteredOperationsByDateRange.mockRejectedValueOnce(new Error('locked'));
      await act(async () => { await result.current.actions.jumpToDate('2025-03-12'); });

      await act(async () => { landSearch([]); });
      await landPage();
      expect(ids(result)).toEqual(['hit']);
      expect(result.current.data.resultsFilters).toBe(result.current.data.activeFilters);
    });

    it('a jump that fails with nothing else under way leaves the list alone', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      OperationsDB.getOperationsByDateRange.mockRejectedValueOnce(new Error('locked'));
      await act(async () => { await result.current.actions.jumpToDate('2024-01-01'); });

      expect(ids(result)).toEqual(['w0', 'w1', 'w2']);
      expect(result.current.data.loading).toBe(false);
    });

    it('a background reload during a jump reads the jump again', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      let landJump;
      OperationsDB.getOperationsByDateRange.mockReturnValueOnce(new Promise((resolve) => { landJump = resolve; }));
      OperationsDB.getOperationsByDateRange.mockResolvedValueOnce([op('w0', '2025-03-20'), op('booked', '2024-01-01')]);
      await act(async () => { result.current.actions.jumpToDate('2024-01-01'); });
      await act(async () => { await result.current.actions.loadInitialOperations(undefined, false); });
      expect(result.current.data.loading).toBe(false);

      await act(async () => { landJump([op('w0', '2025-03-20')]); });
      expect(ids(result)).toEqual(['w0', 'booked']);
    });

    it('a search started during a jump wins over it', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      let landJump;
      OperationsDB.getOperationsByDateRange.mockReturnValueOnce(new Promise((resolve) => { landJump = resolve; }));
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([op('hit', '2024-01-01')]);
      await act(async () => { result.current.actions.jumpToDate('2024-01-01'); });
      await act(async () => { await result.current.actions.updateSearchFilters({ types: ['expense'] }); });

      await act(async () => { landJump([op('old', '2024-01-01')]); });
      expect(ids(result)).toEqual(['hit']);
      expect(result.current.data.loading).toBe(false);
    });

    it('stays loading until the newest of the loads lands', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      let landSearch; let landJump;
      OperationsDB.getOperationsByDateRange.mockReturnValueOnce(new Promise(() => {}));
      OperationsDB.getFilteredOperationsAllDates.mockReturnValueOnce(new Promise((resolve) => { landSearch = resolve; }));
      OperationsDB.getFilteredOperationsByDateRange.mockReturnValueOnce(new Promise((resolve) => { landJump = resolve; }));
      await act(async () => { result.current.actions.jumpToDate('2024-06-01'); });
      await act(async () => { result.current.actions.updateSearchFilters({ types: ['expense'] }); });
      await act(async () => { result.current.actions.jumpToDate('2024-01-01'); });

      await act(async () => { landSearch([]); });
      expect(result.current.data.loading).toBe(true);
      await act(async () => { landJump([op('target', '2024-01-01')]); });
      expect(result.current.data.loading).toBe(false);
      expect(ids(result)).toEqual(['target']);
    });

    it('jumps with the same resolved filters as the search it is in', async () => {
      const { result } = await startPage();
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
      await act(async () => { await result.current.actions.updateSearchFilters({ categoryIds: ['cat-1'] }); });
      const searched = OperationsDB.getFilteredOperationsAllDates.mock.calls.at(-1)[0];
      expect(searched.categoryIds).toEqual(['cat-1', 'cat-1-1']);
      OperationsDB.getFilteredOperationsByDateRange.mockResolvedValueOnce([]);
      await act(async () => { await result.current.actions.jumpToDate('2024-01-01'); });

      expect(OperationsDB.getFilteredOperationsByDateRange.mock.calls.at(-1)[2]).toEqual(searched);
    });

    it('adds nothing to the results of a search', async () => {
      const { result, landPage } = await startPage();
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([op('hit', '2024-01-01')]);
      await act(async () => { await result.current.actions.updateFilters({ types: ['expense'] }); });
      await waitFor(() => expect(ids(result)).toEqual(['hit']));

      await landPage();
      expect(ids(result)).toEqual(['hit']);
    });

    it('brings the rest of a search at once after a jump to a date inside it', async () => {
      const { result, landPage } = await startPage();
      await landPage();
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([op('w0', '2025-03-20')]);
      await act(async () => { await result.current.actions.updateSearchFilters({ types: ['expense'] }); });
      OperationsDB.getFilteredOperationsByDateRange.mockResolvedValueOnce([op('w0', '2025-03-20')]);
      await act(async () => { await result.current.actions.jumpToDate('2025-03-20'); });
      expect(result.current.data.hasMoreOperations).toBe(true);

      OperationsDB.getFilteredOperationsByDateRange.mockResolvedValueOnce([
        op('w0', '2025-03-20'), op('hit', '2024-01-01'), op('old', '2023-01-01'),
      ]);
      await act(async () => { await result.current.actions.loadMoreOperations(); });
      expect(OperationsDB.getFilteredOperationsByDateRange).toHaveBeenLastCalledWith(
        '0000-01-01', '2025-03-20', expect.objectContaining({ types: ['expense'] }),
      );
      expect(ids(result)).toEqual(['w0', 'hit', 'old']);
      expect(result.current.data.hasMoreOperations).toBe(false);
    });

    it('goes on from the day jumped to', async () => {
      const { result, landPage } = await startPage();
      OperationsDB.getOperationsByDateRange.mockResolvedValueOnce([op('w0', '2025-03-20'), op('w1', '2025-03-12')]);
      await act(async () => { await result.current.actions.jumpToDate('2025-03-12'); });

      await landPage();
      expect(ids(result)).toEqual(['w0', 'w1', 'w2']);
    });
  });

  // A bank notification booked in the background, a balance edit, a category change:
  // each used to replace whatever had been scrolled to with the current week.
  describe('a background reload over older history', () => {
    const op = (id, date) => ({ id, type: 'expense', amount: '1', date, accountId: 'a1' });
    const ids = (result) => result.current.data.operations.map((o) => o.id);
    const reloadAll = () => act(async () => {
      appEvents.on.mock.calls.filter(([event]) => event === EVENTS.RELOAD_ALL).at(-1)[1]();
    });
    let ledger;

    beforeEach(() => {
      ledger = [op('w0', '2025-03-20'), op('w1', '2025-03-12'), op('w2', '2025-03-04')];
      OperationsDB.getOperationsByWeekOffset.mockImplementation(async () => ledger.filter(o => o.date >= '2025-03-14'));
      OperationsDB.getOperationsByDateRange.mockImplementation(async (from, to) => (
        ledger.filter(o => o.date >= from && o.date <= to)
      ));
      OperationsDB.getNextOldestOperation.mockImplementation(async (before) => (
        ledger.find(o => o.date < before) ?? null
      ));
      // A page here is one day.
      OperationsDB.getOperationsBefore.mockImplementation(async (before) => {
        const next = ledger.find(o => o.date < before);
        return next ? ledger.filter(o => o.date === next.date) : [];
      });
    });

    afterEach(() => {
      OperationsDB.getOperationsByDateRange.mockReset();
      OperationsDB.getNextOldestOperation.mockReset();
      OperationsDB.getOperationsBefore.mockReset();
    });

    const setupPaged = async () => {
      const { result } = await setupHook();
      await waitFor(() => expect(ids(result)).toEqual(['w0']));
      await act(async () => { await result.current.actions.loadMoreOperations(); });
      expect(ids(result)).toEqual(['w0', 'w1']);
      return result;
    };

    it('keeps what was paged in, brings the new row, and pages on from the same end', async () => {
      const result = await setupPaged();
      ledger = [op('booked', '2025-03-21'), ...ledger];
      await reloadAll();
      expect(ids(result)).toEqual(['booked', 'w0', 'w1']);

      await reloadAll();
      expect(ids(result)).toEqual(['booked', 'w0', 'w1']);
      await act(async () => { await result.current.actions.loadMoreOperations(); });
      expect(ids(result)).toEqual(['booked', 'w0', 'w1', 'w2']);
    });

    it('reaches as far back as before when its oldest row is gone', async () => {
      const result = await setupPaged();
      ledger = ledger.filter(o => o.id !== 'w1');
      await reloadAll();
      expect(ids(result)).toEqual(['w0']);

      ledger = [op('w0', '2025-03-20'), op('late', '2025-03-13'), op('w2', '2025-03-04')];
      await reloadAll();
      expect(ids(result)).toEqual(['w0', 'late']);
    });

    it('keeps the date jumped to, and finds a row booked between it and the first one', async () => {
      const result = await setupPaged();
      await act(async () => { await result.current.actions.jumpToDate('2025-03-01'); });
      expect(ids(result)).toEqual(['w0', 'w1', 'w2']);

      ledger = [...ledger, op('booked', '2025-03-02')];
      await reloadAll();
      expect(ids(result)).toEqual(['w0', 'w1', 'w2', 'booked']);
    });

    // A hundred rows on one day, so that the older ones are past what the top keeps.
    const setupLongList = async () => {
      ledger = [
        op('w0', '2025-03-20'),
        ...Array.from({ length: 100 }, (_, i) => op(`b${i}`, '2025-03-12')),
        op('w2', '2025-03-04'),
      ];
      const { result } = await setupHook();
      await waitFor(() => expect(ids(result)).toEqual(['w0']));
      await act(async () => { await result.current.actions.jumpToDate('2025-03-01'); });
      expect(ids(result)).toHaveLength(102);
      return result;
    };

    it('lets go of the far history once the list is back at its top, never in the middle', async () => {
      const result = await setupLongList();
      await act(async () => { result.current.actions.reportListAtTop(false); });
      await reloadAll();
      expect(ids(result)).toHaveLength(102);

      await act(async () => { result.current.actions.reportListAtTop(true); });
      await reloadAll();
      expect(ids(result)).toHaveLength(101);
      expect(ids(result).at(-1)).toBe('b99');
      await act(async () => { await result.current.actions.loadMoreOperations(); });
      expect(ids(result).at(-1)).toBe('w2');
    });

    it('reads the rest when the list leaves its top during the reload', async () => {
      const result = await setupLongList();
      await act(async () => { result.current.actions.reportListAtTop(true); });
      const read = OperationsDB.getOperationsByDateRange.getMockImplementation();
      let land;
      OperationsDB.getOperationsByDateRange.mockImplementationOnce((from, to) => (
        new Promise((resolve) => { land = () => resolve(read(from, to)); })
      ));
      await reloadAll();
      await act(async () => { result.current.actions.reportListAtTop(false); });
      await act(async () => { land(); });
      expect(ids(result)).toHaveLength(102);
    });

    it('keeps the date jumped to from the top until the list has scrolled there', async () => {
      const result = await setupLongList();
      await act(async () => { result.current.actions.reportListAtTop(true); });
      await act(async () => { await result.current.actions.jumpToDate('2025-03-01'); });
      await reloadAll();
      expect(ids(result)).toHaveLength(102);
    });

    it('shows the whole current week after a jump to a day inside it', async () => {
      const day = (back) => {
        const date = new Date();
        date.setDate(date.getDate() - back);
        return formatLocalDate(date);
      };
      ledger = [op('today', day(0)), op('earlier', day(5))];
      OperationsDB.getOperationsByWeekOffset.mockImplementation(async () => ledger.filter(o => o.date >= day(6)));
      const { result } = await setupHook();
      await act(async () => { await result.current.actions.jumpToDate(day(2)); });
      expect(ids(result)).toEqual(['today']);

      await reloadAll();
      expect(ids(result)).toEqual(['today', 'earlier']);
    });

    it('keeps the place after a split', async () => {
      const result = await setupPaged();
      OperationsDB.splitOperation.mockImplementationOnce(async () => {
        ledger = [ledger[0], ledger[1], op('part', '2025-03-12'), ledger[2]];
      });
      await act(async () => { await result.current.actions.splitOperation('w1', {}, {}); });
      expect(ids(result)).toEqual(['w0', 'w1', 'part']);
    });

    it('goes back to the current week when a search is cleared', async () => {
      const result = await setupPaged();
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([op('hit', '2024-01-01')]);
      await act(async () => { await result.current.actions.updateSearchFilters({ types: ['expense'] }); });
      await reloadAll();
      expect(ids(result)).toEqual(['hit']);

      await act(async () => { await result.current.actions.updateSearchFilters({ types: [] }); });
      expect(ids(result)).toEqual(['w0']);
      await reloadAll();
      expect(ids(result)).toEqual(['w0']);
    });

    it('goes back to the current week on a pull to refresh', async () => {
      const result = await setupPaged();
      await act(async () => { await result.current.actions.loadInitialOperations(undefined, false); });
      expect(ids(result)).toEqual(['w0']);
      await reloadAll();
      expect(ids(result)).toEqual(['w0']);
    });

    it('starts over from the current week once the ledger has been emptied', async () => {
      const result = await setupPaged();
      ledger = [];
      await reloadAll();
      expect(ids(result)).toEqual([]);
      expect(result.current.data.hasMoreOperations).toBe(false);

      ledger = [op('n0', '2025-03-20'), op('n1', '2025-03-12')];
      await reloadAll();
      expect(ids(result)).toEqual(['n0']);
    });
  });

  // Jumping to a date used to load that date through today only, and then mark
  // "nothing newer": an operation dated ahead could never be paged back in.
  describe('jumpToDate keeps future-dated operations', () => {
    it('loads from the picked date with no upper bound', async () => {
      const futureRent = { id: 9, type: 'expense', amount: '500', date: '2999-01-01', accountId: 'a1' };
      const pastCoffee = { id: 1, type: 'expense', amount: '3', date: '2025-03-10', accountId: 'a1' };
      OperationsDB.getOperationsByDateRange.mockResolvedValueOnce([futureRent, pastCoffee]);
      const { result } = await setupHook();
      await waitFor(() => expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1));

      await act(async () => {
        await result.current.actions.jumpToDate('2025-03-01');
      });

      const [from, to] = OperationsDB.getOperationsByDateRange.mock.calls[0];
      expect(from).toBe('2025-03-01');
      expect(to >= '2999-01-01').toBe(true);
      expect(result.current.data.operations.map(op => op.id)).toContain(9);
    });
  });

  describe('text search triggers all-dates DB query', () => {
    beforeEach(() => {
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
    });

    it('calls getFilteredOperationsAllDates (not week-offset) when searchText is set', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.setSearchText('coffee');
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });

      // Week-offset queries are not used for text search
      expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      expect(OperationsDB.getFilteredOperationsByWeekOffset).not.toHaveBeenCalled();
    });

    it('calls getFilteredOperationsAllDates with the search text in filters', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.setSearchText('Самолет');
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });

      const [filters] = OperationsDB.getFilteredOperationsAllDates.mock.calls[0];
      expect(filters.searchText).toBe('Самолет');
    });

    it('calls getOperationsByWeekOffset when searchText is cleared', async () => {
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => { result.current.actions.setSearchText('coffee'); });
      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });

      await act(async () => { result.current.actions.setSearchText(''); });
      await waitFor(() => {
        // Clearing text restores unfiltered week-based load
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('structural filter changes trigger DB reload', () => {
    it('triggers reload when types filter changes', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({ types: ['expense'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
    });

    it('triggers reload when accountIds filter changes', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({ accountIds: ['acc-1'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
    });

    it('triggers reload when categoryIds filter changes', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({ categoryIds: ['cat-1'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
    });

    it('triggers reload when dateRange filter changes', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({
          dateRange: { startDate: '2026-01-01', endDate: '2026-12-31' },
        });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
    });

    it('triggers reload when amountRange filter changes', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({
          amountRange: { min: 10, max: 500 },
        });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
    });

    it('passes the updated filters to the filtered DB query', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({ types: ['income'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });

      const [filters] = OperationsDB.getFilteredOperationsAllDates.mock.calls[0];
      expect(filters.types).toEqual(['income']);
    });
  });

  describe('text + structural change combination', () => {
    it('text change calls getFilteredOperationsAllDates; adding structural filter also uses it', async () => {
      OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([]);
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      // Text triggers all-dates query
      await act(async () => { result.current.actions.setSearchText('grocery'); });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
      });
      expect(OperationsDB.getFilteredOperationsByWeekOffset).not.toHaveBeenCalled();

      // Adding a structural filter with text still uses all-dates query (text present)
      await act(async () => {
        result.current.actions.updateSearchFilters({ types: ['expense'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(2);
      });
      expect(OperationsDB.getFilteredOperationsByWeekOffset).not.toHaveBeenCalled();
    });
  });

  describe('filters are kept for the session only', () => {
    it('does NOT call setJsonPreference on initial mount', async () => {
      setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      expect(mockSetJsonPreference).not.toHaveBeenCalled();
    });

    it('does not write the search text to preferences', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => { result.current.actions.setSearchText('coffee'); });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalled();
      });
      expect(mockSetJsonPreference).not.toHaveBeenCalled();
    });

    it('does not write a structural filter to preferences', async () => {
      const { result } = await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        result.current.actions.updateSearchFilters({ labels: ['coffee'] });
      });

      await waitFor(() => {
        expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalled();
      });
      expect(mockSetJsonPreference).not.toHaveBeenCalled();
    });

    it('never reads a saved filter set back on mount', async () => {
      await setupHook();

      await waitFor(() => {
        expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledTimes(1);
      });

      expect(PreferencesDB.getJsonPreference).not.toHaveBeenCalledWith('operations_active_filters');
    });

    it('drops the filter set older builds saved', async () => {
      await setupHook();

      await waitFor(() => {
        expect(PreferencesDB.deletePreference).toHaveBeenCalledWith('operations_active_filters');
      });
    });
  });
});
