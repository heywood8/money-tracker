// The Category and Account sheets wired to the real search state: what a user taps
// in the sheet is what the list ends up holding.
jest.unmock('../../app/contexts/OperationsDataContext');
jest.unmock('../../app/contexts/OperationsActionsContext');
jest.unmock('../../app/contexts/AccountsDataContext');
jest.unmock('../../app/contexts/AccountsActionsContext');

import React from 'react';
import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import FacetSheet from '../../app/components/search/FacetSheet';
import { useOperationsActions } from '../../app/contexts/OperationsActionsContext';
import { useOperationsData } from '../../app/contexts/OperationsDataContext';
import { OperationsProvider } from '../../app/contexts/OperationsContext';
import * as OperationsDB from '../../app/services/OperationsDB';
import { __setReduceMotionForTests } from '../../app/utils/reducedMotion';

jest.mock('../../app/services/OperationsDB');
jest.mock('../../app/services/haptics', () => ({ selection: jest.fn() }));
jest.mock('../../app/components/ModalBlurOverlay', () => () => null);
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

const mockColors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  card: '#ffffff',
  inputBackground: '#fafafa',
  glassBorder: '#eeeeee',
  primary: '#2196f3',
  primaryStrong: '#0d47a1',
  primaryFill: '#1565c0',
  onPrimaryFill: '#ffffff',
  text: '#000000',
  mutedText: '#666666',
  border: '#e0e0e0',
};

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: mockColors }),
}));

jest.mock('../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => ({ hideBalances: false }),
}));

const mockAccounts = [
  { id: 'acc-card', name: 'Card', balance: '100', currency: 'RUB' },
  { id: 'acc-savings', name: 'Savings', balance: '500', currency: 'RUB' },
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
  { id: 'cat-food', name: 'Food', type: 'folder', categoryType: 'expense', parentId: null },
  { id: 'cat-groceries', name: 'Groceries', type: 'folder', categoryType: 'expense', parentId: 'cat-food' },
  { id: 'cat-organic', name: 'Organic', type: 'entry', categoryType: 'expense', parentId: 'cat-groceries' },
  { id: 'cat-cafe', name: 'Cafe', type: 'entry', categoryType: 'expense', parentId: 'cat-food' },
  { id: 'cat-transport', name: 'Transport', type: 'entry', categoryType: 'expense', parentId: null },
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

const op = (id, categoryId, overrides = {}) => ({
  id,
  type: 'expense',
  accountId: 'acc-card',
  categoryId,
  amount: '100',
  description: id,
  date: '2026-11-10',
  ...overrides,
});

const t = (key) => key;

// The open sheet, over the real search state. `latest` is what the screen would
// read: the filtered list and the filters the last tap produced.
let latest = null;
const Harness = ({ facet }) => { // eslint-disable-line react/prop-types
  const actions = useOperationsActions();
  const data = useOperationsData();
  latest = { actions, data };
  return (
    <FacetSheet
      facet={facet}
      onClose={jest.fn()}
      searchState={data.searchState}
      onChange={actions.updateSearchFilters}
      resultCount={data.operations.length}
      hasActiveSearch={data.hasActiveSearch}
      accounts={mockAccounts}
      categories={mockCategories}
      colors={mockColors}
      t={t}
    />
  );
};

const open = async (facet) => {
  const utils = await render(<OperationsProvider><Harness facet={facet} /></OperationsProvider>);
  await waitFor(() => expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalled());
  return utils;
};

const lastAllDatesFilters = () => {
  const calls = OperationsDB.getFilteredOperationsAllDates.mock.calls;
  return calls[calls.length - 1][0];
};

const ids = () => latest.data.operations.map(o => o.id).sort();

describe('Category and Account sheets over the real search state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    latest = null;
    __setReduceMotionForTests(true);
    OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
    // The mock stands in for SQL and returns every row, so what the in-memory
    // pass keeps is what the test observes.
    OperationsDB.getFilteredOperationsAllDates.mockResolvedValue([
      op('in-folder', 'cat-food'),
      op('in-child', 'cat-groceries'),
      op('in-grandchild', 'cat-organic'),
      op('in-sibling', 'cat-cafe'),
      op('elsewhere', 'cat-transport'),
      op('incoming', 'cat-transport', { type: 'transfer', accountId: 'acc-card', toAccountId: 'acc-savings' }),
      op('own', 'cat-transport', { accountId: 'acc-savings' }),
    ]);
  });

  afterEach(() => {
    __setReduceMotionForTests(false);
  });

  it('matches everything under a folder picked as a whole in the Category sheet', async () => {
    const utils = await open('category');

    // Walk into Food, then pick it as a whole.
    await act(async () => { fireEvent.press(utils.getByTestId('facet-category-option-cat-food')); });
    await act(async () => { fireEvent.press(utils.getByTestId('facet-category-option-whole-cat-food')); });

    // The picked folder is what the search keeps; the descendants are added when it
    // is run, so the sheet still shows (and resets) just "Food".
    await waitFor(() => expect(latest.data.searchState.categoryIds).toEqual(['cat-food']));
    await waitFor(() => {
      expect(lastAllDatesFilters().categoryIds).toEqual(
        ['cat-food', 'cat-groceries', 'cat-cafe', 'cat-organic'],
      );
    });
    await waitFor(() => {
      expect(ids()).toEqual(['in-child', 'in-folder', 'in-grandchild', 'in-sibling']);
    });
  });

  it('reloads once for a burst of taps', async () => {
    const utils = await open('category');
    OperationsDB.getFilteredOperationsAllDates.mockClear();

    await act(async () => { fireEvent.press(utils.getByTestId('facet-category-option-cat-transport')); });
    await act(async () => { fireEvent.press(utils.getByTestId('facet-category-option-cat-transport')); });
    await act(async () => { fireEvent.press(utils.getByTestId('facet-category-option-cat-transport')); });

    await waitFor(() => expect(latest.data.searchState.categoryIds).toEqual(['cat-transport']));
    expect(OperationsDB.getFilteredOperationsAllDates).toHaveBeenCalledTimes(1);
  });

  it('keeps a transfer into the account picked in the Account sheet', async () => {
    const utils = await open('account');

    await act(async () => { fireEvent.press(utils.getByTestId('facet-account-option-acc-savings')); });

    await waitFor(() => expect(latest.data.searchState.accountIds).toEqual(['acc-savings']));
    await waitFor(() => {
      // The card-to-savings transfer is an operation of the Card account, and it is
      // in the list because Savings receives it.
      expect(ids()).toEqual(['incoming', 'own']);
    });
  });
});
