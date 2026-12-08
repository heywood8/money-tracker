import React from 'react';
import { render, fireEvent, waitFor, within } from '@testing-library/react-native';
import NotificationBindingsContentPanel from '../../app/components/NotificationBindingsContentPanel';
import * as NotificationRulesDB from '../../app/services/NotificationRulesDB';
import * as AccountsDB from '../../app/services/AccountsDB';
import * as pipeline from '../../app/services/notifications/processBankNotifications';

// Mutable so each test can shape the accounts list (jest requires the `mock`
// prefix to reference it from the hoisted factory below).
let mockAccounts;
const mockUpdateAccount = jest.fn();
const mockReloadAccounts = jest.fn();
// Opens a binding's editor (a card chip, the ATM chip or a merchant row) and
// removes it: Remove arms, Delete commits.
const removeVia = async (screen, testID) => {
  await fireEvent.press(await waitFor(() => screen.getByTestId(testID)));
  await fireEvent.press(screen.getByLabelText('notification_bindings_remove'));
  await fireEvent.press(await waitFor(() => screen.getByLabelText('delete')));
};

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      background: '#fff', surface: '#f5f5f5', primary: '#6200ee',
      text: '#000', mutedText: '#888', border: '#ddd', selected: '#eee',
      delete: '#d9534f',
    },
  }),
}));
jest.mock('../../app/contexts/AccountsDataContext', () => ({
  useAccountsData: () => ({ accounts: mockAccounts }),
}));
jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  useAccountsActions: () => ({
    updateAccount: mockUpdateAccount,
    reloadAccounts: mockReloadAccounts,
  }),
}));
jest.mock('../../app/contexts/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      { id: 'c1', name: 'Food', categoryType: 'expense', parentId: null },
      { id: 'c2', name: 'Salary', categoryType: 'income', parentId: null },
      { id: 'f1', name: 'Shopping', type: 'folder', categoryType: 'expense', parentId: null },
      { id: 'c3', name: 'Books', type: 'entry', categoryType: 'expense', parentId: 'f1' },
    ],
  }),
}));

jest.mock('../../app/services/NotificationRulesDB');
jest.mock('../../app/services/AccountsDB');
jest.mock('../../app/services/notifications/processBankNotifications');

const CARD_ACCOUNT = { id: 1, name: 'Checking', currency: 'AMD', cardMask: '4083***7027' };
const CASH_ACCOUNT = { id: 2, name: 'Cash', currency: 'AMD', cardMask: null };
const CATEGORY_RULE = {
  id: 'r1', merchant: 'COFFEE HOUSE', packageName: 'am.bank', categoryId: 'c1', labelOverride: null,
};
const LABEL_RULE = {
  id: 'r2', merchant: 'GROCERY', packageName: null, categoryId: null, labelOverride: 'Grocery Co',
};
const SKIP_RULE = {
  id: 'r3', merchant: 'AMERIABANK API GATE', packageName: 'am.bank', categoryId: null,
  labelOverride: null, skipCategory: true,
};

describe('NotificationBindingsContentPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccounts = [CARD_ACCOUNT, CASH_ACCOUNT];
    mockUpdateAccount.mockResolvedValue();
    mockReloadAccounts.mockResolvedValue();
    NotificationRulesDB.getAllMerchantRules.mockResolvedValue([CATEGORY_RULE, LABEL_RULE]);
    NotificationRulesDB.clearMerchantRuleLabel.mockResolvedValue();
    NotificationRulesDB.clearMerchantRuleCategory.mockResolvedValue();
    NotificationRulesDB.clearMerchantRuleSkipCategory.mockResolvedValue();
    NotificationRulesDB.deleteMerchantRule.mockResolvedValue();
    NotificationRulesDB.upsertMerchantRule.mockResolvedValue();
    NotificationRulesDB.upsertMerchantLabel.mockResolvedValue();
    NotificationRulesDB.upsertMerchantSkipCategory.mockResolvedValue();
    AccountsDB.addAccountCardMask.mockResolvedValue();
    AccountsDB.removeAccountCardMask.mockResolvedValue();
    pipeline.resolveAtmTargetAccount.mockResolvedValue({ id: 2, name: 'Cash', currency: 'AMD' });
    pipeline.setAtmTargetAccount.mockResolvedValue();
    pipeline.clearAtmTargetAccount.mockResolvedValue();
  });

  it('lists cards by account, the ATM account and the merchants', async () => {
    const { getByText, getByTestId } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('•• 7027')).toBeTruthy());
    // The card is a chip on its account's row.
    expect(within(getByTestId('binding-card-1-4083***7027')).getByText('•• 7027')).toBeTruthy();
    expect(getByText('Checking')).toBeTruthy();
    expect(getByText('notification_bindings_atm')).toBeTruthy();
    // The ATM chip names the bound account.
    expect(within(getByTestId('binding-atm')).getByText('Cash')).toBeTruthy();
    expect(getByText('COFFEE HOUSE')).toBeTruthy();
    // A merchant with a custom name shows it over the raw shop name.
    expect(getByText('Grocery Co')).toBeTruthy();
    expect(getByText('GROCERY')).toBeTruthy();
  });

  it('shows a merchant category as a pill on its row', async () => {
    const { getByTestId } = await render(<NotificationBindingsContentPanel />);
    const row = await waitFor(() => getByTestId('binding-merchant-r1'));
    expect(within(row).getByText('Food')).toBeTruthy();
  });

  it('shows an empty state when there are no bindings at all', async () => {
    mockAccounts = [CASH_ACCOUNT];
    NotificationRulesDB.getAllMerchantRules.mockResolvedValue([]);
    pipeline.resolveAtmTargetAccount.mockResolvedValue(null);

    const { getByText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('notification_bindings_empty')).toBeTruthy());
  });

  it('unfolds a card editor naming the whole mask on a chip tap', async () => {
    const { getByTestId, getByText, queryByText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('•• 7027')).toBeTruthy());
    expect(queryByText('4083***7027')).toBeNull();
    await fireEvent.press(getByTestId('binding-card-1-4083***7027'));
    expect(within(getByTestId('binding-card-editor-1')).getByText('4083***7027')).toBeTruthy();
    // A second tap folds it again.
    await fireEvent.press(getByTestId('binding-card-1-4083***7027'));
    expect(queryByText('4083***7027')).toBeNull();
  });

  it('removes a card binding by dropping just that card from the account', async () => {
    const screen = await render(<NotificationBindingsContentPanel />);
    await removeVia(screen, 'binding-card-1-4083***7027');
    await waitFor(() => expect(AccountsDB.removeAccountCardMask).toHaveBeenCalledWith(1, '4083***7027'));
  });

  it('does not remove a binding when the delete confirmation is cancelled', async () => {
    const { getByLabelText, getByTestId } = await render(<NotificationBindingsContentPanel />);
    await fireEvent.press(await waitFor(() => getByTestId('binding-card-1-4083***7027')));
    await fireEvent.press(getByLabelText('notification_bindings_remove')); // arm
    await fireEvent.press(await waitFor(() => getByLabelText('cancel'))); // back out
    expect(AccountsDB.removeAccountCardMask).not.toHaveBeenCalled();
    // Disarmed: the Remove button is back.
    expect(getByLabelText('notification_bindings_remove')).toBeTruthy();
  });

  it('groups every card of a multi-card account on one row', async () => {
    mockAccounts = [{ id: 1, name: 'Checking', currency: 'AMD', cardMask: '4083***7027|*1234' }, CASH_ACCOUNT];
    const { getByText, getAllByText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('•• 7027')).toBeTruthy());
    expect(getByText('•• 1234')).toBeTruthy();
    expect(getAllByText('Checking')).toHaveLength(1);
  });

  it('removes the ATM cash target binding', async () => {
    const screen = await render(<NotificationBindingsContentPanel />);
    await removeVia(screen, 'binding-atm');
    await waitFor(() => expect(pipeline.clearAtmTargetAccount).toHaveBeenCalled());
  });

  it('offers to assign an ATM account when none is bound', async () => {
    pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    const { getByTestId, queryByLabelText } = await render(<NotificationBindingsContentPanel />);
    const chip = await waitFor(() => getByTestId('binding-atm'));
    expect(within(chip).getByText('notification_bindings_atm_assign')).toBeTruthy();
    await fireEvent.press(chip);
    // Nothing to remove yet.
    expect(queryByLabelText('notification_bindings_remove')).toBeNull();
  });

  it('removes a merchant binding as a whole', async () => {
    mockAccounts = [CASH_ACCOUNT];
    NotificationRulesDB.getAllMerchantRules.mockResolvedValue([CATEGORY_RULE]);
    pipeline.resolveAtmTargetAccount.mockResolvedValue(null);

    const screen = await render(<NotificationBindingsContentPanel />);
    await removeVia(screen, 'binding-merchant-r1');
    await waitFor(() => expect(NotificationRulesDB.deleteMerchantRule).toHaveBeenCalledWith('r1'));
  });

  describe('Category picker', () => {
    beforeEach(() => {
      mockAccounts = [CASH_ACCOUNT];
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([CATEGORY_RULE]);
      pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    });

    const openField = async ({ getByTestId }, id) => {
      await fireEvent.press(await waitFor(() => getByTestId(`binding-merchant-${id}`)));
      await fireEvent.press(getByTestId(`binding-category-field-${id}`));
    };

    it('shows the category tile grid only after the row and the field are tapped', async () => {
      const screen = await render(<NotificationBindingsContentPanel />);
      const { getByTestId, queryByTestId } = screen;
      await waitFor(() => getByTestId('binding-merchant-r1'));
      expect(queryByTestId('binding-category-field-r1')).toBeNull();
      await fireEvent.press(getByTestId('binding-merchant-r1'));
      expect(queryByTestId('binding-category-option-r1-c1')).toBeNull();
      await fireEvent.press(getByTestId('binding-category-field-r1'));
      expect(getByTestId('binding-category-option-r1-c1')).toBeTruthy();
      // Root level of the tree: the folder is a tile, its child is not shown yet,
      // and income categories are filtered out.
      expect(getByTestId('binding-category-option-r1-f1')).toBeTruthy();
      expect(queryByTestId('binding-category-option-r1-c3')).toBeNull();
      expect(queryByTestId('binding-category-option-r1-c2')).toBeNull();
    });

    it('drills into a folder and re-points the binding to the nested category', async () => {
      const screen = await render(<NotificationBindingsContentPanel />);
      await openField(screen, 'r1');
      await fireEvent.press(screen.getByTestId('binding-category-option-r1-f1'));
      await fireEvent.press(screen.getByTestId('binding-category-option-r1-c3'));
      await waitFor(() => expect(NotificationRulesDB.upsertMerchantRule)
        .toHaveBeenCalledWith('COFFEE HOUSE', 'c3', 'am.bank', { overrideSkip: true }));
      // Picking collapses the grid.
      expect(screen.queryByTestId('binding-category-option-r1-c1')).toBeNull();
    });

    it('switches a bound merchant to "don’t bind" from the unfolded grid', async () => {
      const screen = await render(<NotificationBindingsContentPanel />);
      await openField(screen, 'r1');
      await fireEvent.press(screen.getByTestId('binding-category-skip-r1'));
      await waitFor(() => expect(NotificationRulesDB.upsertMerchantSkipCategory)
        .toHaveBeenCalledWith('COFFEE HOUSE', 'am.bank'));
      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
      expect(screen.queryByTestId('binding-category-option-r1-c1')).toBeNull();
    });
  });

  describe('"Don’t bind to category" merchants', () => {
    beforeEach(() => {
      mockAccounts = [CASH_ACCOUNT];
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([SKIP_RULE]);
      pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    });

    it('lists the merchant with the option as its category', async () => {
      const { getByText, getByTestId } = await render(<NotificationBindingsContentPanel />);
      await waitFor(() => expect(getByText('AMERIABANK API GATE')).toBeTruthy());
      expect(within(getByTestId('binding-merchant-r3')).getByText('bank_notifications_skip_category_binding'))
        .toBeTruthy();
    });

    it('lifts the mark by removing the binding', async () => {
      const screen = await render(<NotificationBindingsContentPanel />);
      await removeVia(screen, 'binding-merchant-r3');
      await waitFor(() => expect(NotificationRulesDB.deleteMerchantRule).toHaveBeenCalledWith('r3'));
    });

    it('replaces the mark with a category picked from the grid', async () => {
      const { getByTestId } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r3')));
      await fireEvent.press(getByTestId('binding-category-field-r3'));
      await fireEvent.press(getByTestId('binding-category-option-r3-c1'));
      await waitFor(() => expect(NotificationRulesDB.upsertMerchantRule)
        .toHaveBeenCalledWith('AMERIABANK API GATE', 'c1', 'am.bank', { overrideSkip: true }));
    });

    it('offers no "don’t bind" option for a merchant already marked that way', async () => {
      const { getByTestId, queryByTestId } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r3')));
      await fireEvent.press(getByTestId('binding-category-field-r3'));
      expect(getByTestId('binding-category-option-r3-c1')).toBeTruthy();
      expect(queryByTestId('binding-category-skip-r3')).toBeNull();
    });
  });

  describe('Clearing just the category', () => {
    beforeEach(() => {
      mockAccounts = [CASH_ACCOUNT];
      pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    });

    it('keeps the name when the category is cleared', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([{ ...CATEGORY_RULE, labelOverride: 'Coffee' }]);
      const { getByTestId } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r1')));
      await fireEvent.press(getByTestId('binding-category-clear-r1'));
      await waitFor(() => expect(NotificationRulesDB.clearMerchantRuleCategory).toHaveBeenCalledWith('r1'));
      expect(NotificationRulesDB.deleteMerchantRule).not.toHaveBeenCalled();
    });

    it('lifts a "don’t bind" mark through its own call', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([SKIP_RULE]);
      const { getByTestId } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r3')));
      await fireEvent.press(getByTestId('binding-category-clear-r3'));
      await waitFor(() => expect(NotificationRulesDB.clearMerchantRuleSkipCategory).toHaveBeenCalledWith('r3'));
      expect(NotificationRulesDB.clearMerchantRuleCategory).not.toHaveBeenCalled();
    });

    it('offers no clear for a merchant with only a name', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([LABEL_RULE]);
      const { getByTestId, queryByTestId } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r2')));
      expect(queryByTestId('binding-category-clear-r2')).toBeNull();
    });
  });

  describe('Names', () => {
    beforeEach(() => {
      mockAccounts = [CASH_ACCOUNT];
      pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    });

    it('removes a name binding', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([LABEL_RULE]);
      const screen = await render(<NotificationBindingsContentPanel />);
      await removeVia(screen, 'binding-merchant-r2');
      await waitFor(() => expect(NotificationRulesDB.deleteMerchantRule).toHaveBeenCalledWith('r2'));
    });

    it('gives a category-only merchant a name', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([CATEGORY_RULE]);
      const { getByTestId, getByLabelText } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r1')));
      await fireEvent.changeText(getByTestId('binding-label-input-r1'), 'Coffee House');
      await fireEvent.press(getByLabelText('save'));
      await waitFor(() => expect(NotificationRulesDB.upsertMerchantLabel)
        .toHaveBeenCalledWith('COFFEE HOUSE', 'Coffee House', 'am.bank'));
    });

    it('drops just the name when the field is cleared and saved', async () => {
      NotificationRulesDB.getAllMerchantRules.mockResolvedValue([LABEL_RULE]);
      const { getByTestId, getByLabelText } = await render(<NotificationBindingsContentPanel />);
      await fireEvent.press(await waitFor(() => getByTestId('binding-merchant-r2')));
      await fireEvent.changeText(getByTestId('binding-label-input-r2'), '');
      await fireEvent.press(getByLabelText('save'));
      await waitFor(() => expect(NotificationRulesDB.clearMerchantRuleLabel).toHaveBeenCalledWith('r2'));
      expect(NotificationRulesDB.deleteMerchantRule).not.toHaveBeenCalled();
    });
  });

  it('binds a card by hand from the add-card editor', async () => {
    NotificationRulesDB.getAllMerchantRules.mockResolvedValue([]);
    pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    const { getByLabelText, getByPlaceholderText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByLabelText('notification_bindings_add_card')).toBeTruthy());
    fireEvent.press(getByLabelText('notification_bindings_add_card'));
    // Account picker defaults to the first account (id 1); type the last 4 digits.
    const last4 = await waitFor(() => getByPlaceholderText('notification_bindings_card_last4'));
    fireEvent.changeText(last4, '9999');
    fireEvent.press(await waitFor(() => getByLabelText('save')));
    await waitFor(() => expect(AccountsDB.addAccountCardMask).toHaveBeenCalledWith(1, '9999'));
  });

  it('filters every section by the search query', async () => {
    const { getByPlaceholderText, getByText, queryByText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('COFFEE HOUSE')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('search'), 'grocery');
    await waitFor(() => expect(queryByText('COFFEE HOUSE')).toBeNull());
    expect(getByText('GROCERY')).toBeTruthy();
    expect(queryByText('•• 7027')).toBeNull();
  });

  it('finds a merchant by its category', async () => {
    const { getByPlaceholderText, getByText, queryByText } = await render(<NotificationBindingsContentPanel />);
    await waitFor(() => expect(getByText('COFFEE HOUSE')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('search'), 'food');
    await waitFor(() => expect(queryByText('GROCERY')).toBeNull());
    expect(getByText('COFFEE HOUSE')).toBeTruthy();
  });
});
