import React from 'react';
import { render, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import NotificationProcessingContentPanel from '../../app/components/NotificationProcessingContentPanel';
import * as pipeline from '../../app/services/notifications/processBankNotifications';
import * as PendingNotificationsDB from '../../app/services/PendingNotificationsDB';
import * as NotificationAccess from '../../app/services/NotificationAccess';
import * as notificationFilters from '../../app/services/notifications/notificationFilters';
import * as NotificationRulesDB from '../../app/services/NotificationRulesDB';

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      background: '#fff', surface: '#f5f5f5', primary: '#6200ee',
      text: '#000', mutedText: '#888', border: '#ddd', selected: '#eee',
      income: '#4a8a4a', destructive: '#c00',
    },
  }),
}));
jest.mock('../../app/contexts/AccountsDataContext', () => ({
  useAccountsData: () => ({
    accounts: [
      { id: 1, name: 'Checking', currency: 'AMD' },
      { id: 2, name: 'Cash', currency: 'AMD' },
    ],
  }),
}));
jest.mock('../../app/contexts/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      { id: 'c1', name: 'Food', type: 'entry', categoryType: 'expense', parentId: null, isShadow: false },
      { id: 'c2', name: 'Salary', type: 'entry', categoryType: 'income', parentId: null, isShadow: false },
      { id: 'f1', name: 'Bills', type: 'folder', categoryType: 'expense', parentId: null, isShadow: false },
      { id: 'c3', name: 'Rent', type: 'entry', categoryType: 'expense', parentId: 'f1', isShadow: false },
    ],
  }),
}));

jest.mock('../../app/services/notifications/processBankNotifications');
jest.mock('../../app/services/notifications/duplicateOperations', () => ({
  reconcilePendingNotifications: jest.fn(() => Promise.resolve(0)),
}));
jest.mock('../../app/services/PendingNotificationsDB');
jest.mock('../../app/services/NotificationAccess');
// The secondary-label editors' suggestions, kept off the DB.
jest.mock('../../app/hooks/useLabelSuggestions', () => ({
  __esModule: true,
  default: jest.fn(() => []),
}));
jest.mock('../../app/services/notifications/notificationFilters', () => ({
  getHiddenPackages: jest.fn(),
  registerSeenPackages: jest.fn(),
  filterNotificationsByApp: jest.fn(),
  hidePackage: jest.fn(),
}));

const PENDING = {
  id: 'p1', kind: 'PURCHASE', type: 'expense', amount: '3900.00', currency: 'AMD',
  cardMask: '4000***4242', merchant: 'SAMPLE MERCHANT', date: '2026-06-28',
  accountId: null, categoryId: null, packageName: 'am.bank',
};

// A raw notification whose text parses as a bank transaction.
const BANK_RAW = {
  title: 'АРКА транзакции',
  text: 'PURCHASE | 3,900.00 AMD | 4000***4242, | SAMPLE MERCHANT, AM | 28.06.2026 10:15 | BALANCE: 123,456.78 AMD',
  packageName: 'am.bank',
  postTime: 1718000000000,
};
const CHAT_RAW = {
  title: 'Chat', text: 'New message', packageName: 'com.chat', postTime: 1718000100000,
};

const borderOf = (el) => StyleSheet.flatten(el.props.style).borderColor;

describe('NotificationProcessingContentPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    NotificationAccess.getRecentNotifications.mockResolvedValue([BANK_RAW, CHAT_RAW]);
    // Re-establish filter defaults each test (clearAllMocks wipes call data only,
    // but we reset implementations here so per-test overrides can't leak).
    notificationFilters.getHiddenPackages.mockResolvedValue([]);
    notificationFilters.registerSeenPackages.mockResolvedValue([]);
    notificationFilters.filterNotificationsByApp.mockImplementation((items) => items);
    notificationFilters.hidePackage.mockResolvedValue([]);
    pipeline.isBankNotificationsEnabled.mockResolvedValue(true);
    pipeline.processBankNotifications.mockResolvedValue({ created: 0, pending: 1, skipped: 0 });
    pipeline.resolvePendingNotification.mockResolvedValue({ id: 1 });
    pipeline.dismissPendingNotification.mockResolvedValue();
    pipeline.reAddNotification.mockResolvedValue({ created: 1, pending: 0, skipped: 0 });
    pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([PENDING]);
  });

  it('processes on mount and lists the pending notification', async () => {
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
    expect(pipeline.processBankNotifications).toHaveBeenCalled();
    // AMD is whole-unit in Penny: the card shows no fraction.
    expect(within(getByTestId('pending-card-p1')).getByText('−֏3,900')).toBeTruthy();
  });

  it('sums up the day above the queue', async () => {
    const { getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
    // One item waits for review; its tile says so.
    expect(within(getByTestId('notification-summary-review')).getByText('1')).toBeTruthy();
  });

  it('marks a feed row whose notification waits in the review queue', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([
      { ...PENDING, raw: BANK_RAW.text },
    ]);
    const { getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('feed-row-am.bank')).toBeTruthy());
    expect(within(getByTestId('feed-row-am.bank')).getByText('notification_status_review')).toBeTruthy();
  });

  it('groups the feed by day, newest first, whatever order it arrives in', async () => {
    const older = { ...CHAT_RAW, text: 'Older message', postTime: 1718000100000 - 86400000 * 3 };
    const undated = { title: 'System', text: 'Undated', packageName: 'com.sys' };
    NotificationAccess.getRecentNotifications.mockResolvedValue([older, BANK_RAW, undated, CHAT_RAW]);
    const { getByText, getAllByTestId, getAllByText } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('Older message')).toBeTruthy());
    expect(getAllByTestId(/^feed-row-/).map((row) => row.props.testID)).toEqual([
      'feed-row-com.chat', 'feed-row-am.bank', 'feed-row-com.chat', 'feed-row-com.sys',
    ]);
    // The undated one gets a group of its own, under the generic heading, once.
    expect(getAllByText('notifications_recent')).toHaveLength(1);
  });

  it('names the account a card is bound to on its feed row', async () => {
    const { getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('feed-row-am.bank')).toBeTruthy());
    // No account carries this card here: the row falls back to its last four.
    expect(within(getByTestId('feed-row-am.bank')).getByText(/•• 4242/)).toBeTruthy();
  });

  it('shows the review empty state when nothing is pending', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('bank_notifications_empty')).toBeTruthy());
  });

  it('does not process on mount when disabled', async () => {
    pipeline.isBankNotificationsEnabled.mockResolvedValue(false);
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
    render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(PendingNotificationsDB.getPendingNotifications).toHaveBeenCalled());
    expect(pipeline.processBankNotifications).not.toHaveBeenCalled();
  });

  it('keeps Save disabled for a C2C transfer until a category is chosen', async () => {
    // Account pre-filled, but a C2C transfer must also have a category.
    const C2C_PENDING = {
      id: 'p2', kind: 'C2C', type: 'expense', amount: '19200.00', currency: 'AMD',
      cardMask: '4000***4242', merchant: 'J. SAMPLEMAN', date: '2026-06-28',
      accountId: 1, categoryId: null, packageName: 'am.bank',
    };
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([C2C_PENDING]);
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('J. SAMPLEMAN')).toBeTruthy());

    await fireEvent.press(getByText('save'));
    expect(pipeline.resolvePendingNotification).not.toHaveBeenCalled();
    expect(borderOf(getByTestId('category-grid-c1'))).toBe('#c00');
  });

  // Regression: an ordinary purchase could be saved with only an account and was
  // booked as a "?" operation that no chart or budget counted.
  // Save stays tappable, as the quick-add form's add button does: the tap
  // flashes the category chips red instead of booking.
  it('flashes the categories on a Save with none chosen, and saves once one is', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
    expect(borderOf(getByTestId('category-grid-c1'))).toBe('#ddd');

    await fireEvent.press(getByText('save'));
    expect(pipeline.resolvePendingNotification).not.toHaveBeenCalled();
    expect(getByText('category *')).toBeTruthy();
    expect(borderOf(getByTestId('category-grid-c1'))).toBe('#c00');
    expect(borderOf(getByTestId('pending-account-p1'))).toBe('#ddd');

    await fireEvent.press(getByTestId('category-grid-c1'));
    await waitFor(() =>
      expect(getByTestId('category-grid-c1').props.accessibilityState.selected).toBe(true),
    );
    fireEvent.press(getByText('save'));
    await waitFor(() =>
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
        'p1', expect.objectContaining({ accountId: 1, categoryId: 'c1' }),
      ),
    );
  });

  it('flashes the categories inside a folder too, but not the Back chip', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

    await fireEvent.press(getByTestId('category-grid-f1'));
    await waitFor(() => expect(getByTestId('category-grid-c3')).toBeTruthy());
    await fireEvent.press(getByText('save'));
    expect(borderOf(getByTestId('category-grid-c3'))).toBe('#c00');
    expect(borderOf(getByTestId('category-grid-back'))).toBe('#ddd');
  });

  describe('"Don’t bind to category"', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('is off by default, and a ticked box rides along with the save', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1, categoryId: 'c1' }]);
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      const toggle = await waitFor(() => getByTestId('pending-skip-category-p1'));
      expect(toggle.props.accessibilityState.checked).toBe(false);

      await fireEvent.press(toggle);
      await waitFor(() =>
        expect(getByTestId('pending-skip-category-p1').props.accessibilityState.checked).toBe(true),
      );
      fireEvent.press(getByText('save'));
      await waitFor(() =>
        expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
          'p1', expect.objectContaining({ accountId: 1, skipCategoryBinding: true }),
        ),
      );
    });

    it('locks the box for a merchant flagged earlier and explains why on tap', async () => {
      jest.spyOn(NotificationRulesDB, 'getMerchantRule').mockResolvedValue({ skipCategory: true });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() =>
        expect(getByTestId('pending-skip-category-p1').props.accessibilityState).toEqual(
          expect.objectContaining({ checked: true, disabled: true }),
        ),
      );

      await fireEvent.press(getByTestId('pending-skip-category-p1'));
      expect(getByText('bank_notifications_skip_category_locked_hint')).toBeTruthy();
      expect(getByTestId('pending-skip-category-p1').props.accessibilityState.checked).toBe(true);

      // A flagged merchant opens with no category: this operation still needs one.
      await fireEvent.press(getByText('save'));
      expect(pipeline.resolvePendingNotification).not.toHaveBeenCalled();
      await fireEvent.press(getByTestId('category-grid-c1'));
      await waitFor(() =>
        expect(getByTestId('category-grid-c1').props.accessibilityState.selected).toBe(true),
      );
      await fireEvent.press(getByText('save'));
      await waitFor(() =>
        expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
          'p1', expect.objectContaining({ categoryId: 'c1', skipCategoryBinding: true }),
        ),
      );
    });
  });

  describe('secondary labels', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('starts empty, even for a rule 0.312.0 stored labels on, and sends none untouched', async () => {
      jest.spyOn(NotificationRulesDB, 'getMerchantRule').mockResolvedValue({ secondaryLabels: ['Rent', 'Home'] });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1, categoryId: 'c1' }]);
      const { getByText, getByTestId, queryByText } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('pending-details-toggle-p1')).toBeTruthy());
      await fireEvent.press(getByTestId('pending-details-toggle-p1'));
      expect(getByTestId('pending-secondary-labels-p1')).toBeTruthy();
      expect(queryByText('Rent')).toBeNull();

      await fireEvent.press(getByText('save'));
      await waitFor(() => expect(pipeline.resolvePendingNotification).toHaveBeenCalled());
      expect(pipeline.resolvePendingNotification.mock.calls[0][1]).not.toHaveProperty('secondaryLabels');
    });

    it('sends the labels typed for this operation, one still being typed included', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1, categoryId: 'c1' }]);
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('pending-details-toggle-p1')).toBeTruthy());
      await fireEvent.press(getByTestId('pending-details-toggle-p1'));

      const input = within(getByTestId('pending-secondary-labels-p1')).getByTestId('label-input-field');
      await fireEvent.changeText(input, 'Shoes,');
      await fireEvent.changeText(input, 'Gift');
      await fireEvent.press(getByText('save'));
      await waitFor(() =>
        expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
          'p1', expect.objectContaining({ accountId: 1, secondaryLabels: 'Shoes | Gift' }),
        ),
      );
    });

    it('has no secondary-label field on a transfer card', async () => {
      const ATM_PENDING = {
        id: 'p9', kind: 'ATM CASH', type: 'transfer', amount: '50000.00', currency: 'AMD',
        cardMask: '4000***4242', merchant: 'ATM YEREVAN', date: '2026-06-28',
        accountId: 1, categoryId: null, packageName: 'am.bank',
      };
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([ATM_PENDING]);
      const { queryByTestId, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('pending-merchant-p9')).toBeTruthy());
      expect(queryByTestId('pending-secondary-labels-p9')).toBeNull();
    });
  });

  it('saves a category picked from the inline grid', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

    // Expense categories render as grid chips; tap "Food" and wait for it to
    // register as the selection before saving.
    fireEvent.press(getByTestId('category-grid-c1'));
    await waitFor(() =>
      expect(getByTestId('category-grid-c1').props.accessibilityState.selected).toBe(true),
    );

    fireEvent.press(getByText('save'));
    await waitFor(() =>
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
        'p1', expect.objectContaining({ accountId: 1, categoryId: 'c1' }),
      ),
    );
  });

  it('drills into a folder to reach and save a nested category', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
    const { getByText, getByTestId, queryByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

    // The nested "Rent" category is hidden until its "Bills" folder is opened.
    expect(queryByTestId('category-grid-c3')).toBeNull();
    fireEvent.press(getByTestId('category-grid-f1'));
    await waitFor(() => expect(getByTestId('category-grid-c3')).toBeTruthy());

    fireEvent.press(getByTestId('category-grid-c3'));
    await waitFor(() =>
      expect(getByTestId('category-grid-c3').props.accessibilityState.selected).toBe(true),
    );

    fireEvent.press(getByText('save'));
    await waitFor(() =>
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
        'p1', expect.objectContaining({ accountId: 1, categoryId: 'c3' }),
      ),
    );
  });

  it('dismisses a pending item', async () => {
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
    fireEvent.press(getByText('dismiss'));
    await waitFor(() =>
      expect(pipeline.dismissPendingNotification).toHaveBeenCalledWith('p1'),
    );
  });

  it('lists the recent notifications, leading the bank one with what was read', async () => {
    const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('New message')).toBeTruthy());
    // The bank row shows the shop and the amount; the chat row its own text.
    const bankRow = getByTestId('feed-row-am.bank');
    expect(within(bankRow).getByText('Sample Merchant')).toBeTruthy();
    expect(within(bankRow).getByText('−֏3,900')).toBeTruthy();
    expect(within(getByTestId('feed-row-com.chat')).queryByText(/֏/)).toBeNull();
  });

  it('folds the review card name and labels behind one row', async () => {
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1, categoryId: 'c1' }]);
    const { getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-details-toggle-p1')).toBeTruthy());
    const toggle = getByTestId('pending-details-toggle-p1');
    expect(toggle.props.accessibilityState).toEqual(expect.objectContaining({ expanded: false }));
    await fireEvent.press(toggle);
    expect(getByTestId('pending-details-toggle-p1').props.accessibilityState)
      .toEqual(expect.objectContaining({ expanded: true }));
  });

  it('hides notifications from apps the user has filtered out', async () => {
    notificationFilters.getHiddenPackages.mockResolvedValue(['com.chat']);
    // Real filtering for this test so the hidden app is actually dropped.
    notificationFilters.filterNotificationsByApp.mockImplementation((items, hidden) =>
      items.filter((n) => !(hidden || []).includes(n.packageName)),
    );
    const { getByText, queryByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
    // The chat notification's app is hidden, so its text must not appear.
    expect(queryByText('New message')).toBeNull();
  });

  it('deactivates an app from the recent feed via its swipe action and drops its cards', async () => {
    // The Swipeable mock renders the right-actions inline, so the "Hide" button
    // is present without performing an actual gesture.
    notificationFilters.hidePackage.mockResolvedValue(['com.chat']);
    // Filter for real so the optimistic setHidden actually removes the app's cards.
    notificationFilters.filterNotificationsByApp.mockImplementation((items, hidden) =>
      items.filter((n) => !(hidden || []).includes(n.packageName)),
    );
    const { getByTestId, getByText, queryByText } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('New message')).toBeTruthy());

    fireEvent.press(getByTestId('deactivate-app-com.chat'));
    await waitFor(() =>
      expect(notificationFilters.hidePackage).toHaveBeenCalledWith('com.chat'),
    );
    // Core claim of the feature: the hidden app's card leaves the feed at once,
    // driven by the optimistic setHidden(['com.chat']).
    await waitFor(() => expect(queryByText('New message')).toBeNull());
  });

  it('renders a notification with no packageName as a plain, non-swipeable card', async () => {
    // A packageName-less notification exercises the plain-card branch: it renders
    // but exposes no swipe-to-hide affordance (there is no app to filter by).
    const NO_PKG_RAW = { title: 'System', text: 'No package here', postTime: 1718000300000 };
    NotificationAccess.getRecentNotifications.mockResolvedValue([NO_PKG_RAW, CHAT_RAW]);
    const { getByText, queryByTestId, getByTestId } = await render(<NotificationProcessingContentPanel />);
    await waitFor(() => expect(getByText('No package here')).toBeTruthy());

    // The plain card has no deactivate button; the app-backed card still does.
    expect(queryByTestId('deactivate-app-undefined')).toBeNull();
    expect(queryByTestId('deactivate-app-com.chat')).toBeTruthy();
  });

  it('shows a distinct "all filtered" empty state when every recent item is hidden', async () => {
    // Both captured apps are hidden → the feed is empty but notifications exist.
    notificationFilters.getHiddenPackages.mockResolvedValue(['am.bank', 'com.chat']);
    notificationFilters.filterNotificationsByApp.mockImplementation((items, hidden) =>
      items.filter((n) => !(hidden || []).includes(n.packageName)),
    );
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
    const { getByText, queryByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
    // Must use the "hidden by filters" copy, not the "nothing recorded" copy.
    await waitFor(() => expect(getByText('notifications_all_filtered')).toBeTruthy());
    expect(queryByText('notifications_empty')).toBeNull();
  });

  describe('ATM cash transfer review', () => {
    const ATM_PENDING = {
      id: 'pt1', kind: 'ATM CASH', type: 'transfer', amount: '200000.00', currency: 'AMD',
      cardMask: '4000***4242', merchant: 'ATM 100 EXAMPLES 10/1', date: '2026-07-01',
      accountId: 1, categoryId: null, packageName: 'am.bank',
    };

    it('shows a target-account picker instead of a category grid for a transfer', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([ATM_PENDING]);
      const { getByText, queryByTestId, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByText('ATM 100 EXAMPLES 10/1')).toBeTruthy());
      // The "To account" field is present and the category grid is not.
      expect(getByText('bank_notifications_transfer_to *')).toBeTruthy();
      expect(queryByTestId('category-grid-c1')).toBeNull();
    });

    it('keeps Save disabled until a target account is bound/chosen', async () => {
      // No cash account bound yet → target is unset → Save must be a no-op.
      pipeline.resolveAtmTargetAccount.mockResolvedValue(null);
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([ATM_PENDING]);
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByText('ATM 100 EXAMPLES 10/1')).toBeTruthy());

      await fireEvent.press(getByText('save'));
      expect(pipeline.resolvePendingNotification).not.toHaveBeenCalled();
      expect(borderOf(getByTestId('pending-target-account-pt1'))).toBe('#c00');
    });

    it('saves a transfer with the bound cash account pre-filled as the target', async () => {
      // The bound cash account (id 2) pre-fills the target picker.
      pipeline.resolveAtmTargetAccount.mockResolvedValue({ id: 2, currency: 'AMD' });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([ATM_PENDING]);
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByText('ATM 100 EXAMPLES 10/1')).toBeTruthy());

      fireEvent.press(getByText('save'));
      await waitFor(() =>
        expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
          'pt1', expect.objectContaining({ accountId: 1, toAccountId: 2 }),
        ),
      );
    });
  });

  describe('first paint does not wait on ingestion', () => {
    // Regression: the panel used to await processBankNotifications() before its
    // first render, so the spinner covered a GPS fix, live exchange-rate lookups
    // and a per-notification database sweep — none of which is needed to *show*
    // notifications the phone already received. The feed must paint from the
    // local read alone, with the pass running behind it.
    it('shows the feed while the ingestion pass is still in flight', async () => {
      let finishPipeline;
      pipeline.processBankNotifications.mockImplementation(
        () => new Promise((resolve) => {
          finishPipeline = () => resolve({ created: 0, pending: 0, skipped: 0 });
        }),
      );

      const { getByText, queryByText } = await render(<NotificationProcessingContentPanel />);

      // The captured notifications are on screen before the pass resolves.
      await waitFor(() => expect(getByText('New message')).toBeTruthy());
      expect(queryByText('bank_notifications_review')).toBeTruthy();
      expect(pipeline.processBankNotifications).toHaveBeenCalled();

      await act(async () => { finishPipeline(); });
    });

    it('still runs the pass, and its results reach the review queue', async () => {
      // Nothing queued when the panel paints; the pass finds an item.
      PendingNotificationsDB.getPendingNotifications
        .mockResolvedValueOnce([])
        .mockResolvedValue([PENDING]);

      const { getByTestId } = await render(<NotificationProcessingContentPanel />);
      // The item can only have come from the second load — the one the pass
      // triggers after the panel has already painted.
      await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());
      expect(pipeline.processBankNotifications).toHaveBeenCalled();
      expect(PendingNotificationsDB.getPendingNotifications.mock.calls.length)
        .toBeGreaterThanOrEqual(2);
    });

    it('paints even when the ingestion pass rejects', async () => {
      pipeline.processBankNotifications.mockRejectedValue(new Error('offline'));
      const { getByText } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByText('New message')).toBeTruthy());
    });
  });

  describe('auto-refresh', () => {
    // Grab the 3-second tick the panel arms after its initial load. Spying on
    // setInterval and invoking the callback directly sidesteps the fragile
    // fake-timer/async-pipeline interaction while still asserting the contract.
    const getAutoRefreshTick = (spy) => {
      const call = spy.mock.calls.find(([, ms]) => ms === 3000);
      expect(call).toBeTruthy();
      return call[0];
    };

    it('arms a 3-second interval that re-runs the pipeline and reloads the lists', async () => {
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      try {
        const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
        await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

        const tick = getAutoRefreshTick(setIntervalSpy);
        const recentBefore = NotificationAccess.getRecentNotifications.mock.calls.length;
        const processBefore = pipeline.processBankNotifications.mock.calls.length;
        const pendingBefore = PendingNotificationsDB.getPendingNotifications.mock.calls.length;

        await act(async () => { await tick(); });

        expect(NotificationAccess.getRecentNotifications.mock.calls.length).toBe(recentBefore + 1);
        expect(pipeline.processBankNotifications.mock.calls.length).toBe(processBefore + 1);
        expect(PendingNotificationsDB.getPendingNotifications.mock.calls.length).toBe(pendingBefore + 1);
      } finally {
        setIntervalSpy.mockRestore();
      }
    });

    it('drops the name of the bank’s gateway once the charge gets its payee, unless it was typed', async () => {
      const GATE = { ...PENDING, kind: 'DEBIT ACCOUNT', merchant: 'GATE', accountId: 1, categoryId: 'c1' };
      const queued = [GATE, { ...GATE, id: 'p2' }];
      const ruleSpy = jest.spyOn(require('../../app/services/NotificationRulesDB'), 'getMerchantRule')
        .mockImplementation(async (merchant) => (merchant === 'GATE' ? { labelOverride: 'Bank debit' } : null));
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      try {
        PendingNotificationsDB.getPendingNotifications.mockResolvedValue(queued);
        const { getByTestId, getAllByLabelText } = await render(<NotificationProcessingContentPanel />);
        await waitFor(() => expect(getByTestId('pending-details-toggle-p2')).toBeTruthy());
        await fireEvent.press(getByTestId('pending-details-toggle-p1'));
        await fireEvent.press(getByTestId('pending-details-toggle-p2'));
        const names = () => getAllByLabelText('bank_notifications_custom_label').map(field => field.props.value);
        expect(names()).toEqual(['Bank debit', 'Bank debit']);
        await fireEvent.changeText(getAllByLabelText('bank_notifications_custom_label')[1], 'Internet');

        PendingNotificationsDB.getPendingNotifications.mockResolvedValue(queued.map(item => ({
          ...item, merchant: 'Ucom', detailPayee: 'Ucom', statedMerchant: 'GATE',
        })));
        const tick = getAutoRefreshTick(setIntervalSpy);
        await act(async () => { await tick(); });
        expect(names()).toEqual(['', 'Internet']);
      } finally {
        setIntervalSpy.mockRestore();
        ruleSpy.mockRestore();
      }
    });

    it('surfaces a notification that only arrives on a later refresh', async () => {
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      try {
        const { getByText, queryByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
        await waitFor(() => expect(getByText('New message')).toBeTruthy());
        // Not present yet — it hasn't been captured at mount time.
        expect(queryByText('Fresh purchase')).toBeNull();

        // The next fetch (fired by the interval tick) adds a fresh notification.
        NotificationAccess.getRecentNotifications.mockResolvedValue([
          { title: 'Chat', text: 'Fresh purchase', packageName: 'com.chat', postTime: 1718000200000 },
          BANK_RAW,
          CHAT_RAW,
        ]);
        const tick = getAutoRefreshTick(setIntervalSpy);
        await act(async () => { await tick(); });

        expect(getByText('Fresh purchase')).toBeTruthy();
      } finally {
        setIntervalSpy.mockRestore();
      }
    });
  });

  describe('re-add operation', () => {
    it('offers a re-add action on a bank-parseable recent notification', async () => {
      const { getByText, getAllByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByText('New message')).toBeTruthy());
      // The action sits in a row's unfolded details: open both rows.
      await fireEvent.press(getByTestId('feed-row-am.bank'));
      await fireEvent.press(getByTestId('feed-row-com.chat'));
      // Only the bank row (not the chat row) exposes the re-add action.
      expect(getAllByText('bank_notifications_readd')).toHaveLength(1);
    });

    it('re-adds the operation and shows confirmation feedback', async () => {
      const { getByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('feed-row-am.bank')).toBeTruthy());
      await fireEvent.press(getByTestId('feed-row-am.bank'));

      fireEvent.press(getByText('bank_notifications_readd'));
      await waitFor(() =>
        expect(pipeline.reAddNotification).toHaveBeenCalledWith(
          expect.objectContaining({ packageName: 'am.bank' }),
        ),
      );
      await waitFor(() => expect(getByText('bank_notifications_readd_created')).toBeTruthy());
    });
  });

  // Regression: a slow save (it once awaited an up-to-8s location fix) could be
  // double-tapped into duplicate operations. The card must collapse into an async
  // "Adding…" state and drop its Save button while the save runs.
  describe('async save', () => {
    it('collapses the card into an "Adding…" row and drops the Save button while saving', async () => {
      // Hang the resolve so the card stays mid-save and we can observe the
      // collapsed state (and the absence of a second Save affordance).
      let finishSave;
      pipeline.resolvePendingNotification.mockImplementation(
        () => new Promise((resolve) => { finishSave = resolve; }),
      );
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1, categoryId: 'c1' }]);
      const { getByText, queryByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

      fireEvent.press(getByText('save'));

      // The card collapses to the progress row; the merchant is still shown but the
      // Save button (and the whole form) is gone, so it can't be tapped again.
      await waitFor(() => expect(getByText('bank_notifications_adding')).toBeTruthy());
      expect(getByTestId('pending-merchant-p1')).toBeTruthy();
      expect(queryByText('save')).toBeNull();
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledTimes(1);

      // Let the hung save finish so no promise dangles past the test.
      await act(async () => { finishSave({ id: 1 }); });
    });

    it('re-expands the card when the save fails so the user can retry', async () => {
      pipeline.resolvePendingNotification.mockRejectedValueOnce(new Error('no exchange rate'));
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([{ ...PENDING, accountId: 1 }]);
      const { getByText, queryByText, getByTestId } = await render(<NotificationProcessingContentPanel />);
      await waitFor(() => expect(getByTestId('pending-merchant-p1')).toBeTruthy());

      fireEvent.press(getByText('save'));

      // After the rejection settles the form comes back (Save is pressable again)
      // and the transient progress row is gone.
      await waitFor(() => expect(getByText('save')).toBeTruthy());
      expect(queryByText('bank_notifications_adding')).toBeNull();
    });
  });
});
