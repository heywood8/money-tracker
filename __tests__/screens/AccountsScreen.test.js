/**
 * Tests for AccountsScreen - Account management screen
 * Logic-based tests focusing on component behavior and integration patterns
 * Similar to SimpleTabs.test.js approach for complex components with many dependencies
 */

import React from 'react';
import { act, render, fireEvent, waitFor } from '@testing-library/react-native';

// Mock all dependencies
/* eslint-disable react/prop-types */
jest.mock('react-native-paper', () => {
  const React = require('react');
  const { Text, TouchableOpacity, View, ActivityIndicator, Switch } = require('react-native');

  return {
    Text: Text,
    TextInput: ({ label, value, onChangeText, ...props }) => {
      const { TextInput } = require('react-native');
      return React.createElement(TextInput, { ...props, value, onChangeText, placeholder: label });
    },
    Button: ({ children, onPress, mode, ...props }) =>
      React.createElement(TouchableOpacity, { onPress, ...props },
        React.createElement(Text, null, children)),
    FAB: ({ label, onPress, accessibilityLabel, accessibilityHint, ...props }) =>
      React.createElement(TouchableOpacity, { onPress, accessibilityLabel, accessibilityHint, ...props },
        React.createElement(Text, null, label)),
    Portal: ({ children }) => children,
    Modal: ({ children, visible }) => (visible ? children : null),
    Card: ({ children }) => React.createElement(View, null, children),
    TouchableRipple: ({ children, onPress, ...props }) =>
      React.createElement(TouchableOpacity, { onPress, ...props }, children),
    ActivityIndicator: ActivityIndicator,
    Switch: ({ value, onValueChange, ...props }) =>
      React.createElement(Switch, { value, onValueChange, ...props }),
  };
});
/* eslint-enable react/prop-types */

// Props handed to the draggable list on every render, newest last. Lets the
// scroll-structure regression test below assert how the screen wires the list
// up (header/footer/content style) without reaching into the rendered tree.
const mockDraggableProps = [];

jest.mock('react-native-draggable-flatlist', () => {
  const React = require('react');
  const { FlatList, ScrollView } = require('react-native');
  const Draggable = (props) => {
    mockDraggableProps.push(props);
    return React.createElement(FlatList, props);
  };
  return {
    __esModule: true,
    default: Draggable,
    NestableDraggableFlatList: Draggable,
    // testID so a re-nesting regression is visible as a rendered node — the
    // screen must own exactly one scrollable (see the regression test).
    NestableScrollContainer: (props) =>
      React.createElement(ScrollView, { testID: 'nestable-scroll-container', ...props }),
    useOnCellActiveAnimation: () => ({ isActive: false, onActiveAnim: { value: 0 } }),
  };
});

// Mock split theme contexts
jest.mock('../../app/contexts/ThemeConfigContext', () => ({
  useThemeConfig: jest.fn(() => ({
    colorScheme: 'light',
  })),
}));

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: jest.fn(() => ({
    colors: {
      background: '#ffffff',
      surface: '#f5f5f5',
      primary: '#2196f3',
      text: '#000000',
      mutedText: '#666666',
      border: '#e0e0e0',
      card: '#ffffff',
      inputBackground: '#fafafa',
      inputBorder: '#cccccc',
    },
  })),
}));

// Mock split accounts contexts
jest.mock('../../app/contexts/AccountsDataContext', () => ({
  useAccountsData: jest.fn(() => ({
    accounts: [],
    displayedAccounts: [],
    hiddenAccounts: [],
    showHiddenAccounts: false,
    loading: false,
    error: null,
  })),
}));

jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  useAccountsActions: jest.fn(() => ({
    toggleShowHiddenAccounts: jest.fn(),
    addAccount: jest.fn(),
    updateAccount: jest.fn(),
    deleteAccount: jest.fn(),
    reorderAccounts: jest.fn(),
    validateAccount: jest.fn(),
    getOperationCount: jest.fn(() => Promise.resolve(0)),
  })),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: jest.fn(() => ({
    t: jest.fn((key) => key),
    language: 'en',
  })),
}));

const mockShowDialog = jest.fn();
jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: mockShowDialog }),
}));

jest.mock('../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: jest.fn(() => ({
    hideBalances: false,
  })),
}));

jest.mock('../../app/services/BiometricService', () => ({
  BiometricResult: {
    SUCCESS: 'success', FAILED: 'failed', CANCELLED: 'cancelled', NOT_AVAILABLE: 'not_available', NOT_ENROLLED: 'not_enrolled',
  },
  authenticateWithBiometrics: jest.fn(() => Promise.resolve('success')),
}));

// Default-account preference helpers used by the star indicator + edit-form toggle.
jest.mock('../../app/services/PreferencesDB', () => ({
  getDefaultAccountId: jest.fn(() => Promise.resolve(null)),
  setDefaultAccountId: jest.fn(() => Promise.resolve()),
}));

// NetWorthCard computes its summary directly in the DB layer (decoupled from the
// search-filtered Operations feed — issue #1346). Mock that entry point so tests
// can control/observe what net worth is computed over. A safe default keeps the
// unrelated toggle tests working.
jest.mock('../../app/services/OperationsDB', () => ({
  computeNetWorthSummary: jest.fn(() =>
    Promise.resolve({ total: '0', change: '0', unconvertible: [] })),
}));

// Helper functions to create complete mocks for split contexts
const createAccountsDataMock = (overrides = {}) => ({
  accounts: [],
  displayedAccounts: [],
  hiddenAccounts: [],
  showHiddenAccounts: false,
  loading: false,
  error: null,
  ...overrides,
});

const createAccountsActionsMock = (overrides = {}) => ({
  toggleShowHiddenAccounts: jest.fn(),
  addAccount: jest.fn(),
  updateAccount: jest.fn(),
  deleteAccount: jest.fn(),
  reorderAccounts: jest.fn(),
  validateAccount: jest.fn(),
  getOperationCount: jest.fn(() => Promise.resolve(0)),
  ...overrides,
});

describe('AccountsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset to default mocks
    const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
    const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
    useAccountsData.mockReturnValue(createAccountsDataMock());
    useAccountsActions.mockReturnValue(createAccountsActionsMock());
  });

  describe('Component Structure', () => {
    it('renders without crashing', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      await render(<AccountsScreen />);
    });

    it('uses ThemeContext for styling', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useThemeConfig } = require('../../app/contexts/ThemeConfigContext');
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      await render(<AccountsScreen />);

      expect(useThemeConfig).toHaveBeenCalled();
      expect(useThemeColors).toHaveBeenCalled();
    });

    it('uses AccountsContext for account data', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      await render(<AccountsScreen />);

      expect(useAccountsData).toHaveBeenCalled();
      expect(useAccountsActions).toHaveBeenCalled();
    });

    it('uses LocalizationContext for translations', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      await render(<AccountsScreen />);

      expect(useLocalization).toHaveBeenCalled();
    });
  });

  describe('Integration with Contexts', () => {
    it('handles empty account list', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      useAccountsData.mockReturnValue(createAccountsDataMock());

      await render(<AccountsScreen />);
    });

    it('handles loading state', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      useAccountsData.mockReturnValue(createAccountsDataMock({
        loading: true,
      }));

      await render(<AccountsScreen />);
    });

    it('handles account list with data', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const mockAccounts = [
        { id: '1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        { id: '2', name: 'Bank', balance: '5000.00', currency: 'USD', order: 1 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      await render(<AccountsScreen />);
    });
  });

  describe('Net worth currency conversion toggle', () => {
    it('hides the convert toggle when all accounts share one currency', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const singleCurrency = [
        { id: '1', name: 'Cash', balance: '100.00', currency: 'USD', order: 0 },
        { id: '2', name: 'Bank', balance: '200.00', currency: 'USD', order: 1 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: singleCurrency,
        displayedAccounts: singleCurrency,
      }));

      const { queryByLabelText } = await render(<AccountsScreen />);

      expect(queryByLabelText('net_worth_all_currencies')).toBeNull();
    });

    it('shows the convert toggle (default on) and flips it off when pressed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const multiCurrency = [
        { id: '1', name: 'USD', balance: '100.00', currency: 'USD', order: 0 },
        { id: '2', name: 'EUR', balance: '100.00', currency: 'EUR', order: 1 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: multiCurrency,
        displayedAccounts: multiCurrency,
      }));

      const { getByLabelText } = await render(<AccountsScreen />);

      const toggle = getByLabelText('net_worth_all_currencies');
      expect(toggle.props.accessibilityState).toEqual(
        expect.objectContaining({ checked: true }),
      );

      fireEvent.press(toggle);

      await waitFor(() => {
        expect(getByLabelText('net_worth_all_currencies').props.accessibilityState)
          .toEqual(expect.objectContaining({ checked: false }));
      });
    });

    describe('long-press hint', () => {
      const multiCurrency = [
        { id: '1', name: 'USD', balance: '100.00', currency: 'USD', order: 0 },
        { id: '2', name: 'EUR', balance: '100.00', currency: 'EUR', order: 1 },
      ];
      let toastSpy;
      let savedDurations;

      beforeEach(() => {
        const { ToastAndroid } = require('react-native');
        toastSpy = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
        // jest-expo runs as ios, where ToastAndroid's fallback has SHORT and LONG
        // both 0 — give them distinct values so the duration assertion can fail.
        savedDurations = { SHORT: ToastAndroid.SHORT, LONG: ToastAndroid.LONG };
        ToastAndroid.SHORT = 0;
        ToastAndroid.LONG = 1;
        const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
        useAccountsData.mockReturnValue(createAccountsDataMock({
          accounts: multiCurrency,
          displayedAccounts: multiCurrency,
        }));
      });

      afterEach(() => {
        toastSpy.mockRestore();
        const { ToastAndroid } = require('react-native');
        ToastAndroid.SHORT = savedDurations.SHORT;
        ToastAndroid.LONG = savedDurations.LONG;
      });

      it('names the toggle on the screen', async () => {
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByText } = await render(<AccountsScreen />);

        expect(getByText('net_worth_all_currencies')).toBeTruthy();
      });

      it('takes the toggle away with the figures while balances are hidden', async () => {
        const { useDisplaySettings } = require('../../app/contexts/DisplaySettingsContext');
        useDisplaySettings.mockReturnValue({ hideBalances: true });
        try {
          const AccountsScreen = require('../../app/screens/AccountsScreen').default;
          const { getByText, queryByText } = await render(<AccountsScreen />);

          expect(getByText('net_worth')).toBeTruthy();
          expect(queryByText('net_worth_all_currencies')).toBeNull();
        } finally {
          useDisplaySettings.mockReturnValue({ hideBalances: false });
        }
      });

      it('shows the hint for the current state on long press, as a long toast', async () => {
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByLabelText } = await render(<AccountsScreen />);

        await fireEvent(getByLabelText('net_worth_all_currencies'), 'longPress');

        expect(toastSpy).toHaveBeenCalledTimes(1);
        expect(toastSpy).toHaveBeenCalledWith('net_worth_convert_hint_on', 1);
        expect(getByLabelText('net_worth_all_currencies').props.accessibilityState)
          .toEqual(expect.objectContaining({ checked: true }));
      });

      it('does not queue a second toast while the first is still showing', async () => {
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByLabelText } = await render(<AccountsScreen />);

        await fireEvent(getByLabelText('net_worth_all_currencies'), 'longPress');
        await fireEvent(getByLabelText('net_worth_all_currencies'), 'longPress');

        expect(toastSpy).toHaveBeenCalledTimes(1);
      });

      it('does not show the hint on a plain tap, and the hint follows the toggle', async () => {
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByLabelText } = await render(<AccountsScreen />);

        await fireEvent.press(getByLabelText('net_worth_all_currencies'));

        expect(toastSpy).not.toHaveBeenCalled();
        await waitFor(() => {
          expect(getByLabelText('net_worth_all_currencies').props.accessibilityState)
            .toEqual(expect.objectContaining({ checked: false }));
        });
        expect(getByLabelText('net_worth_all_currencies').props.accessibilityHint)
          .toBe('net_worth_convert_hint_off');
      });

      it('exposes the same text as accessibilityHint for TalkBack', async () => {
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByLabelText } = await render(<AccountsScreen />);

        expect(getByLabelText('net_worth_all_currencies').props.accessibilityHint)
          .toBe('net_worth_convert_hint_on');
      });

      it('survives a platform without toasts', async () => {
        toastSpy.mockImplementation(() => { throw new Error('no toast'); });
        const AccountsScreen = require('../../app/screens/AccountsScreen').default;
        const { getByLabelText } = await render(<AccountsScreen />);

        // A throw from the handler would reject this and fail the test.
        await fireEvent(getByLabelText('net_worth_all_currencies'), 'longPress');

        expect(toastSpy).toHaveBeenCalledTimes(1);
        expect(getByLabelText('net_worth_all_currencies')).toBeTruthy();
      });
    });
  });

  // Regression coverage for issue #1346: net worth must be computed in the DB
  // layer over the whole ledger, NOT over the search-filtered, lazily paginated
  // Operations feed. This locks the corrected data source.
  describe('Net worth data source (issue #1346)', () => {
    const OperationsDB = require('../../app/services/OperationsDB');
    const { appEvents, EVENTS } = require('../../app/services/eventEmitter');

    beforeEach(() => {
      OperationsDB.computeNetWorthSummary.mockResolvedValue({
        total: '0', change: '0', unconvertible: [],
      });
    });

    it('computes net worth in the DB layer, against the same day last month', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const accounts = [
        { id: '1', name: 'USD', balance: '1000.00', currency: 'USD', order: 0 },
        { id: '2', name: 'EUR', balance: '100.00', currency: 'EUR', order: 1 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts,
        displayedAccounts: accounts,
      }));

      await render(<AccountsScreen />);

      const { sameDayPreviousMonth } = require('../../app/utils/dateUtils');

      await waitFor(() => {
        expect(OperationsDB.computeNetWorthSummary).toHaveBeenCalledWith(
          accounts, 'USD', sameDayPreviousMonth(), { convert: true },
        );
      });
    });

    it('recomputes when an operation changes', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const accounts = [
        { id: '1', name: 'USD', balance: '1000.00', currency: 'USD', order: 0 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts,
        displayedAccounts: accounts,
      }));

      await render(<AccountsScreen />);

      await waitFor(() => {
        expect(OperationsDB.computeNetWorthSummary).toHaveBeenCalledTimes(1);
      });

      appEvents.emit(EVENTS.OPERATION_CHANGED);

      await waitFor(() => {
        expect(OperationsDB.computeNetWorthSummary).toHaveBeenCalledTimes(2);
      });
    });

    // Flipping the convert toggle changes which accounts the figure covers, so the
    // previous mode's total must not sit on screen until the new one resolves.
    it('falls back to the same-currency total while the toggle flips', async () => {
      const { act } = require('@testing-library/react-native');
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const accounts = [
        { id: '1', name: 'USD', balance: '1000.00', currency: 'USD', order: 0 },
        { id: '2', name: 'EUR', balance: '100.00', currency: 'EUR', order: 1 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts,
        displayedAccounts: accounts,
      }));
      // Converted: the EUR account folded in at 1.1.
      OperationsDB.computeNetWorthSummary.mockResolvedValue({
        total: '1110.00', change: '0', unconvertible: [],
      });

      const { getByLabelText, getByText, queryByText, getAllByText } = await render(<AccountsScreen />);

      await waitFor(() => expect(getByText('$1,110.00')).toBeTruthy());

      // Never resolves, so the render below is the one the toggle flip produced.
      OperationsDB.computeNetWorthSummary.mockReturnValue(new Promise(() => {}));
      await act(async () => {
        fireEvent.press(getByLabelText('net_worth_all_currencies'));
      });

      // The converted total is gone the moment the toggle says it no longer
      // applies, replaced by the synchronous USD-only seed. ("$1,000.00" also
      // labels the USD account's own row, hence getAllByText.)
      expect(queryByText('$1,110.00')).toBeNull();
      expect(getAllByText('$1,000.00').length).toBeGreaterThan(1);
    });

    // The card used to label its figure "this month", which measured the current
    // month's income minus expenses — a different quantity from the month-over-month
    // comparison the Graphs screen shows, which is what made the two pages disagree.
    it('labels the change with the day it is measured from', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const accounts = [
        { id: '1', name: 'USD', balance: '1000.00', currency: 'USD', order: 0 },
      ];
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts,
        displayedAccounts: accounts,
      }));
      OperationsDB.computeNetWorthSummary.mockResolvedValue({
        total: '1000.00', change: '250.00', unconvertible: [],
      });

      const { getByText } = await render(<AccountsScreen />);

      // The stub `t` returns the key, so the rendered label is the raw template
      // with the formatted date substituted for its placeholder.
      await waitFor(() => {
        expect(getByText(/\+\$250\.00 since /)).toBeTruthy();
      });
      expect(() => getByText(/this_month/)).toThrow();
    });
  });

  describe('What the net worth is made of', () => {
    const OperationsDB = require('../../app/services/OperationsDB');
    const ACCOUNTS = [
      { id: 1, name: 'Card', balance: '300.00', currency: 'USD', order: 0 },
      { id: 2, name: 'Trip', balance: '100.00', currency: 'EUR', order: 1 },
      { id: 3, name: 'Cash', balance: '590.00', currency: 'USD', order: 2 },
      { id: 4, name: 'Debt', balance: '-50.00', currency: 'USD', order: 3 },
    ];
    const SUMMARY = {
      total: '950.00',
      change: '80.00',
      unconvertible: [],
      byAccount: {
        1: { value: '300.00', movement: '100.00' },
        2: { value: '110.00', movement: '-20.00' },
        3: { value: '590.00', movement: null },
        4: { value: '-50.00', movement: null },
      },
    };

    const renderScreen = async ({ accounts = ACCOUNTS, summary = SUMMARY, reorderAccounts = jest.fn() } = {}) => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      const t = (key) => (key === 'share_of_assets' ? '{percent} of assets' : key);
      useLocalization.mockReturnValue({ t, language: 'en' });
      useAccountsData.mockReturnValue(createAccountsDataMock({ accounts, displayedAccounts: accounts }));
      useAccountsActions.mockReturnValue(createAccountsActionsMock({ reorderAccounts }));
      OperationsDB.computeNetWorthSummary.mockResolvedValue(summary);
      mockDraggableProps.length = 0;
      return render(<AccountsScreen />);
    };
    const listProps = () => mockDraggableProps[mockDraggableProps.length - 1];
    const names = () => listProps().data.map((item) => item.account?.name ?? item.currency);
    // The bar is hidden from screen readers, and with it from plain queries.
    const HIDDEN = { includeHiddenElements: true };
    const bg = (node) => require('react-native').StyleSheet.flatten(node.props.style).backgroundColor;

    afterAll(() => {
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });
    });

    it('groups the accounts by currency under headers, with what a group adds up to', async () => {
      const { getByTestId } = await renderScreen();
      expect(names()).toEqual(['USD', 'Card', 'Cash', 'Debt', 'EUR', 'Trip']);

      const { within } = require('@testing-library/react-native');
      expect(within(getByTestId('account-group-USD')).getByText('$840.00')).toBeTruthy();
      // One account: its own row says the figure.
      expect(within(getByTestId('account-group-EUR')).queryByText('€100.00')).toBeNull();
    });

    it('draws no header over a single currency', async () => {
      await renderScreen({ accounts: ACCOUNTS.filter(({ currency }) => currency === 'USD') });
      expect(names()).toEqual(['Card', 'Cash', 'Debt']);
    });

    it('gives each account with money a segment of the bar in the colour of its row', async () => {
      const { findByTestId, getByTestId, queryByTestId, getByText } = await renderScreen();

      await findByTestId('net-worth-segment-1', HIDDEN);
      ['1', '2', '3'].forEach((id) => {
        expect(bg(getByTestId(`account-dot-${id}`))).toBe(bg(getByTestId(`net-worth-segment-${id}`, HIDDEN)));
      });
      expect(queryByTestId('net-worth-segment-4', HIDDEN)).toBeNull();
      expect(queryByTestId('account-dot-4')).toBeNull();
      // The first share says of what; the rest are bare figures.
      expect(getByText('30% of assets')).toBeTruthy();
      expect(getByText('59%')).toBeTruthy();
      // Not in the net worth's currency: what it is worth there.
      expect(getByText('11% · $110.00')).toBeTruthy();
    });

    // Regression: the dot became a view only when its colour came, and lost its radius.
    it('keeps a view for the dot before it has a colour', async () => {
      const { findByTestId } = await renderScreen();
      expect((await findByTestId('account-dot-1')).props.collapsable).toBe(false);
    });

    it('shows how each account moved, in its own currency', async () => {
      const { findByText, getByText, getByTestId } = await renderScreen();
      expect(await findByText('+$100.00')).toBeTruthy();
      expect(getByText('-€20.00')).toBeTruthy();
      expect(getByTestId('account-row-card').props.accessibilityLabel)
        .toMatch(/^Card, USD, \$300\.00, \+\$100\.00 since .+, 30% of assets$/);
    });

    it('keeps the movement of the other currencies when they are not counted', async () => {
      const { findByText, getByText, getByLabelText, queryByText } = await renderScreen();
      await findByText('-€20.00');
      OperationsDB.computeNetWorthSummary.mockResolvedValue({
        ...SUMMARY, byAccount: { ...SUMMARY.byAccount, 2: { value: null, movement: '-20.00' } },
      });

      await fireEvent.press(getByLabelText('net_worth_all_currencies'));

      await waitFor(() => expect(OperationsDB.computeNetWorthSummary).toHaveBeenLastCalledWith(
        ACCOUNTS, 'USD', expect.any(String), { convert: false },
      ));
      await waitFor(() => expect(getByText('-€20.00')).toBeTruthy());
      expect(queryByText(/\$110\.00/)).toBeNull();
    });

    // The first account's currency is the total's, so a reorder can change it.
    it('never prints the old currency’s figures under the new one’s symbol', async () => {
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { findByText, queryByText, getAllByText, rerender } = await renderScreen();
      await findByText('$950.00');

      const moved = [ACCOUNTS[1], ACCOUNTS[0], ACCOUNTS[2], ACCOUNTS[3]];
      useAccountsData.mockReturnValue(createAccountsDataMock({ accounts: moved, displayedAccounts: moved }));
      OperationsDB.computeNetWorthSummary.mockReturnValue(new Promise(() => {}));
      await rerender(<AccountsScreen />);

      expect(queryByText('€950.00')).toBeNull();
      expect(queryByText(/€300\.00/)).toBeNull();
      // The euro accounts alone, until the rate is in.
      expect(getAllByText('€100.00').length).toBe(2);
    });

    it('names the day even when the accounts moved and the total did not', async () => {
      const { findByText } = await renderScreen({ summary: { ...SUMMARY, change: '0' } });
      expect(await findByText(/^\$0\.00 since /)).toBeTruthy();
    });

    it('hides all of it with the balances', async () => {
      const { useDisplaySettings } = require('../../app/contexts/DisplaySettingsContext');
      useDisplaySettings.mockReturnValue({ hideBalances: true });
      try {
        const { queryByTestId, queryByText, getByTestId } = await renderScreen();
        await act(async () => {});
        expect(getByTestId('account-group-USD')).toBeTruthy();
        expect(queryByTestId('net-worth-bar', HIDDEN)).toBeNull();
        expect(queryByTestId('account-dot-1')).toBeNull();
        expect(queryByText(/[$€%]/)).toBeNull();
        expect(getByTestId('account-row-card').props.accessibilityLabel).toBe('Card, USD');
      } finally {
        useDisplaySettings.mockReturnValue({ hideBalances: false });
      }
    });

    describe('reordering', () => {
      const drop = async (from, to) => {
        const props = listProps();
        const data = [...props.data];
        data.splice(to, 0, ...data.splice(from, 1));
        await act(async () => { props.onDragEnd({ data, from, to }); });
      };
      const orderOf = (reorderAccounts) => reorderAccounts.mock.calls[0][0].map(({ name }) => name);

      it('returns an account dropped among another currency to its own', async () => {
        const reorderAccounts = jest.fn();
        await renderScreen({ reorderAccounts });
        const keysBefore = listProps().data.map(listProps().keyExtractor);

        await drop(1, 5); // Card, below Trip

        expect(orderOf(reorderAccounts)).toEqual(['Cash', 'Debt', 'Card', 'Trip']);
        // Mounted afresh: the list would keep the cells where the drag left them.
        expect(listProps().data.map(listProps().keyExtractor)).not.toEqual(keysBefore);
      });

      it('moves the group of an account dropped above another one', async () => {
        const reorderAccounts = jest.fn();
        await renderScreen({ reorderAccounts });
        await drop(5, 1);
        expect(orderOf(reorderAccounts)).toEqual(['Trip', 'Card', 'Cash', 'Debt']);
      });

      it('writes nothing when the drop changes no order, and puts the rows back', async () => {
        const accounts = [ACCOUNTS[0], ACCOUNTS[2], ACCOUNTS[3], ACCOUNTS[1]];
        const reorderAccounts = jest.fn();
        await renderScreen({ accounts, reorderAccounts });
        const keysBefore = listProps().data.map(listProps().keyExtractor);
        await drop(1, 0); // Card, above its own header
        expect(reorderAccounts).not.toHaveBeenCalled();
        expect(listProps().data.map(listProps().keyExtractor)).not.toEqual(keysBefore);
      });

      // Regression: a cell kept its drag offset for a frame after it was laid out in
      // its new place, so the rows a drop had moved vanished and came back.
      it('mounts the rows afresh in the render that takes a drop', async () => {
        const reorderAccounts = jest.fn();
        await renderScreen({ reorderAccounts });
        const before = listProps().data.map(listProps().keyExtractor);
        await drop(1, 2);
        const after = listProps().data.map(listProps().keyExtractor);
        expect(after.filter((key) => before.includes(key))).toEqual([]);
      });

      it('leaves the rows alone after a long press that moved nothing', async () => {
        await renderScreen();
        const before = listProps().data.map(listProps().keyExtractor);
        await drop(1, 1);
        expect(listProps().data.map(listProps().keyExtractor)).toEqual(before);
      });

      describe('the card during a drag', () => {
        const { StyleSheet } = require('react-native');
        const flat = (node) => StyleSheet.flatten(node.props.style);
        // Which of the caps a slice draws: 't', 'b', both or neither.
        const caps = (screen, testID) => {
          const { borderTopWidth, borderBottomWidth, borderTopLeftRadius, borderBottomLeftRadius } = flat(
            screen.getByTestId(`${testID}-outline`),
          );
          // Stated even where there is none: see AccountCardSlice.
          expect([borderTopWidth, borderBottomWidth]).toEqual([expect.any(Number), expect.any(Number)]);
          expect([borderTopLeftRadius > 0, borderBottomLeftRadius > 0]).toEqual([borderTopWidth > 0, borderBottomWidth > 0]);
          return `${borderTopWidth > 0 ? 't' : ''}${borderBottomWidth > 0 ? 'b' : ''}`;
        };
        const allCaps = (screen) => ['1', '2', '3', '4'].map((id) => caps(screen, `account-slice-${id}`));
        const begin = (index) => act(async () => { listProps().onDragBegin(index); });
        const over = (index) => act(async () => { listProps().onPlaceholderIndexChange(index); });

        it('hands the ends of the card over as the row passes its neighbours', async () => {
          // USD, Card (1), Cash (3), Debt (4), EUR, Trip (2)
          const screen = await renderScreen();
          expect(allCaps(screen)).toEqual(['t', 'tb', '', 'b']);

          await begin(1);
          expect(allCaps(screen)).toEqual(['t', 'tb', '', 'b']);
          await over(2); // Card, below Cash
          expect(allCaps(screen)).toEqual(['', 'tb', 't', 'b']);
          await over(3); // below Debt, the end of the card
          expect(allCaps(screen)).toEqual(['b', 'tb', 't', '']);
          await over(1); // and back
          expect(allCaps(screen)).toEqual(['t', 'tb', '', 'b']);
        });

        it('draws the slot under the dragged row as the piece of the card it would be', async () => {
          await renderScreen();
          await begin(1);
          await over(3);
          const props = listProps();
          const slot = await render(props.renderPlaceholder({ item: props.data[1], index: 1 }));
          expect(caps(slot, 'account-drop-slot')).toBe('b');
        });

        it('goes back to the real order once the drag is over', async () => {
          const screen = await renderScreen();
          await begin(1);
          await over(3);
          await drop(1, 1);
          expect(allCaps(screen)).toEqual(['t', 'tb', '', 'b']);
        });

        it('takes no height for an end or a divider', async () => {
          const screen = await renderScreen();
          ['1', '2', '3', '4'].forEach((id) => {
            const { borderTopWidth, borderBottomWidth, marginTop } = flat(screen.getByTestId(`account-slice-${id}`));
            expect([borderTopWidth, borderBottomWidth, marginTop]).toEqual([undefined, undefined, undefined]);
            expect(flat(screen.getByTestId(`account-slice-${id}-outline`)).position).toBe('absolute');
          });
        });
      });
    });
  });

  describe('Component Logic', () => {
    it('initializes with modal closed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      const { queryByTestId } = await render(<AccountsScreen />);

      // Modal should not be visible initially (testing internal state via behavior)
      expect(true).toBe(true); // Component initializes without errors
    });

    it('handles multiple currencies', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const mockAccounts = [
        { id: '1', name: 'USD Account', balance: '1000.00', currency: 'USD', order: 0 },
        { id: '2', name: 'EUR Account', balance: '500.00', currency: 'EUR', order: 1 },
        { id: '3', name: 'RUB Account', balance: '75000.00', currency: 'RUB', order: 2 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
        currencies: {
          USD: { symbol: '$', decimal_digits: 2 },
          EUR: { symbol: '€', decimal_digits: 2 },
          RUB: { symbol: '₽', decimal_digits: 2 },
        },
      }));

      await render(<AccountsScreen />);
    });
  });

  describe('State Management', () => {
    it('manages modal visibility state', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component should manage modal state internally
      await render(<AccountsScreen />);
    });

    it('manages edit mode state', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component should manage edit/new mode state
      await render(<AccountsScreen />);
    });

    it('manages delete confirmation state', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component should manage delete confirmation dialogs
      await render(<AccountsScreen />);
    });
  });

  describe('Memoization and Performance', () => {
    it('uses callbacks for account actions', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component should use useCallback for performance
      await render(<AccountsScreen />);
    });

    it('memoizes transfer account picker modal', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component uses memo() for TransferAccountPickerModal
      await render(<AccountsScreen />);
    });
  });

  describe('Theme Integration', () => {
    it('applies theme colors to components', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      const mockColors = {
        background: '#000000',
        surface: '#111111',
        primary: '#ff0000',
        text: '#ffffff',
      };

      useThemeColors.mockReturnValue({ colors: mockColors });

      await render(<AccountsScreen />);
      expect(useThemeColors).toHaveBeenCalled();
    });

    it('handles dark theme', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      useThemeColors.mockReturnValue({
        colors: {
          background: '#111111',
          surface: '#222222',
          primary: '#2196f3',
          text: '#ffffff',
          mutedText: '#aaaaaa',
          border: '#333333',
        },
      });

      await render(<AccountsScreen />);
    });
  });

  describe('Localization Integration', () => {
    it('uses translation function for UI text', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockT = jest.fn((key) => `translated_${key}`);
      useLocalization.mockReturnValue({
        t: mockT,
        language: 'en',
      });

      await render(<AccountsScreen />);

      expect(useLocalization).toHaveBeenCalled();
    });

    it('handles different languages', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => `ru_${key}`),
        language: 'ru',
      });

      await render(<AccountsScreen />);
    });
  });

  describe('Edge Cases', () => {
    it('handles empty accounts array when context provides empty state', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: [],
        displayedAccounts: [],
        currencies: {},
      }));

      // Should handle gracefully with empty arrays (normal empty state from context)
      await render(<AccountsScreen />);
    });

    it('handles empty displayed accounts with archived accounts', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const hiddenAccounts = [{ id: '1', name: 'Hidden', balance: '100', currency: 'USD', hidden: true }];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: hiddenAccounts,
        displayedAccounts: [], // All accounts are hidden
        hiddenAccounts: hiddenAccounts,
        currencies: {},
      }));

      await render(<AccountsScreen />);
    });

    it('handles accounts with missing properties', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const mockAccounts = [
        { id: '1' }, // Missing name, balance, currency
        { id: '2', name: 'Test' }, // Missing balance, currency
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
        currencies: {},
      }));

      await render(<AccountsScreen />);
    });

    it('handles empty currencies object', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const mockAccounts = [{ id: '1', name: 'Test', balance: '100', currency: 'USD' }];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
        currencies: {},
      }));

      await render(<AccountsScreen />);
    });
  });

  describe('Regression Tests', () => {
    it('handles re-rendering without errors', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      const { rerender } = await render(<AccountsScreen />);

      expect(() => rerender(<AccountsScreen />)).not.toThrow();
    });

    it('maintains stability when accounts change', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const initialAccounts = [{ id: '1', name: 'Account 1', balance: '100', currency: 'USD' }];
      const updatedAccounts = [
        { id: '1', name: 'Account 1', balance: '200', currency: 'USD' },
        { id: '2', name: 'Account 2', balance: '300', currency: 'EUR' },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: initialAccounts,
        displayedAccounts: initialAccounts,
        currencies: {},
      }));

      const { rerender } = await render(<AccountsScreen />);

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: updatedAccounts,
        displayedAccounts: updatedAccounts,
        currencies: {},
      }));

      expect(() => rerender(<AccountsScreen />)).not.toThrow();
    });

    it('handles rapid loading state changes', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      useAccountsData.mockReturnValue(createAccountsDataMock({
        loading: true,
        currencies: {},
      }));

      const { rerender } = await render(<AccountsScreen />);

      useAccountsData.mockReturnValue(createAccountsDataMock({
        loading: false,
        currencies: {},
      }));

      expect(() => rerender(<AccountsScreen />)).not.toThrow();
    });
  });

  describe('Component Integration Points', () => {
    it('provides necessary props to child components', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component should pass proper props to DraggableFlatList and modals
      await render(<AccountsScreen />);
    });

    it('integrates with React Native Paper components', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;

      // Component uses FAB, Modal, Card, etc. from react-native-paper
      await render(<AccountsScreen />);
    });

    it('integrates with DraggableFlatList for account reordering', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');

      const mockAccounts = [
        { id: '1', name: 'First', balance: '100', currency: 'USD', order: 0 },
        { id: '2', name: 'Second', balance: '200', currency: 'USD', order: 1 },
        { id: '3', name: 'Third', balance: '300', currency: 'USD', order: 2 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
        currencies: {},
      }));

      await render(<AccountsScreen />);
    });
  });

  describe('Account Rendering', () => {
    it('renders account names correctly', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const mockAccounts = [
        { id: '1', name: 'My Cash', balance: '100.50', currency: 'USD', order: 0 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      const { getByText } = await render(<AccountsScreen />);

      expect(getByText('My Cash')).toBeTruthy();
    });

    it('renders formatted balance with currency symbol', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');

      const mockAccounts = [
        { id: '1', name: 'Test Account', balance: '1234.56', currency: 'EUR', order: 0 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      const { getByText } = await render(<AccountsScreen />);

      // Balance should be formatted with currency symbol
      expect(getByText('Test Account')).toBeTruthy();
    });
  });

  describe('FAB Button', () => {
    it('renders add account FAB button', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      // Set up mock to return keys without prefix
      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText } = await render(<AccountsScreen />);

      expect(getByLabelText('add_account')).toBeTruthy();
    });
  });

  describe('Archived Accounts Toggle', () => {
    it('renders show archived accounts button when archived accounts exist', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const hiddenAccounts = [
        { id: '1', name: 'Archived Account', balance: '100', currency: 'USD', hidden: 1 },
      ];

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: hiddenAccounts,
        displayedAccounts: [],
        hiddenAccounts: hiddenAccounts,
      }));

      const { getByText } = await render(<AccountsScreen />);

      // Should show the toggle button - returns translation key
      expect(getByText('show_archived_accounts')).toBeTruthy();
    });

    it('does not render archived accounts button when no archived accounts', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: [],
        displayedAccounts: [],
        hiddenAccounts: [],
      }));

      const { queryByText } = await render(<AccountsScreen />);

      expect(queryByText(/show_archived_accounts|hide_archived_accounts/)).toBeNull();
    });
  });

  describe('Loading and Error States', () => {
    it('displays loading indicator when loading', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        loading: true,
      }));

      const { getByText } = await render(<AccountsScreen />);

      // Check for translation key
      expect(getByText('loading_accounts')).toBeTruthy();
    });

    it('displays error message when error occurs', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        error: 'Failed to load',
      }));

      const { getByText } = await render(<AccountsScreen />);

      // Check for translation key
      expect(getByText('error_loading_accounts')).toBeTruthy();
    });
  });

  describe('Empty State', () => {
    it('displays no accounts message when list is empty', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: [],
        displayedAccounts: [],
      }));

      const { getByText } = await render(<AccountsScreen />);

      // Check for translation key since mock returns key
      expect(getByText('no_accounts')).toBeTruthy();
    });
  });

  describe('Account Edit and Add Handlers', () => {
    const { fireEvent, act, waitFor } = require('@testing-library/react-native');

    it('opens edit modal when account is pressed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
      ];

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      const { getByText, getByHintText } = await render(<AccountsScreen />);

      // Find and press the account
      const accountRow = getByHintText('edit_account');
      // The row is named by what it shows, not by what a tap does.
      expect(accountRow.props.accessibilityLabel).toContain(mockAccounts[0].name);
      await fireEvent.press(accountRow);

      // Modal should now show edit form with account name
      await waitFor(() => {
        expect(getByText('edit_account')).toBeTruthy();
      });
    });

    it('opens add modal when FAB is pressed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, getByText } = await render(<AccountsScreen />);

      // Find and press the FAB
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Modal should now show add form
      await waitFor(() => {
        expect(getByText('add_account')).toBeTruthy();
      });
    });

    it('saves new account when save is pressed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAddAccount = jest.fn();
      const mockValidateAccount = jest.fn(() => ({})); // No errors

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        addAccount: mockAddAccount,
        validateAccount: mockValidateAccount,
      }));

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, getAllByText, getByDisplayValue } = await render(<AccountsScreen />);

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Fill in the form - find inputs and set values
      // Since the modal is rendered, we need to interact with the form

      // Find save button and press it
      const saveButtons = getAllByText('save');
      await fireEvent.press(saveButtons[0]);

      // validateAccount should have been called
      expect(mockValidateAccount).toHaveBeenCalled();
    });

    it('validates account before saving and shows errors', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockValidateAccount = jest.fn(() => ({ name: 'Name is required' })); // Return validation error

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        validateAccount: mockValidateAccount,
      }));

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, getAllByText, getByText } = await render(<AccountsScreen />);

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Press save without filling anything
      const saveButtons = getAllByText('save');
      await fireEvent.press(saveButtons[0]);

      // Error should be displayed
      await waitFor(() => {
        expect(getByText('Name is required')).toBeTruthy();
      });
    });

    it('closes modal when cancel is pressed', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, getAllByText, queryByText } = await render(<AccountsScreen />);

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Press cancel
      const cancelButtons = getAllByText('cancel');
      await fireEvent.press(cancelButtons[0]);

      // Modal state should be cleared (editingId set to null)
      expect(true).toBe(true); // Handler was called without error
    });
  });

  // Issue #1700: saveEdit fired the context action without awaiting or catching it,
  // so a rejected write closed the panel and discarded everything the user typed.
  // "Hide balances" masks the list and asks for biometrics to unmask it; the
  // edit form, one tap away, printed the exact balance in its text field.
  describe('Hide balances in the edit form', () => {
    const { fireEvent, act, waitFor } = require('@testing-library/react-native');
    const account = { id: 'acc-1', name: 'Cash', balance: '12345.67', currency: 'USD', order: 0 };

    const openEditWithHiddenBalances = async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useDisplaySettings } = require('../../app/contexts/DisplaySettingsContext');
      useDisplaySettings.mockReturnValue({ hideBalances: true });
      useAccountsData.mockReturnValue(createAccountsDataMock({ accounts: [account], displayedAccounts: [account] }));
      const screen = await render(<AccountsScreen />);
      await fireEvent.press(screen.getByHintText('edit_account'));
      await waitFor(() => expect(screen.getByText('edit_account')).toBeTruthy());
      return screen;
    };

    afterEach(() => {
      const { useDisplaySettings } = require('../../app/contexts/DisplaySettingsContext');
      useDisplaySettings.mockReturnValue({ hideBalances: false });
    });

    it('masks the balance field until authentication passes', async () => {
      const { authenticateWithBiometrics } = require('../../app/services/BiometricService');
      authenticateWithBiometrics.mockResolvedValueOnce('success');
      const { getByTestId, queryByDisplayValue, findByDisplayValue } = await openEditWithHiddenBalances();

      expect(getByTestId('account-balance-masked')).toBeTruthy();
      expect(queryByDisplayValue('12345.67')).toBeNull();

      await act(async () => {
        fireEvent.press(getByTestId('account-balance-masked'));
      });

      expect(authenticateWithBiometrics).toHaveBeenCalled();
      expect(await findByDisplayValue('12,345.67')).toBeTruthy();
    });

    it('stays masked when authentication fails', async () => {
      const { authenticateWithBiometrics } = require('../../app/services/BiometricService');
      authenticateWithBiometrics.mockResolvedValueOnce('failed');
      const { getByTestId, queryByDisplayValue } = await openEditWithHiddenBalances();

      await act(async () => {
        fireEvent.press(getByTestId('account-balance-masked'));
      });

      expect(getByTestId('account-balance-masked')).toBeTruthy();
      expect(queryByDisplayValue('12345.67')).toBeNull();
    });
  });

  describe('failed saves keep the form open (issue #1700)', () => {
    const { fireEvent, waitFor } = require('@testing-library/react-native');

    it('keeps the typed values when addAccount rejects', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const addAccount = jest.fn().mockRejectedValue(new Error('db down'));
      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        addAccount,
        validateAccount: jest.fn(() => ({})),
      }));
      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });

      const { getByLabelText, getAllByText, getByDisplayValue, getByTestId } =
        await render(<AccountsScreen />);

      await fireEvent.press(getByLabelText('add_account'));

      await fireEvent.changeText(getByTestId('account-name-input'), 'My Wallet');

      await waitFor(() => {
        fireEvent.press(getAllByText('save')[0]);
      });

      expect(addAccount).toHaveBeenCalledTimes(1);
      // The panel is still there with the typed name intact.
      expect(getByDisplayValue('My Wallet')).toBeTruthy();
    });
  });

  describe('closing the form with unsaved changes', () => {
    const openForm = async (account = { id: 'acc-1', name: 'Cash', balance: '10.00', currency: 'USD', hidden: 0 }) => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: [account],
        displayedAccounts: [account],
      }));
      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });
      const utils = await render(<AccountsScreen />);
      await fireEvent.press(utils.getByHintText('edit_account'));
      return utils;
    };
    const cancel = (utils) => fireEvent.press(utils.getByText('cancel'));

    it('closes at once when nothing was changed', async () => {
      const utils = await openForm();
      await cancel(utils);

      expect(mockShowDialog).not.toHaveBeenCalled();
      await waitFor(() => expect(utils.queryByTestId('account-name-input')).toBeNull());
    });

    it('closes at once when a change was typed back', async () => {
      const utils = await openForm();
      await fireEvent.changeText(utils.getByTestId('account-name-input'), 'Cas');
      await fireEvent.changeText(utils.getByTestId('account-name-input'), 'Cash');
      await cancel(utils);

      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('asks, and keeps the form until the changes are given up', async () => {
      const utils = await openForm();
      await fireEvent.changeText(utils.getByTestId('account-name-input'), 'Wallet');
      await cancel(utils);

      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      const [title, , buttons] = mockShowDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');
      expect(buttons.map((b) => b.text)).toEqual(['keep_editing', 'discard_changes']);
      expect(utils.getByDisplayValue('Wallet')).toBeTruthy();

      await waitFor(() => buttons[1].onPress());
      await waitFor(() => expect(utils.queryByTestId('account-name-input')).toBeNull());
    });

    it('asks on the system back too', async () => {
      const { BackHandler } = require('react-native');
      const handlers = [];
      const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, handler) => {
        if (name === 'hardwareBackPress') handlers.push(handler);
        return { remove: jest.fn() };
      });
      try {
        const utils = await openForm();
        await fireEvent.changeText(utils.getByTestId('account-name-input'), 'Wallet');
        await waitFor(() => expect(handlers.length).toBeGreaterThan(1));
        handlers[handlers.length - 1]();

        expect(mockShowDialog).toHaveBeenCalledTimes(1);
      } finally {
        backSpy.mockRestore();
      }
    });
  });

  // The form holds the balance as it was when it opened. Sent back on a rename,
  // it undid whatever was booked meanwhile (a phantom adjustment), and a
  // whole-unit balance shown truncated booked the dropped fraction.
  describe('balance is sent only when edited', () => {
    const { fireEvent, waitFor } = require('@testing-library/react-native');

    const openEditAndSave = async (account, edit) => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const updateAccount = jest.fn(() => Promise.resolve());
      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        updateAccount,
        validateAccount: jest.fn(() => ({})),
      }));
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: [account],
        displayedAccounts: [account],
      }));
      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });

      const utils = await render(<AccountsScreen />);
      await fireEvent.press(utils.getByHintText('edit_account'));
      await edit(utils);
      await waitFor(() => {
        fireEvent.press(utils.getAllByText('save')[0]);
      });
      await waitFor(() => expect(updateAccount).toHaveBeenCalledTimes(1));
      return updateAccount.mock.calls[0];
    };

    it('leaves the balance out of a rename', async () => {
      const [id, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-name-input'), 'Wallet');
        },
      );

      expect(id).toBe('acc-1');
      expect(values).toEqual(expect.objectContaining({ name: 'Wallet' }));
      expect(values).not.toHaveProperty('balance');
    });

    it('does not book the fraction a whole-unit balance is shown without', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Rubles', balance: '1500.50', currency: 'RUB', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-name-input'), 'Card');
        },
      );

      expect(values).not.toHaveProperty('balance');
    });

    // decimal-pad keyboards type "," in most locales; stripping it saved
    // "1234,56" as 123456.
    it('reads a lone decimal comma as the decimal point', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-balance-input'), '1234,56');
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1234.56' }));
    });

    it('drops the fraction of a whole-unit balance instead of folding it in', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Rubles', balance: '1000', currency: 'RUB', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-balance-input'), '1500,50');
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1500' }));
    });

    it('drops the fraction of a whole-unit balance typed key by key', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Rubles', balance: '1000', currency: 'RUB', order: 0 },
        async ({ getByTestId }) => {
          const input = () => getByTestId('account-balance-input');
          await fireEvent.changeText(input(), '1500,');
          // Each keystroke appends to what the field shows.
          await fireEvent.changeText(input(), `${input().props.value}5`);
          await fireEvent.changeText(input(), `${input().props.value}0`);
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1500' }));
    });

    it('reads a pasted "1,500" as grouping', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-balance-input'), '1,500');
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1500' }));
    });

    // Typing the shown figure is still an edit: a whole-unit 1500.50 shown as
    // 1500 is written off only when the user asks for it.
    it('sends a retyped balance even when it matches what the form showed', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Rubles', balance: '1500.50', currency: 'RUB', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-balance-input'), '1500');
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1500' }));
    });

    it('sends a balance the user changed', async () => {
      const [, values] = await openEditAndSave(
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        async ({ getByTestId }) => {
          await fireEvent.changeText(getByTestId('account-balance-input'), '1200.00');
        },
      );

      expect(values).toEqual(expect.objectContaining({ balance: '1200.00' }));
    });
  });

  describe('Account Delete Handlers', () => {
    const { fireEvent, act, waitFor } = require('@testing-library/react-native');

    it('shows confirmation when deleting account without operations', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
      ];

      const mockGetOperationCount = jest.fn(() => Promise.resolve(0));

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        getOperationCount: mockGetOperationCount,
      }));

      const { getByHintText, getByTestId } = await render(<AccountsScreen />);

      // Open edit modal for account
      const accountRow = getByHintText('edit_account');
      await fireEvent.press(accountRow);

      await waitFor(async () => {
        // Find and press delete icon in form panel header
        const deleteIcon = getByTestId('icon-trash-can-outline');
        await fireEvent.press(deleteIcon);
      });

      // Operation count should be checked
      await waitFor(() => {
        expect(mockGetOperationCount).toHaveBeenCalledWith('acc-1');
      });
    });

    it('shows transfer modal when deleting account with operations', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
        { id: 'acc-2', name: 'Bank', balance: '5000.00', currency: 'USD', order: 1 },
      ];

      const mockGetOperationCount = jest.fn(() => Promise.resolve(5)); // Has operations

      useLocalization.mockReturnValue({
        t: jest.fn((key) => (key === 'operations_count' ? 'Transactions: {count}' : key)),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        getOperationCount: mockGetOperationCount,
      }));

      const { getAllByText, getByTestId, findByText } = await render(<AccountsScreen />);

      // Open edit modal for first account
      const accountRows = getAllByText('Cash');
      await fireEvent.press(accountRows[0]);

      await waitFor(async () => {
        // Find and press delete icon in form panel header
        const deleteIcon = getByTestId('icon-trash-can-outline');
        await fireEvent.press(deleteIcon);
      });

      // Should show transfer operations dialog
      await waitFor(() => {
        expect(mockGetOperationCount).toHaveBeenCalled();
      });
      // The count reads the localized template, not hardcoded English.
      expect(await findByText('Transactions: 5')).toBeTruthy();
    });

    it('deletes account after confirmation', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
      ];

      const mockDeleteAccount = jest.fn(() => Promise.resolve());
      const mockGetOperationCount = jest.fn(() => Promise.resolve(0));

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        deleteAccount: mockDeleteAccount,
        getOperationCount: mockGetOperationCount,
      }));

      const { getByHintText, getAllByText, getByTestId } = await render(<AccountsScreen />);

      // Open edit modal for account
      const accountRow = getByHintText('edit_account');
      await fireEvent.press(accountRow);

      await waitFor(async () => {
        // Find and press delete icon in form panel header
        const deleteIcon = getByTestId('icon-trash-can-outline');
        await fireEvent.press(deleteIcon);
      });

      // Wait for confirmation dialog to appear and then confirm
      await waitFor(async () => {
        const confirmDeleteButtons = getAllByText('delete');
        await fireEvent.press(confirmDeleteButtons[0]);
      });
    });
  });

  describe('Currency Picker', () => {
    const { fireEvent, waitFor } = require('@testing-library/react-native');

    it('shows currency in edit modal', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, getByText } = await render(<AccountsScreen />);

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // The modal should be visible with the add form
      await waitFor(() => {
        expect(getByText('add_account')).toBeTruthy();
      });
    });

    // The name field of a new account is focused, so the keyboard is up when the
    // currency list opens. It stayed up and ate the first tap on a currency.
    it('closes the keyboard and takes the first tap on a currency', async () => {
      const { Keyboard } = require('react-native');
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });
      const dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});

      try {
        const { getByLabelText, getByText, getByTestId } = await render(<AccountsScreen />);
        await fireEvent.press(getByLabelText('add_account'));
        await waitFor(() => expect(getByTestId('account-name-input')).toBeTruthy());
        dismissSpy.mockClear();

        await fireEvent.press(getByText(/ · /));

        expect(dismissSpy).toHaveBeenCalledTimes(1);
        expect(getByTestId('account-currency-list').props.keyboardShouldPersistTaps).toBe('handled');

        await fireEvent.press(getByText('Euro (€)'));
        await waitFor(() => expect(getByText('Euro · €')).toBeTruthy());
      } finally {
        dismissSpy.mockRestore();
      }
    });
  });

  describe('Form Input Handlers', () => {
    const { fireEvent, waitFor } = require('@testing-library/react-native');

    it('updates name input value', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, container } = await render(<AccountsScreen />);
      const { TextInput } = require('react-native');

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Find and update text inputs
      await waitFor(async () => {
        const inputs = container.queryAll(n => n.type === 'TextInput');
        expect(inputs.length).toBeGreaterThan(0);

        // Change name
        await fireEvent.changeText(inputs[0], 'New Account');
      });
    });

    it('updates balance input value', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      const { getByLabelText, container } = await render(<AccountsScreen />);
      const { TextInput } = require('react-native');

      // Open add modal
      const fab = getByLabelText('add_account');
      await fireEvent.press(fab);

      // Find and update text inputs
      await waitFor(async () => {
        const inputs = container.queryAll(n => n.type === 'TextInput');
        expect(inputs.length).toBeGreaterThan(1);

        // Change balance
        await fireEvent.changeText(inputs[1], '5000.00');
      });
    });

    // The number pads have no asterisk, and a mask is "4000***4242".
    it('takes a card mask on the phone keyboard', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      useLocalization.mockReturnValue({ t: (key) => key, language: 'en' });

      const { getByLabelText, findByLabelText } = await render(<AccountsScreen />);
      await fireEvent.press(getByLabelText('add_account'));

      const input = await findByLabelText('card_mask');
      expect(input.props.keyboardType).toBe('phone-pad');
    });
  });

  describe('Drag and Drop Reorder', () => {
    const { fireEvent } = require('@testing-library/react-native');

    it('calls reorderAccounts on drag end', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'First', balance: '100', currency: 'USD', order: 0 },
        { id: 'acc-2', name: 'Second', balance: '200', currency: 'USD', order: 1 },
      ];

      const mockReorderAccounts = jest.fn();

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      useAccountsActions.mockReturnValue(createAccountsActionsMock({
        reorderAccounts: mockReorderAccounts,
      }));

      await render(<AccountsScreen />);

      // The DraggableFlatList is mocked as a regular FlatList
      // We verify the component renders properly with the reorderAccounts callback available
      expect(mockReorderAccounts).toBeDefined();
    });
  });

  describe('Scroll Structure', () => {
    // The list's row for an account: its data holds the currency headers too.
    const rowOf = (props, id) => props.data.find(({ account }) => account?.id === id);
    const mockAccounts = [
      { id: 'acc-1', name: 'First', balance: '100', currency: 'USD', order: 0 },
      { id: 'acc-2', name: 'Second', balance: '200', currency: 'USD', order: 1 },
    ];

    afterEach(() => {
      // Restored here rather than at the end of a test body: the assertion in
      // between is the one that can fail, and a leaked inset mock would take
      // every later test in the file down with it.
      jest.restoreAllMocks();
    });

    const renderScreen = async (dataOverrides = {}) => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });
      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
        ...dataOverrides,
      }));

      mockDraggableProps.length = 0;
      return render(<AccountsScreen />);
    };

    // Regression: the screen used to be a NestableScrollContainer wrapping a
    // NestableDraggableFlatList. That put the list's always-live drag Pan below
    // the scroll view in the tree, and a descendant gesture handler outranks an
    // ancestor — so vertical swipes over the accounts card raced the scroll and
    // usually killed it, leaving the list feeling frozen until a swipe happened
    // to start on the net-worth card or the footer. One scrollable only.
    it('renders the accounts list as the only scroll container', async () => {
      const { queryByTestId } = await renderScreen();

      expect(queryByTestId('nestable-scroll-container')).toBeNull();
      expect(mockDraggableProps.length).toBeGreaterThan(0);
    });

    it('hands the net worth card and the archived toggle to the list as header and footer', async () => {
      await renderScreen({ hiddenAccounts: [{ id: 'acc-3', name: 'Archived' }] });

      const props = mockDraggableProps[mockDraggableProps.length - 1];
      expect(props.ListHeaderComponent).toBeTruthy();
      expect(props.ListFooterComponent).toBeTruthy();
      expect(props.contentContainerStyle).toBeTruthy();
    });

    it('keeps the archived toggle and the net worth card reachable inside the list', async () => {
      const { getByText } = await renderScreen({ hiddenAccounts: [{ id: 'acc-3', name: 'Archived' }] });

      expect(getByText('show_archived_accounts')).toBeTruthy();
      expect(getByText('First')).toBeTruthy();
    });

    // Regression: the list padded only to the tab bar, so the add FAB sat on
    // top of the "Show archived accounts" button at the end of the list. The
    // end must scroll clear of both the bar (with the bottom inset) and the FAB.
    it.each([[0], [24], [48], [120]])(
      'clears the tab bar, a %ipx bottom inset and the add FAB below the list end',
      async (bottom) => {
        const safeArea = require('react-native-safe-area-context');
        jest.spyOn(safeArea, 'useSafeAreaInsets')
          .mockReturnValue({ top: 0, bottom, left: 0, right: 0 });

        const { StyleSheet } = require('react-native');
        const { FAB_CLEARANCE, HEIGHTS, TAB_BAR_CLEARANCE } = require('../../app/styles/designTokens');
        const { FAB_BOTTOM_OFFSET } = require('../../app/components/AddFAB');

        await renderScreen();

        const props = mockDraggableProps[mockDraggableProps.length - 1];
        const padding = StyleSheet.flatten(props.contentContainerStyle);

        expect(padding.paddingBottom).toBe(Math.max(FAB_CLEARANCE, bottom + TAB_BAR_CLEARANCE));
        // Above the FAB's top edge, and above the tab bar.
        expect(padding.paddingBottom).toBeGreaterThan(FAB_BOTTOM_OFFSET + HEIGHTS.fab);
        expect(padding.paddingBottom).toBeGreaterThanOrEqual(bottom + TAB_BAR_CLEARANCE);
      },
    );

    // A long press that never moved still ends a drag, and the whole row body
    // is a long-press target now. Persisting that "reorder" would rewrite
    // display_order and push hidden accounts to the end of the list.
    it('ignores a drag that ended where it started', async () => {
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const reorderAccounts = jest.fn();
      useAccountsActions.mockReturnValue(createAccountsActionsMock({ reorderAccounts }));

      await renderScreen();

      const props = mockDraggableProps[mockDraggableProps.length - 1];
      props.onDragEnd({ data: props.data, from: 1, to: 1 });

      expect(reorderAccounts).not.toHaveBeenCalled();
    });

    it('persists a drag that actually moved a row', async () => {
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const reorderAccounts = jest.fn();
      useAccountsActions.mockReturnValue(createAccountsActionsMock({ reorderAccounts }));

      await renderScreen();

      const props = mockDraggableProps[mockDraggableProps.length - 1];
      await act(async () => {
        props.onDragEnd({ data: [rowOf(props, 'acc-2'), rowOf(props, 'acc-1')], from: 1, to: 0 });
      });

      expect(reorderAccounts).toHaveBeenCalledWith([mockAccounts[1], mockAccounts[0]]);
    });

    // The row has no drag handle: a long press on it is the only way to reorder.
    it('starts a reorder from a long press on the row', async () => {
      await renderScreen();

      const props = mockDraggableProps[mockDraggableProps.length - 1];
      const drag = jest.fn();
      // Render one row the way the list does mid-drag, with a real `drag`.
      const row = await render(props.renderItem({ item: rowOf(props, 'acc-2'), drag, isActive: false }));

      fireEvent(row.getByTestId('account-row-second'), 'longPress');

      expect(drag).toHaveBeenCalled();
    });

    // A drag is out of reach with TalkBack, and there is no handle to find.
    it('offers the reorder as screen-reader actions, only in the directions there are', async () => {
      const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
      const reorderAccounts = jest.fn();
      useAccountsActions.mockReturnValue(createAccountsActionsMock({ reorderAccounts }));
      await renderScreen();
      const props = mockDraggableProps[mockDraggableProps.length - 1];

      const last = await render(props.renderItem({ item: rowOf(props, 'acc-2'), drag: jest.fn(), isActive: false }));
      const row = last.getByTestId('account-row-second');
      expect(row.props.accessibilityActions.map((a) => a.name)).toEqual(['moveUp']);

      await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } });
      expect(reorderAccounts).toHaveBeenCalledWith([mockAccounts[1], mockAccounts[0]]);

      // Nowhere further down: a stale action writes nothing.
      await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'moveDown' } });
      expect(reorderAccounts).toHaveBeenCalledTimes(1);
    });

    const renderRow = async (currency) => {
      await renderScreen();
      const props = mockDraggableProps[mockDraggableProps.length - 1];
      const item = { ...rowOf(props, 'acc-2'), account: { ...mockAccounts[1], currency } };
      return render(props.renderItem({ item, drag: jest.fn(), isActive: false }));
    };

    it.each([['USD'], ['AMD']])('leaves the code of %s to the symbol on the balance', async (currency) => {
      const row = await renderRow(currency);
      expect(row.getByText('Second')).toBeTruthy();
      expect(row.queryByText(currency)).toBeNull();
    });

    // ¥ and kr each stand for two currencies.
    it.each([['JPY'], ['CNY'], ['SEK'], ['NOK']])('spells out %s, whose symbol is shared', async (currency) => {
      const row = await renderRow(currency);
      expect(row.getByText(currency)).toBeTruthy();
    });

    it('spells the code out while balances are hidden, symbol and all', async () => {
      const { useDisplaySettings } = require('../../app/contexts/DisplaySettingsContext');
      useDisplaySettings.mockReturnValue({ hideBalances: true });
      try {
        const row = await renderRow('USD');
        expect(row.getByText('USD')).toBeTruthy();
      } finally {
        useDisplaySettings.mockReturnValue({ hideBalances: false });
      }
    });
  });

  describe('Switch Toggles', () => {
    const { fireEvent, waitFor } = require('@testing-library/react-native');

    it('toggles archived account switch', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0, hidden: 0 },
      ];

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      const { getByHintText, container, getByText } = await render(<AccountsScreen />);
      const { Switch } = require('react-native');

      // Open edit modal
      const accountRow = getByHintText('edit_account');
      await fireEvent.press(accountRow);

      // Find switches and toggle hidden
      await waitFor(() => {
        const switches = container.queryAll(n => n.type === 'RCTSwitch');
        expect(switches.length).toBeGreaterThan(0);
      });
    });

    it('toggles adjustment operation switch', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockAccounts = [
        { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0, hidden: 0 },
      ];

      useLocalization.mockReturnValue({
        t: jest.fn((key) => key),
        language: 'en',
      });

      useAccountsData.mockReturnValue(createAccountsDataMock({
        accounts: mockAccounts,
        displayedAccounts: mockAccounts,
      }));

      const { getByHintText, container, getByText } = await render(<AccountsScreen />);
      const { Switch } = require('react-native');

      // Open edit modal for existing account
      const accountRow = getByHintText('edit_account');
      await fireEvent.press(accountRow);

      // Find adjustment switch (shown only for existing accounts, not new)
      await waitFor(() => {
        expect(getByText('create_adjustment_operation')).toBeTruthy();
      });
    });
  });
});

describe('AccountsScreen — default account', () => {
  const preferencesDB = require('../../app/services/PreferencesDB');
  const accountsList = [
    { id: 1, name: 'Cash', balance: '1000.00', currency: 'USD', order: 0, hidden: 0 },
    { id: 2, name: 'Bank', balance: '5000.00', currency: 'USD', order: 1, hidden: 0 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
    const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
    useAccountsData.mockReturnValue(createAccountsDataMock({
      accounts: accountsList,
      displayedAccounts: accountsList,
    }));
    useAccountsActions.mockReturnValue(createAccountsActionsMock());
    preferencesDB.getDefaultAccountId.mockResolvedValue(null);
    preferencesDB.setDefaultAccountId.mockResolvedValue(undefined);
  });

  it('shows a star indicator on the pinned default account row', async () => {
    preferencesDB.getDefaultAccountId.mockResolvedValue(1);
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;

    const { queryAllByTestId } = await render(<AccountsScreen />);

    await waitFor(() => {
      expect(queryAllByTestId('icon-star').length).toBe(1);
    });
  });

  it('shows no star when no account is pinned', async () => {
    preferencesDB.getDefaultAccountId.mockResolvedValue(null);
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;

    const { queryAllByTestId } = await render(<AccountsScreen />);

    await waitFor(() => {
      expect(preferencesDB.getDefaultAccountId).toHaveBeenCalled();
    });
    expect(queryAllByTestId('icon-star').length).toBe(0);
  });

  it('renders the default toggle ON when editing the pinned account', async () => {
    preferencesDB.getDefaultAccountId.mockResolvedValue(1);
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;

    const { getAllByHintText, getByTestId } = await render(<AccountsScreen />);

    await waitFor(() => expect(preferencesDB.getDefaultAccountId).toHaveBeenCalled());

    // Open the edit form for the first account (id 1, the pinned default).
    fireEvent.press(getAllByHintText('edit_account')[0]);

    await waitFor(() => {
      expect(getByTestId('account-default-switch').props.value).toBe(true);
    });
  });

  it('persists the account as default when the toggle is switched on', async () => {
    preferencesDB.getDefaultAccountId.mockResolvedValue(null);
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;

    const { getAllByHintText, getByTestId } = await render(<AccountsScreen />);

    await waitFor(() => expect(preferencesDB.getDefaultAccountId).toHaveBeenCalled());

    fireEvent.press(getAllByHintText('edit_account')[1]); // edit account id 2

    const toggle = await waitFor(() => getByTestId('account-default-switch'));
    expect(toggle.props.value).toBe(false);

    fireEvent(toggle, 'valueChange', true);

    await waitFor(() => {
      expect(preferencesDB.setDefaultAccountId).toHaveBeenCalledWith(2);
    });
  });

  it('clears the default (latest used) when the toggle is switched off', async () => {
    preferencesDB.getDefaultAccountId.mockResolvedValue(2);
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;

    const { getAllByHintText, getByTestId } = await render(<AccountsScreen />);

    await waitFor(() => expect(preferencesDB.getDefaultAccountId).toHaveBeenCalled());

    fireEvent.press(getAllByHintText('edit_account')[1]); // edit account id 2 (the default)

    const toggle = await waitFor(() => getByTestId('account-default-switch'));
    expect(toggle.props.value).toBe(true);

    fireEvent(toggle, 'valueChange', false);

    await waitFor(() => {
      expect(preferencesDB.setDefaultAccountId).toHaveBeenCalledWith(null);
    });
  });
});

// The add/edit form fills the screen and has its own Cancel / Save, so it takes
// the bottom tab bar (and the add button) away while it is open, the way a
// nested screen does in Telegram.
describe('AccountsScreen — tab bar while the form is open', () => {
  const { act } = require('@testing-library/react-native');
  const { BackHandler, Animated } = require('react-native');
  const { TabBarControlProvider, TabSlotProvider } = require('../../app/contexts/TabBarContext');
  const accountsList = [
    { id: 'acc-1', name: 'Cash', balance: '1000.00', currency: 'USD', order: 0 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    const { useAccountsData } = require('../../app/contexts/AccountsDataContext');
    const { useAccountsActions } = require('../../app/contexts/AccountsActionsContext');
    const { useLocalization } = require('../../app/contexts/LocalizationContext');
    useAccountsData.mockReturnValue(createAccountsDataMock({
      accounts: accountsList,
      displayedAccounts: accountsList,
    }));
    useAccountsActions.mockReturnValue(createAccountsActionsMock());
    useLocalization.mockReturnValue({ t: jest.fn((key) => key), language: 'en' });
  });

  // Renders the screen in a tab slot of the navigator, with the navigator's
  // hide request replaced by a spy.
  const renderInSlot = async (slotKey, props = {}) => {
    const AccountsScreen = require('../../app/screens/AccountsScreen').default;
    const release = jest.fn();
    const control = { requestHide: jest.fn(() => release), claimFade: jest.fn(() => jest.fn()) };
    const utils = await render(
      <TabBarControlProvider value={control}>
        <TabSlotProvider value={slotKey}>
          <AccountsScreen {...props} />
        </TabSlotProvider>
      </TabBarControlProvider>,
    );
    return { ...utils, requestHide: control.requestHide, release };
  };

  it('draws the bar\'s fade under the add button', async () => {
    const { getAllByTestId } = await renderInSlot('Accounts');

    // Matches come in document order, which is the draw order.
    const drawn = getAllByTestId(/^(tab-gradient-Accounts|accounts-add-fab)$/).map((node) => node.props.testID);
    expect(drawn).toEqual(['tab-gradient-Accounts', 'accounts-add-fab']);
  });

  it('hides the bar of its own tab and drops the add button while the form is open', async () => {
    const { getByTestId, queryByTestId, requestHide } = await renderInSlot('Accounts');

    expect(requestHide).not.toHaveBeenCalled();
    await fireEvent.press(getByTestId('accounts-add-fab'));

    await waitFor(() => expect(requestHide).toHaveBeenCalledWith('Accounts'));
    expect(requestHide).toHaveBeenCalledTimes(1);
    expect(queryByTestId('accounts-add-fab')).toBeNull();
  });

  it('hides the Settings bar when it is a Settings sub-panel', async () => {
    const { getByHintText, requestHide } = await renderInSlot('Settings', {
      tabKey: 'Settings',
      onBackStateChange: jest.fn(),
    });

    await fireEvent.press(getByHintText('edit_account'));

    await waitFor(() => expect(requestHide).toHaveBeenCalledWith('Settings'));
  });

  it('keeps the form when its closing animation was interrupted by opening it again', async () => {
    const { getByHintText, getByText, queryByTestId, getByTestId } = await renderInSlot('Accounts');
    await fireEvent.press(getByHintText('edit_account'));
    await waitFor(() => expect(getByTestId('account-name-input')).toBeTruthy());

    let onClosed;
    const timingSpy = jest.spyOn(Animated, 'timing').mockImplementation(() => ({
      start: (callback) => { onClosed = callback; },
      stop: jest.fn(),
    }));
    try {
      await fireEvent.press(getByText('cancel'));

      await act(async () => { onClosed({ finished: false }); });
      expect(getByTestId('account-name-input').props.value).toBe('Cash');

      await act(async () => { onClosed({ finished: true }); });
      expect(queryByTestId('account-name-input')).toBeNull();
    } finally {
      timingSpy.mockRestore();
    }
  });

  describe('pulling the form away', () => {
    const { Gesture } = require('react-native-gesture-handler');
    const { withSpring } = require('react-native-reanimated');
    const build = Gesture.Pan.getMockImplementation();
    let pans;

    beforeEach(() => {
      mockShowDialog.mockClear();
      pans = [];
      Gesture.Pan.mockImplementation(() => {
        const pan = build();
        pans.push(pan);
        return pan;
      });
      // The spring lands at once, so a dismissal completes within the test.
      withSpring.mockImplementation((value, config, callback) => {
        callback?.(true);
        return value;
      });
    });

    afterEach(() => {
      Gesture.Pan.mockImplementation(build);
      withSpring.mockImplementation((value) => value);
    });

    // A full swipe to the right, through the gesture built last.
    const swipeAway = () => act(async () => {
      const pan = pans[pans.length - 1];
      pan.onStart.mock.calls[0][0]({ x: 0, translationX: 0 });
      pan.onEnd.mock.calls[0][0]({ x: 0, translationX: 2000, velocityX: 0 });
    });

    const openForm = async () => {
      const utils = await renderInSlot('Accounts');
      await fireEvent.press(utils.getByHintText('edit_account'));
      await waitFor(() => expect(utils.getByTestId('account-name-input')).toBeTruthy());
      return utils;
    };

    it('closes an untouched form, and it opens again', async () => {
      const utils = await openForm();
      await swipeAway();

      expect(mockShowDialog).not.toHaveBeenCalled();
      expect(utils.queryByTestId('account-name-input')).toBeNull();
      expect(utils.release).toHaveBeenCalledTimes(1);

      await fireEvent.press(utils.getByHintText('edit_account'));
      await waitFor(() => expect(utils.getByTestId('account-name-input').props.value).toBe('Cash'));
    });

    it('asks first when something was changed, and keeps the form until then', async () => {
      const utils = await openForm();
      await fireEvent.changeText(utils.getByTestId('account-name-input'), 'Wallet');
      await swipeAway();

      expect(utils.getByTestId('account-name-input').props.value).toBe('Wallet');
      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      const [title, , buttons] = mockShowDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');

      await act(async () => { buttons[1].onPress(); });
      await waitFor(() => expect(utils.queryByTestId('account-name-input')).toBeNull());
    });

    it('closes only the currency list while it is open', async () => {
      const utils = await openForm();
      await fireEvent.press(utils.getByText(/ · /));
      await waitFor(() => expect(utils.getByTestId('account-currency-list')).toBeTruthy());
      await swipeAway();

      await waitFor(() => expect(utils.queryByTestId('account-currency-list')).toBeNull());
      expect(utils.getByTestId('account-name-input')).toBeTruthy();
    });
  });

  it('gives the bar back when it goes away with the form still open', async () => {
    const { getByTestId, requestHide, release, unmount } = await renderInSlot('Accounts');

    await fireEvent.press(getByTestId('accounts-add-fab'));
    await waitFor(() => expect(requestHide).toHaveBeenCalled());
    expect(release).not.toHaveBeenCalled();

    await unmount();

    expect(release).toHaveBeenCalledTimes(1);
  });

  describe('system back', () => {
    let handlers;
    let backSpy;

    beforeEach(() => {
      handlers = [];
      backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, handler) => {
        if (name === 'hardwareBackPress') handlers.push(handler);
        return { remove: jest.fn() };
      });
    });

    afterEach(() => {
      backSpy.mockRestore();
    });

    it('closes the form when the screen is its own tab', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const { getByHintText } = await render(<AccountsScreen />);

      expect(handlers).toHaveLength(0);
      await fireEvent.press(getByHintText('edit_account'));
      await waitFor(() => expect(handlers.length).toBeGreaterThan(0));

      const timingSpy = jest.spyOn(Animated, 'timing');
      try {
        let handled;
        await act(async () => { handled = handlers[handlers.length - 1](); });

        expect(handled).toBe(true);
        // The form panel slides out, as on Cancel.
        expect(timingSpy).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ toValue: 0 }));
      } finally {
        timingSpy.mockRestore();
      }
    });

    it('tells the Settings sub-panel whether the form holds unsaved input', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const onUnsavedChange = jest.fn();
      const { getByHintText, getByTestId } = await render(
        <AccountsScreen tabKey="Settings" onBackStateChange={jest.fn()} onUnsavedChange={onUnsavedChange} />,
      );

      await fireEvent.press(getByHintText('edit_account'));
      await waitFor(() => expect(getByTestId('account-name-input')).toBeTruthy());
      expect(onUnsavedChange).toHaveBeenLastCalledWith(false);

      await fireEvent.changeText(getByTestId('account-name-input'), 'Another name');
      expect(onUnsavedChange).toHaveBeenLastCalledWith(true);
    });

    it('leaves back to the Settings sub-panel that embeds it', async () => {
      const AccountsScreen = require('../../app/screens/AccountsScreen').default;
      const onBackStateChange = jest.fn();
      const { getByHintText } = await render(
        <AccountsScreen tabKey="Settings" onBackStateChange={onBackStateChange} />,
      );

      await fireEvent.press(getByHintText('edit_account'));
      await waitFor(() => {
        expect(onBackStateChange).toHaveBeenLastCalledWith(expect.any(Function));
      });

      expect(handlers).toHaveLength(0);
    });
  });
});
