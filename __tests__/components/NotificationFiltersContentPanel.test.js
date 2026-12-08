import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import NotificationFiltersContentPanel from '../../app/components/NotificationFiltersContentPanel';
import * as pipeline from '../../app/services/notifications/processBankNotifications';
import * as NotificationAccess from '../../app/services/NotificationAccess';
import * as notificationFilters from '../../app/services/notifications/notificationFilters';
import * as backgroundBankTask from '../../app/services/notifications/backgroundBankTask';
import * as customTemplates from '../../app/services/notifications/customTemplates';

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      background: '#fff', surface: '#f5f5f5', primary: '#6200ee',
      text: '#000', mutedText: '#888', border: '#ddd', selected: '#eee',
      income: '#4a8a4a',
    },
  }),
}));

jest.mock('../../app/services/notifications/processBankNotifications');
jest.mock('../../app/services/NotificationAccess');
jest.mock('../../app/services/notifications/notificationFilters');
jest.mock('../../app/services/notifications/backgroundBankTask');
jest.mock('../../app/services/notifications/customTemplates', () => ({
  ensureCustomTemplatesLoaded: jest.fn(async () => []),
}));

const KNOWN = ['com.android.systemui', 'com.banq.ameriabank', 'org.telegram.messenger'];

describe('NotificationFiltersContentPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    NotificationAccess.isNotificationAccessEnabled.mockResolvedValue(true);
    NotificationAccess.openNotificationAccessSettings.mockResolvedValue();
    NotificationAccess.getRecentNotifications.mockResolvedValue([]);
    pipeline.isBankNotificationsEnabled.mockResolvedValue(false);
    pipeline.setBankNotificationsEnabled.mockResolvedValue();
    pipeline.processBankNotifications.mockResolvedValue({ created: 0, pending: 0, skipped: 0 });
    notificationFilters.registerSeenPackages.mockResolvedValue(KNOWN);
    notificationFilters.getHiddenPackages.mockResolvedValue(['com.android.systemui']);
    notificationFilters.togglePackageVisibility.mockResolvedValue([]);
    notificationFilters.isPackageHidden.mockImplementation((pkg, hidden) => (hidden || []).includes(pkg));
    backgroundBankTask.isBackgroundAlertsEnabled.mockResolvedValue(false);
    backgroundBankTask.setBackgroundAlertsEnabled.mockResolvedValue();
    backgroundBankTask.syncBackgroundBankTaskRegistrationAsync.mockResolvedValue(true);
    customTemplates.ensureCustomTemplatesLoaded.mockResolvedValue([]);
  });

  it('renders the background-alerts toggle, disabled while processing is off', async () => {
    pipeline.isBankNotificationsEnabled.mockResolvedValue(false);
    const { getByTestId, getByText } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() =>
      expect(getByTestId('bank-notifications-background-alerts-toggle')).toBeTruthy(),
    );
    expect(getByText('bank_notifications_background_alerts')).toBeTruthy();
    // The switch is disabled until bank processing is enabled.
    expect(getByTestId('bank-notifications-background-alerts-toggle').props.disabled).toBe(true);
  });

  it('enables the background-alerts toggle once processing is on', async () => {
    pipeline.isBankNotificationsEnabled.mockResolvedValue(true);
    backgroundBankTask.isBackgroundAlertsEnabled.mockResolvedValue(true);
    const { getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() =>
      expect(getByTestId('bank-notifications-background-alerts-toggle').props.disabled).toBe(false),
    );
  });

  it('shows the notification-access control and the bank toggle', async () => {
    const { getByText, getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByText('notification_access')).toBeTruthy());
    // Access already granted → "Manage" affordance.
    expect(getByText('manage')).toBeTruthy();
    expect(getByTestId('bank-notifications-toggle')).toBeTruthy();
    expect(getByText('bank_notifications_enable')).toBeTruthy();
  });

  it('offers a Grant action and opens settings when access is missing', async () => {
    NotificationAccess.isNotificationAccessEnabled.mockResolvedValue(false);
    const { getByText, getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByText('grant_access')).toBeTruthy());
    fireEvent.press(getByTestId('notification-access-button'));
    expect(NotificationAccess.openNotificationAccessSettings).toHaveBeenCalled();
  });

  it('lists every known app with a checkbox reflecting its visibility', async () => {
    const { getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-com.banq.ameriabank')).toBeTruthy());

    // systemui is hidden → unchecked; the others are visible → checked.
    expect(getByTestId('app-filter-com.android.systemui').props.accessibilityState.checked).toBe(false);
    expect(getByTestId('app-filter-com.banq.ameriabank').props.accessibilityState.checked).toBe(true);
    expect(getByTestId('app-filter-org.telegram.messenger').props.accessibilityState.checked).toBe(true);
  });

  it('lists enabled apps first, then hidden ones, each alphabetically', async () => {
    // systemui is hidden; the other two are visible. Enabled group comes first
    // (ameriabank before telegram), then the hidden systemui row.
    const { getAllByTestId, getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-com.banq.ameriabank')).toBeTruthy());

    const order = getAllByTestId(/^app-filter-/).map((node) => node.props.testID);
    expect(order).toEqual([
      'app-filter-com.banq.ameriabank',
      'app-filter-org.telegram.messenger',
      'app-filter-com.android.systemui',
    ]);
  });

  it('toggles a visible app off when its row is tapped', async () => {
    const { getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-org.telegram.messenger')).toBeTruthy());

    fireEvent.press(getByTestId('app-filter-org.telegram.messenger'));
    // Toggle is driven by package name only; the service flips from fresh state.
    await waitFor(() =>
      expect(notificationFilters.togglePackageVisibility).toHaveBeenCalledWith('org.telegram.messenger'),
    );
  });

  it('toggles a hidden app back on when its row is tapped', async () => {
    const { getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-com.android.systemui')).toBeTruthy());

    fireEvent.press(getByTestId('app-filter-com.android.systemui'));
    await waitFor(() =>
      expect(notificationFilters.togglePackageVisibility).toHaveBeenCalledWith('com.android.systemui'),
    );
  });

  it('lists the banks Penny can read apart from every other app', async () => {
    notificationFilters.registerSeenPackages.mockResolvedValue([
      'com.banqr.ameriabank', 'org.telegram.messenger',
    ]);
    notificationFilters.getHiddenPackages.mockResolvedValue([]);
    const { getByText, getByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-com.banqr.ameriabank')).toBeTruthy());
    expect(getByText('NOTIFICATION_FILTER_BANKS · 1')).toBeTruthy();
    expect(getByText('NOTIFICATION_FILTER_OTHER_APPS · 1')).toBeTruthy();
    // A bank by its name, its package underneath.
    expect(getByText('Ameriabank')).toBeTruthy();
    expect(getByText('com.banqr.ameriabank')).toBeTruthy();
    expect(getByText('Telegram')).toBeTruthy();
  });

  it('folds a long list of other apps behind "Show all"', async () => {
    const many = Array.from({ length: 8 }, (_, i) => `com.example.app${i}`);
    notificationFilters.registerSeenPackages.mockResolvedValue(many);
    notificationFilters.getHiddenPackages.mockResolvedValue([]);
    const { getByTestId, getAllByTestId, queryByTestId } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByTestId('app-filter-com.example.app0')).toBeTruthy());
    expect(getAllByTestId(/^app-filter-com\./)).toHaveLength(5);
    expect(queryByTestId('app-filter-com.example.app7')).toBeNull();

    await fireEvent.press(getByTestId('app-filter-show-all'));
    expect(getAllByTestId(/^app-filter-com\./)).toHaveLength(8);
    // And back.
    await fireEvent.press(getByTestId('app-filter-show-all'));
    expect(getAllByTestId(/^app-filter-com\./)).toHaveLength(5);
  });

  it('lists an app a custom template reads with the banks', async () => {
    notificationFilters.registerSeenPackages.mockResolvedValue(['com.acba.mobile', 'org.telegram.messenger']);
    notificationFilters.getHiddenPackages.mockResolvedValue([]);
    customTemplates.ensureCustomTemplatesLoaded.mockResolvedValue([{ id: 't1', packageName: 'com.acba.mobile' }]);
    const { getByText } = await render(<NotificationFiltersContentPanel />);
    await waitFor(() => expect(getByText('NOTIFICATION_FILTER_BANKS · 1')).toBeTruthy());
    expect(getByText('com.acba.mobile')).toBeTruthy();
  });
});
