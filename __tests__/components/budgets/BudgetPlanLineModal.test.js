// __tests__/components/budgets/BudgetPlanLineModal.test.js
import React from 'react';
import { render, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import BudgetPlanLineModal from '../../../app/components/budgets/BudgetPlanLineModal';

const COLORS = {
  background: '#111318',
  surface: '#1a1d24',
  card: '#1a1d24',
  text: '#e8eaf0',
  mutedText: '#7a7f8e',
  border: '#252830',
  primary: '#4A90D9',
  secondary: '#333333',
  danger: '#ff5555',
  delete: '#ff6b6b',
  selected: '#2a2e38',
  inputBackground: '#333333',
  inputBorder: '#555555',
};

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: COLORS }),
}));
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  // Keys pass through as themselves, except the one whose real translation
  // carries a {month} placeholder — a bare key would hide whether the component
  // fills it in.
  useLocalization: () => ({
    t: (k) => (k === 'recurring_from_month_hint' ? 'Applies from {month} onward.' : k),
    language: 'en',
  }),
}));
const mockShowDialog = jest.fn();
jest.mock('../../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: mockShowDialog }),
}));
jest.mock('../../../app/components/ModalBlurOverlay', () => () => null);
// The income line's label filter offers the labels already in use on real
// operations; the suggestion query itself belongs to OperationsDB's own tests.
const mockGetDistinctLabels = jest.fn(async () => ['Аванс', 'Зарплата']);
jest.mock('../../../app/services/OperationsDB', () => ({
  getDistinctLabels: (...args) => mockGetDistinctLabels(...args),
}));

const mockLoadUsualSpending = jest.fn(async () => null);
jest.mock('../../../app/services/BudgetSuggestions', () => ({
  loadUsualSpending: (...args) => mockLoadUsualSpending(...args),
}));

// The amount is a plain FormInput, so no calculator mock is needed.

const EXPENSE_CATEGORIES = [
  { id: 'cat1', name: 'Food', icon: 'food', categoryType: 'expense' },
];
const INCOME_CATEGORIES = [
  { id: 'inc1', name: 'Salary', icon: 'cash', categoryType: 'income' },
];
const ACCOUNTS = [
  { id: 1, name: 'Savings', currency: 'USD' },
];

const baseProps = () => ({
  visible: true,
  line: null,
  initialKind: 'expense',
  currency: 'USD',
  expenseCategories: EXPENSE_CATEGORIES,
  incomeCategories: INCOME_CATEGORIES,
  accounts: ACCOUNTS,
  onSaveLine: jest.fn(),
  onDeleteLine: jest.fn(),
  onClose: jest.fn(),
});

describe('BudgetPlanLineModal', () => {
  describe('the usual spending under the amount', () => {
    const usual = { usual: 240, low: 210, high: 262, scaleMax: 400, amounts: [210, 238, 245, 229, 262, 242] };
    const line = { id: 'l1', kind: 'expense', amount: '180', categoryIds: ['cat1'], isRecurring: true, currency: 'USD' };

    beforeEach(() => mockLoadUsualSpending.mockReset().mockResolvedValue(usual));
    afterEach(() => mockLoadUsualSpending.mockReset().mockResolvedValue(null));

    it('is loaded for the target of an expense line', async () => {
      const { findByTestId } = await render(
        <BudgetPlanLineModal {...baseProps()} line={line} month="2026-12" convertAll={false} />,
      );

      expect(await findByTestId('usual-spending')).toBeTruthy();
      expect(mockLoadUsualSpending).toHaveBeenCalledWith({
        categoryIds: ['cat1'], sourceAccountIds: [], currency: 'USD', month: '2026-12', convertAll: false,
      });
    });

    it('is not offered for a new line without a target, nor for an income', async () => {
      const fresh = await render(<BudgetPlanLineModal {...baseProps()} month="2026-12" />);
      expect(fresh.queryByTestId('usual-spending')).toBeNull();
      await fresh.unmount();

      const income = await render(
        <BudgetPlanLineModal {...baseProps()} line={{ ...line, kind: 'income', categoryIds: ['inc1'] }} month="2026-12" />,
      );
      expect(income.queryByTestId('usual-spending')).toBeNull();
      expect(mockLoadUsualSpending).not.toHaveBeenCalled();
    });
  });

  describe('closing with unsaved changes', () => {
    const twoCategories = [
      { id: 'cat1', name: 'Food', categoryType: 'expense' },
      { id: 'cat2', name: 'Cafes', categoryType: 'expense' },
    ];
    const line = {
      id: 'l1', kind: 'expense', amount: '100', categoryIds: ['cat1', 'cat2'], isRecurring: 1,
    };

    beforeEach(() => mockShowDialog.mockClear());

    it('closes an untouched line without asking, new or existing', async () => {
      const fresh = baseProps();
      const first = await render(<BudgetPlanLineModal {...fresh} />);
      await fireEvent.press(first.getByText('cancel'));
      await waitFor(() => expect(fresh.onClose).toHaveBeenCalled());
      await first.unmount();

      const existing = { ...baseProps(), expenseCategories: twoCategories, line };
      const second = await render(<BudgetPlanLineModal {...existing} />);
      await fireEvent.press(second.getByText('cancel'));
      await waitFor(() => expect(existing.onClose).toHaveBeenCalled());
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('asks after an edit, and closes only when the changes are discarded', async () => {
      const props = { ...baseProps(), expenseCategories: twoCategories, line };
      const { getByTestId, getByText } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByText('cancel'));

      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      const [title, , buttons] = mockShowDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');
      expect(props.onClose).not.toHaveBeenCalled();

      await act(async () => { buttons.find(b => b.style === 'destructive').onPress(); });
      await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    });

    it('does not count a category taken off and put back', async () => {
      const props = { ...baseProps(), expenseCategories: twoCategories, line };
      const { getByTestId, getByText } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.press(getByText('cancel'));

      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('asks about a label still being typed', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId, getByText } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => getByTestId('label-input-field'));
      await fireEvent.changeText(getByTestId('label-input-field'), 'Аванс');
      await fireEvent.press(getByText('cancel'));

      expect(mockShowDialog).toHaveBeenCalledTimes(1);
    });

    it('does not ask while the save is under way', async () => {
      const props = baseProps();
      const { getByTestId, getByText, rerender } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await rerender(<BudgetPlanLineModal {...props} saving />);
      await fireEvent.press(getByText('cancel'));

      expect(mockShowDialog).not.toHaveBeenCalled();
    });
  });

  describe('Operations behind the line', () => {
    const line = { id: 'l1', kind: 'expense', amount: '100', categoryIds: ['cat1'], isRecurring: 1 };

    beforeEach(() => mockShowDialog.mockClear());

    it('names the month and opens them at a tap', async () => {
      const onShowOperations = jest.fn();
      const props = { ...baseProps(), line, month: '2026-08', onShowOperations };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      const row = getByTestId('plan-line-operations');
      expect(row.props.accessibilityLabel).toBe('operations');
      expect(row.props.accessibilityValue).toEqual({ text: 'August 2026' });

      await fireEvent.press(row);

      expect(onShowOperations).toHaveBeenCalledTimes(1);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('is not offered when the host has nothing to open', async () => {
      const { queryByTestId } = await render(<BudgetPlanLineModal {...baseProps()} line={line} />);
      expect(queryByTestId('plan-line-operations')).toBeNull();
    });

    it('asks about unsaved changes first', async () => {
      const onShowOperations = jest.fn();
      const props = { ...baseProps(), line, onShowOperations };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByTestId('plan-line-operations'));

      expect(onShowOperations).not.toHaveBeenCalled();
      const [title, , buttons] = mockShowDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');

      await act(async () => { buttons.find(b => b.style === 'destructive').onPress(); });
      expect(onShowOperations).toHaveBeenCalledTimes(1);
    });

    it('waits for a save under way', async () => {
      const onShowOperations = jest.fn();
      const props = { ...baseProps(), line, onShowOperations, saving: true };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-line-operations'));
      expect(onShowOperations).not.toHaveBeenCalled();
    });
  });

  // Regression: selectTextOnFocus on Android left the first typed digit
  // selected, so the second digit replaced it ("1000" became "000").
  it('does not select the amount on focus, so typing never overwrites a digit', async () => {
    const { getByTestId } = await render(<BudgetPlanLineModal {...baseProps()} />);
    await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
    expect(getByTestId('plan-line-amount').props.selectTextOnFocus).toBeFalsy();
  });

  it('keeps the optional comment to one line until its text wraps', async () => {
    const { getByTestId } = await render(<BudgetPlanLineModal {...baseProps()} />);
    await waitFor(() => expect(getByTestId('plan-line-comment')).toBeTruthy());
    expect(getByTestId('plan-line-comment').props.numberOfLines).toBe(1);
  });

  it('refuses to save a line with no tracking target', async () => {
    const props = baseProps();
    const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
    await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
    await fireEvent.changeText(getByTestId('plan-line-amount'), '100');
    await fireEvent.press(getByTestId('plan-line-save'));
    expect(props.onSaveLine).not.toHaveBeenCalled();
    await waitFor(() => expect(getByTestId('plan-line-error')).toBeTruthy());
  });

  // Regression: the error used to be the last thing in the scrolling form, below what
  // was on the screen, and Save looked dead.
  it('says why it did not save where the form cannot scroll it away', async () => {
    const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...baseProps()} />);
    await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-line-save'));

    expect(getByTestId('plan-line-error').props.children).toBe('allocation_needs_target');
    expect(within(getByTestId('modal-shell-scroll')).queryByTestId('plan-line-error')).toBeNull();

    await fireEvent.changeText(getByTestId('plan-line-amount'), '100');
    expect(queryByTestId('plan-line-error')).toBeNull();
  });

  it('saves a category-linked line once a target is chosen', async () => {
    const props = baseProps();
    const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
    // Open the target picker and select the expense category.
    await waitFor(() => expect(getByTestId('plan-target-picker')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-picker'));
    await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
    // The picker stays open for further categories now, so close it explicitly.
    await fireEvent.press(getByTestId('plan-target-done'));
    await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
    await fireEvent.press(getByTestId('plan-line-save'));
    expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
      amount: '150',
      categoryIds: ['cat1'],
      toAccountId: null,
    }));
  });

  // Migration 0021: one line, several categories.
  it('saves every category picked, and drops one that is tapped again', async () => {
    const props = {
      ...baseProps(),
      expenseCategories: [
        { id: 'cat1', name: 'Groceries', categoryType: 'expense' },
        { id: 'cat2', name: 'Cafes', categoryType: 'expense' },
        { id: 'cat3', name: 'Taxi', categoryType: 'expense' },
      ],
    };
    const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
    await fireEvent.press(getByTestId('plan-target-picker'));
    await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
    await fireEvent.press(getByTestId('plan-target-option-cat-cat2'));
    await fireEvent.press(getByTestId('plan-target-option-cat-cat3'));
    // Tapping a selected category removes it — the picker toggles, not replaces.
    await fireEvent.press(getByTestId('plan-target-option-cat-cat2'));
    await fireEvent.press(getByTestId('plan-target-done'));
    await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
    await fireEvent.press(getByTestId('plan-line-save'));
    expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
      categoryIds: ['cat1', 'cat3'],
    }));
  });

  it('offers no roll-up toggle — descendants always count', async () => {
    const props = baseProps();
    const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
    expect(queryByTestId('plan-line-include-children-toggle')).toBeNull();
    await fireEvent.press(getByTestId('plan-target-picker'));
    await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
    await fireEvent.press(getByTestId('plan-target-done'));
    await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
    // Still absent with a category picked — the flag is gone from the UI entirely.
    expect(queryByTestId('plan-line-include-children-toggle')).toBeNull();
    await fireEvent.press(getByTestId('plan-line-save'));
    expect(props.onSaveLine).toHaveBeenCalledWith(
      expect.not.objectContaining({ includeChildren: expect.anything() }),
    );
  });

  it('seeds the picker from an edited line\'s stored category set', async () => {
    const props = {
      ...baseProps(),
      expenseCategories: [
        { id: 'cat1', name: 'Groceries', categoryType: 'expense' },
        { id: 'cat2', name: 'Cafes', categoryType: 'expense' },
      ],
      line: {
        id: 'l1', amount: '150', kind: 'expense',
        categoryId: 'cat1', categoryIds: ['cat1', 'cat2'],
      },
    };
    const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
    await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-line-save'));
    expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
      categoryIds: ['cat1', 'cat2'],
    }));
  });

  it('saves an account (transfer) target line', async () => {
    const props = baseProps();
    const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
    await waitFor(() => expect(getByTestId('plan-target-picker')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-picker'));
    await waitFor(() => expect(getByTestId('plan-target-tab-account')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-tab-account'));
    await waitFor(() => expect(getByTestId('plan-target-option-acc-1')).toBeTruthy());
    await fireEvent.press(getByTestId('plan-target-option-acc-1'));
    await fireEvent.changeText(getByTestId('plan-line-amount'), '400');
    await fireEvent.press(getByTestId('plan-line-save'));
    // Choosing a destination account settles the kind as a transfer.
    expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
      amount: '400',
      kind: 'transfer',
      categoryIds: [],
      toAccountId: 1,
    }));
  });

  // Categories nest, and the picker used to lay every level out as one flat list.
  // It now renders the app's shared category grid.
  describe('Target picker hierarchy', () => {
    const nested = [
      { id: 'food', name: 'Food', type: 'folder', categoryType: 'expense' },
      { id: 'groceries', name: 'Groceries', type: 'entry', categoryType: 'expense', parentId: 'food' },
      { id: 'taxi', name: 'Taxi', type: 'entry', categoryType: 'expense' },
    ];

    it('keeps a folder\'s children behind it until it is opened', async () => {
      const props = { ...baseProps(), expenseCategories: nested };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-food')).toBeTruthy());
      expect(queryByTestId('plan-target-option-cat-groceries')).toBeNull();

      await fireEvent.press(getByTestId('plan-target-option-cat-food'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-groceries')).toBeTruthy());
      expect(queryByTestId('plan-target-option-cat-taxi')).toBeNull();
    });

    it('saves a nested category reached through its folder', async () => {
      const props = { ...baseProps(), expenseCategories: nested };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-food')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-food'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-groceries')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-groceries'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        categoryIds: ['groceries'],
      }));
    });

    it('saves the folder itself as a target — its subtree rolls up into it', async () => {
      const props = { ...baseProps(), expenseCategories: nested };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-food')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-food'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-whole-food')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-whole-food'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        categoryIds: ['food'],
      }));
    });
  });

  describe('Account pickers', () => {
    const multiCurrency = [
      { id: 1, name: 'Savings', currency: 'USD', balance: '100' },
      { id: 2, name: 'Cash amd', currency: 'AMD', balance: '5000' },
      { id: 3, name: 'Checking', currency: 'USD', balance: '20' },
    ];

    it('groups transfer targets by currency', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-tab-account')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-tab-account'));
      await waitFor(() => expect(getByTestId('plan-target-option-acc-1')).toBeTruthy());
      expect(getByTestId('plan-target-option-acc-group-USD')).toBeTruthy();
      expect(getByTestId('plan-target-option-acc-group-AMD')).toBeTruthy();
    });

    // The execution-account row is gone with the executable-template feature:
    // operations come from bank notifications now, so a budget line has no
    // account to run itself from. The two account pickers left are the transfer
    // TARGET and the spending-account filter.
    it('offers no execution-account row', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-target-picker')).toBeTruthy());
      expect(queryByTestId('plan-account-picker')).toBeNull();
    });
  });

  // Migration 0024: a second, independent filter — WHERE the money left from.
  describe('Spending-account filter', () => {
    const multiCurrency = [
      { id: 1, name: 'Savings', currency: 'USD', balance: '100' },
      { id: 2, name: 'Cash amd', currency: 'AMD', balance: '5000' },
      { id: 3, name: 'Checking', currency: 'USD', balance: '20' },
    ];

    it('saves an account-only line — no category needed', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-sources-picker'));
      await waitFor(() => expect(getByTestId('plan-sources-option-1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-sources-option-1'));
      await fireEvent.press(getByTestId('plan-sources-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'expense',
        categoryIds: [],
        sourceAccountIds: [1],
      }));
    });

    it('toggles accounts and keeps the panel open', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-sources-picker'));
      await waitFor(() => expect(getByTestId('plan-sources-option-1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-sources-option-1'));
      await fireEvent.press(getByTestId('plan-sources-option-3'));
      // A second tap removes it — the grid toggles, it does not replace.
      await fireEvent.press(getByTestId('plan-sources-option-1'));
      await fireEvent.press(getByTestId('plan-sources-option-2'));
      await fireEvent.press(getByTestId('plan-sources-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        sourceAccountIds: [3, 2],
      }));
    });

    it('sends both filters when a category and an account are picked', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.press(getByTestId('plan-sources-picker'));
      await waitFor(() => expect(getByTestId('plan-sources-option-2')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-sources-option-2'));
      await fireEvent.press(getByTestId('plan-sources-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        categoryIds: ['cat1'],
        sourceAccountIds: [2],
      }));
    });

    it('clears the filter back to "any account"', async () => {
      const props = {
        ...baseProps(),
        accounts: multiCurrency,
        line: {
          id: 'l1', amount: '500', kind: 'expense',
          categoryId: 'cat1', categoryIds: ['cat1'], sourceAccountIds: [1, 3],
        },
      };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-sources-picker'));
      await waitFor(() => expect(getByTestId('plan-sources-option-all')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-sources-option-all'));
      await fireEvent.press(getByTestId('plan-sources-done'));
      await fireEvent.press(getByTestId('plan-line-save'));
      // An empty array, not an omitted field: the DB layer reads "absent" as
      // "leave the filter alone", so clearing has to be said out loud.
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        sourceAccountIds: [],
      }));
    });

    it('seeds the picker from an edited line\'s stored filter', async () => {
      const props = {
        ...baseProps(),
        accounts: multiCurrency,
        line: {
          id: 'l1', amount: '500', kind: 'expense',
          categoryId: null, categoryIds: [], sourceAccountIds: [3],
        },
      };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        sourceAccountIds: [3],
      }));
    });

    it('is not offered for transfer or income lines', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      expect(getByTestId('plan-sources-picker')).toBeTruthy();
      await fireEvent.press(getByTestId('plan-line-kind-transfer'));
      await waitFor(() => expect(queryByTestId('plan-sources-picker')).toBeNull());
      await fireEvent.press(getByTestId('plan-line-kind-income'));
      expect(queryByTestId('plan-sources-picker')).toBeNull();
    });

    it('drops a filter carried over from a line switched to transfer', async () => {
      const props = { ...baseProps(), accounts: multiCurrency };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-sources-picker'));
      await waitFor(() => expect(getByTestId('plan-sources-option-1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-sources-option-1'));
      await fireEvent.press(getByTestId('plan-sources-done'));
      await fireEvent.press(getByTestId('plan-line-kind-transfer'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-tab-account')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-tab-account'));
      await fireEvent.press(getByTestId('plan-target-option-acc-2'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'transfer',
        toAccountId: 2,
        sourceAccountIds: [],
      }));
    });
  });

  describe('Income label filter (migration 0028)', () => {
    it('offers the filter on an income line only', async () => {
      const props = baseProps();
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      // Expense (the default kind) has no same-category sibling to separate.
      expect(queryByTestId('plan-tracked-labels')).toBeNull();
      await fireEvent.press(getByTestId('plan-line-kind-income'));
      await waitFor(() => expect(getByTestId('plan-tracked-labels')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-kind-transfer'));
      await waitFor(() => expect(queryByTestId('plan-tracked-labels')).toBeNull());
    });

    it('saves the labels typed into it', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-input-field')).toBeTruthy());
      await fireEvent.changeText(getByTestId('label-input-field'), 'Аванс');
      await fireEvent(getByTestId('label-input-field'), 'submitEditing');
      await fireEvent.changeText(getByTestId('plan-line-amount'), '220000');
      await fireEvent.press(getByTestId('plan-line-save'));

      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'income',
        trackedLabels: ['Аванс'],
      }));
    });

    it('keeps a label typed but not committed when Save is tapped', async () => {
      // Tapping Save does not reliably blur the field first, so a label left
      // half-typed used to vanish and the line saved tracking nothing.
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-input-field')).toBeTruthy());
      await fireEvent.changeText(getByTestId('label-input-field'), 'Аванс');
      await fireEvent.changeText(getByTestId('plan-line-amount'), '220000');
      await fireEvent.press(getByTestId('plan-line-save'));

      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        trackedLabels: ['Аванс'],
      }));
    });

    it('explains the AND only once labels are actually set', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-input-field')).toBeTruthy());
      // An empty filter has nothing for the hint to describe.
      expect(queryByTestId('plan-tracked-labels-hint')).toBeNull();
      await fireEvent.changeText(getByTestId('label-input-field'), 'Аванс');
      await fireEvent(getByTestId('label-input-field'), 'submitEditing');
      await waitFor(() => expect(getByTestId('plan-tracked-labels-hint')).toBeTruthy());
    });

    it('does not offer a suggestion too long to survive the editor', async () => {
      // A stored label longer than the cap is left full length on the operation,
      // but sanitizeLabel clamps it on the way into a filter — so the clamped
      // copy could never match and the line would sit at 0% with no clue why.
      const tooLong = 'x'.repeat(61);
      mockGetDistinctLabels.mockResolvedValueOnce(['Аванс', tooLong]);
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-input-field')).toBeTruthy());
      await fireEvent(getByTestId('label-input-field'), 'focus');
      await waitFor(() => expect(getByTestId('label-suggestion-Аванс')).toBeTruthy());
      expect(queryByTestId(`label-suggestion-${tooLong}`)).toBeNull();
    });

    it('opens an existing line on the labels it already tracks', async () => {
      const props = {
        ...baseProps(),
        line: {
          id: 'l1', planId: 'p1', amount: '220000', kind: 'income', label: null,
          comment: null, categoryIds: [], sourceAccountIds: [],
          trackedLabels: ['Аванс'], toAccountId: null, isRecurring: false, currency: null,
        },
      };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-chip-Аванс')).toBeTruthy());
    });

    it('sends an empty filter for an allocation, so switching kind clears it', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('label-input-field')).toBeTruthy());
      await fireEvent.changeText(getByTestId('label-input-field'), 'Аванс');
      await fireEvent(getByTestId('label-input-field'), 'submitEditing');
      // Turn it into an expense line and give it a target.
      await fireEvent.press(getByTestId('plan-line-kind-expense'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '100');
      await fireEvent.press(getByTestId('plan-line-save'));

      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'expense',
        trackedLabels: [],
      }));
    });
  });

  describe('Target picker search', () => {
    const manyCategories = Array.from({ length: 10 }, (_, i) => ({
      id: `c${i}`, name: `Category ${i}`, categoryType: 'expense',
    }));

    it('offers no search field for a list that fits on one screen', async () => {
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...baseProps()} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      expect(queryByTestId('plan-target-search')).toBeNull();
    });

    it('filters a long category list down to what was typed', async () => {
      const props = { ...baseProps(), expenseCategories: manyCategories };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-search')).toBeTruthy());
      await fireEvent.changeText(getByTestId('plan-target-search'), 'category 7');
      await waitFor(() => expect(queryByTestId('plan-target-option-cat-c0')).toBeNull());
      expect(getByTestId('plan-target-option-cat-c7')).toBeTruthy();
    });

    it('reopening the picker starts from an unfiltered list', async () => {
      const props = { ...baseProps(), expenseCategories: manyCategories };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-search')).toBeTruthy());
      await fireEvent.changeText(getByTestId('plan-target-search'), 'category 7');
      await waitFor(() => expect(queryByTestId('plan-target-option-cat-c0')).toBeNull());
      await fireEvent.press(getByTestId('plan-target-option-cat-c7'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-c0')).toBeTruthy());
    });
  });

  describe('Line kinds (Budgets v3 phase 3)', () => {
    it('an income line saves without requiring a target', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
      await fireEvent.changeText(getByTestId('plan-line-amount'), '2500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'income', amount: '2500', categoryIds: [], toAccountId: null,
      }));
    });

    it('an income line offers income categories, not expense ones', async () => {
      const props = { ...baseProps(), initialKind: 'income' };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-inc1')).toBeTruthy());
      expect(queryByTestId('plan-target-option-cat-cat1')).toBeNull();
      // ...and no transfer-target tab: income tracks no destination account.
      expect(queryByTestId('plan-target-tab-account')).toBeNull();
    });

    it('switching kind to transfer drops a category picked for an expense line', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-line-kind-transfer'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '100');
      await fireEvent.press(getByTestId('plan-line-save'));
      // No destination account chosen, so the save is refused rather than saved
      // as a transfer that still carries a category.
      expect(props.onSaveLine).not.toHaveBeenCalled();
      await waitFor(() => expect(getByTestId('plan-line-error')).toBeTruthy());
    });
  });

  describe('Retired execution template', () => {
    // A saved line carries no execution account any more, and an existing line
    // that still holds one in the database must not smuggle it back through the
    // editor — that column is legacy data now, not something this form owns.
    it('never sends an execution account back to the host', async () => {
      const props = {
        ...baseProps(),
        line: {
          id: 'l1', amount: '100', label: 'Rent', comment: null, kind: 'expense',
          categoryId: 'cat1', toAccountId: null, accountId: 1, isRecurring: false, currency: 'USD',
        },
      };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(
        expect.not.objectContaining({ accountId: expect.anything() }),
      );
    });
  });

  describe('Recurring toggle (Budgets v3 phase 2)', () => {
    it('defaults a new line to one-off (isRecurring false, currency null)', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-target-picker')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-picker'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ isRecurring: false, currency: null }));
    });

    // Migration 0026: a recurring budget starts at the month it is set in, and
    // the months before it keep what they were. The sheet has to say so — "every
    // month" on its own reads as "including the ones already spent".
    it('says which month a recurring budget starts applying from', async () => {
      const props = { ...baseProps(), month: '2026-08' };
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      // Nothing to say while the line is one-off: it is this month by definition.
      expect(queryByTestId('plan-line-recurring-hint')).toBeNull();

      await fireEvent.press(getByTestId('plan-line-recurring-toggle'));
      await waitFor(() => expect(getByTestId('plan-line-recurring-hint')).toBeTruthy());
      // The month is named in full rather than as a YYYY-MM key.
      expect(getByTestId('plan-line-recurring-hint').props.children).toContain('2026');
      expect(getByTestId('plan-line-recurring-hint').props.children).not.toContain('{month}');
    });

    it('shows no month hint when the sheet was not told a month', async () => {
      const props = baseProps();
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-recurring-toggle'));
      expect(queryByTestId('plan-line-recurring-hint')).toBeNull();
    });

    it('the currency picker is offered on a one-off line too, not only a recurring one', async () => {
      const props = { ...baseProps(), accounts: [...ACCOUNTS, { id: 2, name: 'Foreign', currency: 'EUR' }] };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      expect(getByTestId('plan-line-currency-USD')).toBeTruthy();
      await fireEvent.press(getByTestId('plan-line-recurring-toggle'));
      await waitFor(() => expect(getByTestId('plan-line-currency-USD')).toBeTruthy());
    });

    it('lists the currencies that do not fit on the line behind the more chip', async () => {
      const codes = ['USD', 'AMD', 'RUB', 'EUR'];
      const props = {
        ...baseProps(),
        accounts: codes.map((code, i) => ({ id: i + 1, name: `Account ${code}`, currency: code })),
      };
      const { getByTestId, getByText, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-currency-EUR')).toBeTruthy());
      const layout = (width) => ({ nativeEvent: { layout: { width } } });
      const labels = [...codes, 'more'].map((label) => getByText(label, { includeHiddenElements: true }));
      await fireEvent(getByTestId('plan-line-currency-row'), 'layout', layout(210));
      for (const label of labels) await fireEvent(label, 'layout', layout(30));
      expect(queryByTestId('plan-line-currency-EUR')).toBeNull();

      await fireEvent.press(getByTestId('plan-line-currency-more'));
      expect(getByTestId('plan-currency-subpanel')).toBeTruthy();
      codes.forEach((code) => expect(getByTestId(`plan-currency-option-${code}`)).toBeTruthy());
      await fireEvent.press(getByTestId('plan-currency-option-EUR'));

      await waitFor(() => expect(queryByTestId('plan-currency-subpanel')).toBeNull());
      expect(getByTestId('plan-line-currency-EUR').props.accessibilityState.selected).toBe(true);
    });

    it('offers no currency picker when there is only one currency to pick', async () => {
      // A single chip is the plan's own currency, permanently selected: it is
      // not a choice, and the amount's label already names that currency.
      const props = baseProps();
      const { getByTestId, queryByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      expect(queryByTestId('plan-line-currency-USD')).toBeNull();
      // ...and the line still saves as inheriting the plan's currency.
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.press(getByTestId('plan-target-done'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ currency: null }));
    });

    // The amount field is labelled with the chip being picked. A figure retyped
    // with the chip is already in the new currency and must not be converted
    // again; an untouched one is still the old currency's and is.
    describe('editing an existing line\'s currency', () => {
      const eurLine = {
        id: 'l1', kind: 'expense', amount: '250', label: 'Rent', categoryIds: ['cat1'],
        isRecurring: true, currency: 'EUR',
      };
      const editProps = () => ({
        ...baseProps(),
        line: eurLine,
        accounts: [...ACCOUNTS, { id: 2, name: 'Euro', currency: 'EUR' }],
      });

      it('marks a retyped amount as priced in the new currency', async () => {
        const props = editProps();
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-currency-USD')).toBeTruthy());
        await fireEvent.press(getByTestId('plan-line-currency-USD'));
        await fireEvent.changeText(getByTestId('plan-line-amount'), '275');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
          amount: '275', currency: 'USD', amountInNewCurrency: true,
        }));
      });

      // The same digits retyped under the new chip are meant in that currency:
      // the flag follows typing, not the value.
      it('marks an amount retyped with the same digits as priced in the new currency', async () => {
        const props = editProps();
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-currency-USD')).toBeTruthy());
        await fireEvent.press(getByTestId('plan-line-currency-USD'));
        await fireEvent.changeText(getByTestId('plan-line-amount'), '250');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
          amount: '250', currency: 'USD', amountInNewCurrency: true,
        }));
      });

      it('leaves an untouched amount to be converted', async () => {
        const props = editProps();
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-currency-USD')).toBeTruthy());
        await fireEvent.press(getByTestId('plan-line-currency-USD'));
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
          amount: '250', currency: 'USD', amountInNewCurrency: false,
        }));
      });

      it('sends no pricing flag for a new line', async () => {
        const props = baseProps();
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await fireEvent.press(getByTestId('plan-target-picker'));
        await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
        await fireEvent.press(getByTestId('plan-target-done'));
        await fireEvent.changeText(getByTestId('plan-line-amount'), '150');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine.mock.calls[0][0]).not.toHaveProperty('amountInNewCurrency');
      });
    });

    it('a one-off line on a currency other than the plan\'s saves that currency', async () => {
      const props = { ...baseProps(), accounts: [...ACCOUNTS, { id: 2, name: 'Foreign', currency: 'EUR' }] };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-currency-EUR')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-currency-EUR'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        isRecurring: false, currency: 'EUR',
      }));
    });

    // The screen can read a plan in a currency other than the one it is stored
    // in (a RUB plan shown in USD). null means the STORED currency, so a line
    // entered in the screen's USD must say so, or 100 USD is saved as 100 RUB.
    describe('plan stored in a currency other than the screen\'s', () => {
      const rubPlanProps = () => ({
        ...baseProps(),
        currency: 'USD',
        inheritedCurrency: 'RUB',
        accounts: [...ACCOUNTS, { id: 2, name: 'Card', currency: 'RUB' }],
      });

      it('saves a line entered in the screen currency with that currency, not null', async () => {
        const props = rubPlanProps();
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-currency-USD')).toBeTruthy());
        await fireEvent.press(getByTestId('plan-target-picker'));
        await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
        await fireEvent.changeText(getByTestId('plan-line-amount'), '100');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ isRecurring: false, currency: 'USD' }));
      });

      // "Gift 100 USD" on the RUB plan, edited while the screen shows USD. The
      // chip matched the screen, so it used to be saved as null; the DB then
      // converted 100 USD into ~9000 RUB and the status read that as 9000 USD.
      it('keeps a USD line on a RUB plan in USD when only its label changes', async () => {
        const props = {
          ...rubPlanProps(),
          line: {
            id: 'l1', planId: 'p1', amount: '100', label: 'Gift', comment: null, kind: 'expense',
            categoryId: 'cat1', categoryIds: ['cat1'], toAccountId: null, isRecurring: false, currency: 'USD',
          },
        };
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
        await fireEvent.changeText(getByTestId('plan-line-label'), 'Birthday gift');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ currency: 'USD', label: 'Birthday gift' }));
      });

      it('keeps a currency-less line in the plan currency (null) when only its label changes', async () => {
        const props = {
          ...rubPlanProps(),
          line: {
            id: 'l1', planId: 'p1', amount: '100', label: 'Gift', comment: null, kind: 'expense',
            categoryId: 'cat1', categoryIds: ['cat1'], toAccountId: null, isRecurring: false, currency: null,
          },
        };
        const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
        await waitFor(() => expect(getByTestId('plan-line-amount')).toBeTruthy());
        // The chip shows what the line is in: the plan's RUB, not the screen's USD.
        await fireEvent.changeText(getByTestId('plan-line-label'), 'Birthday gift');
        await fireEvent.press(getByTestId('plan-line-save'));
        expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ currency: null, label: 'Birthday gift' }));
      });
    });

    it('a one-off line left on the plan currency still saves currency: null (inherit)', async () => {
      const props = { ...baseProps(), accounts: [...ACCOUNTS, { id: 2, name: 'Foreign', currency: 'EUR' }] };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-currency-EUR')).toBeTruthy());
      // Away and back: the picker must not pin the plan's own currency onto the row.
      await fireEvent.press(getByTestId('plan-line-currency-EUR'));
      await fireEvent.press(getByTestId('plan-line-currency-USD'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        isRecurring: false, currency: null,
      }));
    });

    it('saves a recurring line with the chosen currency and no plan-specific target requirement change', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-recurring-toggle'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '65000');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({
        amount: '65000', categoryIds: ['cat1'], isRecurring: true, currency: 'USD',
      }));
    });

    it('picking a different currency chip changes the saved currency', async () => {
      const props = { ...baseProps(), accounts: [...ACCOUNTS, { id: 2, name: 'Foreign', currency: 'EUR' }] };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-recurring-toggle')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-recurring-toggle'));
      await waitFor(() => expect(getByTestId('plan-line-currency-EUR')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-currency-EUR'));
      await fireEvent.press(getByTestId('plan-target-picker'));
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
      await fireEvent.changeText(getByTestId('plan-line-amount'), '500');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ currency: 'EUR' }));
    });

    it('initializes the toggle and currency from an existing recurring line when editing', async () => {
      const props = {
        ...baseProps(),
        line: {
          id: 'l1', amount: '65000', label: 'Rent', comment: null,
          categoryId: 'cat1', toAccountId: null, kind: 'expense', isRecurring: true, currency: 'EUR',
        },
      };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-currency-EUR')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ isRecurring: true, currency: 'EUR' }));
    });
  });

  describe('saving prop (Bug 4, adversarial review — double-tap Save guard)', () => {
    it('disables the Save button while a save is in flight', async () => {
      const props = { ...baseProps(), saving: true };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
      expect(getByTestId('plan-line-save').props.accessibilityState.disabled).toBe(true);
    });

    it('ignores a Save tap while saving=true, even if the disabled style has not applied yet', async () => {
      // Belt-and-suspenders: handleSave itself checks `saving` and bails, so a
      // tap that somehow lands on the button before its disabled prop commits
      // still can't fire a second onSaveLine.
      const props = { ...baseProps(), saving: true };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).not.toHaveBeenCalled();
    });

    it('re-enables the Save button once saving becomes false', async () => {
      const props = { ...baseProps(), saving: false };
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await waitFor(() => expect(getByTestId('plan-line-save')).toBeTruthy());
      expect(getByTestId('plan-line-save').props.accessibilityState.disabled).toBe(false);
    });
  });

  // The amount field lost the Calculator that used to police its input, leaving
  // only the comma->dot normalization. `t` is the identity here, so the rendered
  // error text IS the translation key.
  describe('Amount input (regression)', () => {
    const withTarget = async (getByTestId) => {
      await waitFor(() => expect(getByTestId('plan-target-picker')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-picker'));
      await waitFor(() => expect(getByTestId('plan-target-option-cat-cat1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-target-option-cat-cat1'));
    };

    it('normalizes a locale decimal comma to a dot', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await withTarget(getByTestId);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '1,5');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).toHaveBeenCalledWith(expect.objectContaining({ amount: '1.5' }));
    });

    it('normalizes EVERY comma, not just the first', async () => {
      // A single replace() left "1.234,56" — still unparseable, but it also meant
      // the field's own handler could no longer be trusted to produce a dot-only
      // value, so the invalid input reached validation instead of being normalized.
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await withTarget(getByTestId);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '1,234,56');
      expect(getByTestId('plan-line-amount').props.value).toBe('1.234.56');
    });

    it('blames an unparseable amount on parsing, not on being non-positive', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await withTarget(getByTestId);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '1,234,56');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).not.toHaveBeenCalled();
      await waitFor(() => expect(getByTestId('plan-line-error')).toBeTruthy());
      expect(getByTestId('plan-line-error').props.children).toBe('valid_amount_required');
    });

    it('still reports a well-formed zero as non-positive', async () => {
      const props = baseProps();
      const { getByTestId } = await render(<BudgetPlanLineModal {...props} />);
      await withTarget(getByTestId);
      await fireEvent.changeText(getByTestId('plan-line-amount'), '0');
      await fireEvent.press(getByTestId('plan-line-save'));
      expect(props.onSaveLine).not.toHaveBeenCalled();
      await waitFor(() => expect(getByTestId('plan-line-error')).toBeTruthy());
      expect(getByTestId('plan-line-error').props.children).toBe('amount_must_be_greater_than_zero');
    });

    it('labels the field with the plan currency when the line has no currency of its own', async () => {
      // A template-less one-off line stores currency: null and is priced in the
      // plan's currency; the label used to go bare in that case.
      const { getByText } = await render(<BudgetPlanLineModal {...baseProps()} currency="EUR" />);
      await waitFor(() => expect(getByText('amount · EUR')).toBeTruthy());
    });
  });
});
