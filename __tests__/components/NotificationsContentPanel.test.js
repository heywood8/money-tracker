import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import NotificationsContentPanel, {
  NotificationFeedRow,
  formatDescriptorAmount,
} from '../../app/components/NotificationsContentPanel';

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      background: '#fff',
      surface: '#f5f5f5',
      primary: '#6200ee',
      selected: '#e8f0ff',
      text: '#000',
      mutedText: '#888',
      border: '#ddd',
    },
  }),
}));

jest.mock('../../app/styles/layout', () => ({
  HORIZONTAL_PADDING: 16,
  SPACING: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  BORDER_RADIUS: { sm: 4, md: 8, lg: 16 },
}));

const baseProps = {
  isLoading: false,
  notifications: [],
  onRefresh: jest.fn(),
  bottomInset: 0,
};

describe('NotificationsContentPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows a loading state while fetching', async () => {
    const { getByText } = await render(
      <NotificationsContentPanel {...baseProps} isLoading />,
    );
    expect(getByText('notifications_loading')).toBeTruthy();
  });

  it('shows an empty state when there are no notifications', async () => {
    const { getByText } = await render(<NotificationsContentPanel {...baseProps} />);
    expect(getByText('notifications_empty')).toBeTruthy();
  });

  it('renders one row per recent notification, sender over text', async () => {
    const notifications = [
      { title: 'Bank', text: 'You spent $5', packageName: 'com.bank', postTime: 1718000000000 },
      { title: 'Chat', text: 'New message', packageName: 'com.chat', postTime: 1718000100000 },
    ];
    const { getByText, queryByText } = await render(
      <NotificationsContentPanel {...baseProps} notifications={notifications} />,
    );
    expect(getByText('notifications_recent')).toBeTruthy();
    expect(getByText('Bank')).toBeTruthy();
    expect(getByText('You spent $5')).toBeTruthy();
    expect(getByText('Chat')).toBeTruthy();
    expect(getByText('New message')).toBeTruthy();
    // The package name is a detail now, one tap away.
    expect(queryByText(/com\.bank/)).toBeNull();
  });

  it('leads a bank notification with what Penny read from it', async () => {
    const notifications = [
      // Parses as a bank transaction (Ameria ARCA layout).
      {
        title: 'АРКА транзакции',
        text: 'PURCHASE | 3,900.00 AMD | 4083***7027, | NAREK MEHRABYAN, AM | 28.06.2026 10:15 | BALANCE: 133,719.97 AMD',
        packageName: 'am.bank',
        postTime: 1718000000000,
      },
      // A plain chat notification: no amount.
      { title: 'Chat', text: 'New message', packageName: 'com.chat', postTime: 1718000100000 },
    ];
    const { getByText, queryByText } = await render(
      <NotificationsContentPanel {...baseProps} notifications={notifications} />,
    );
    expect(getByText('New message')).toBeTruthy();
    // The shop, tidied out of ALL CAPS, and the signed amount.
    expect(getByText('Narek Mehrabyan')).toBeTruthy();
    // AMD is a whole-unit currency in Penny, so no fraction.
    expect(getByText('−֏3,900')).toBeTruthy();
    // The card, since no account is bound to it here.
    expect(getByText(/•• 7027/)).toBeTruthy();
    // The raw text stays folded until the row is tapped.
    expect(queryByText(/BALANCE/)).toBeNull();
  });

  it('unfolds the raw text and the app on tap', async () => {
    const notifications = [
      { title: 'Bank', text: 'You spent $5', packageName: 'com.bank', postTime: 1718000000000 },
    ];
    const { getByText, getAllByText } = await render(
      <NotificationsContentPanel {...baseProps} notifications={notifications} />,
    );
    await fireEvent.press(getByText('Bank'));
    expect(getByText(/com\.bank/)).toBeTruthy();
    // Once as the row's subtitle, once in the unfolded text.
    expect(getAllByText('You spent $5')).toHaveLength(2);
  });

  it('falls back to a "no text" label when a notification has neither title nor text', async () => {
    const notifications = [
      { title: '', text: '', packageName: 'com.empty', postTime: 1718000000000 },
    ];
    const { getByText } = await render(
      <NotificationsContentPanel {...baseProps} notifications={notifications} />,
    );
    expect(getByText('notification_no_text')).toBeTruthy();
  });

  describe('NotificationFeedRow', () => {
    const colors = {
      surface: '#f5f5f5', primary: '#6200ee', selected: '#e8f0ff',
      text: '#000', mutedText: '#888', border: '#ddd',
    };
    const t = (key) => key;

    it('renders its content when animating in', async () => {
      const notification = {
        title: 'Bank', text: 'You spent $5', packageName: 'com.bank', postTime: 1718000000000,
      };
      const { getByText } = await render(
        <NotificationFeedRow notification={notification} colors={colors} t={t} animateIn />,
      );
      // The fade/slide-in wrapper must not swallow the row's content.
      expect(getByText('Bank')).toBeTruthy();
      expect(getByText('You spent $5')).toBeTruthy();
    });

    it('renders its content at rest when not animating', async () => {
      const notification = {
        title: 'Chat', text: 'New message', packageName: 'com.chat', postTime: 1718000100000,
      };
      const { getByText } = await render(
        <NotificationFeedRow notification={notification} colors={colors} t={t} />,
      );
      expect(getByText('New message')).toBeTruthy();
    });

    const BANK = {
      title: 'АРКА транзакции',
      text: 'PURCHASE | 3,900.00 AMD | 4083***7027, | NAREK MEHRABYAN, AM | 28.06.2026 10:15',
      packageName: 'am.bank',
      postTime: 1718000000000,
    };

    it('names the bound account instead of the card', async () => {
      const { getByText, queryByText } = await render(
        <NotificationFeedRow notification={BANK} colors={colors} t={t} accountName="Checking" />,
      );
      expect(getByText(/Checking/)).toBeTruthy();
      expect(queryByText(/•• 7027/)).toBeNull();
    });

    it('says when the notification is waiting in the review queue', async () => {
      const { getByText } = await render(
        <NotificationFeedRow notification={BANK} colors={colors} t={t} status="pending" />,
      );
      expect(getByText('notification_status_review')).toBeTruthy();
    });

    it('uses the descriptor it is handed instead of parsing again', async () => {
      const descriptor = {
        type: 'income', amount: '10.00', currency: 'USD', merchant: 'Acme Corp', kind: 'C2C',
      };
      const { getByText } = await render(
        <NotificationFeedRow notification={BANK} descriptor={descriptor} colors={colors} t={t} />,
      );
      expect(getByText('Acme Corp')).toBeTruthy();
      expect(getByText('+$10.00')).toBeTruthy();
    });

    it('offers to build a template from an unread app once unfolded', async () => {
      const onCreateTemplate = jest.fn();
      const notification = { title: 'Chat', text: 'New message', packageName: 'com.chat', postTime: 1 };
      const { getByText, getByTestId, queryByTestId } = await render(
        <NotificationFeedRow notification={notification} colors={colors} t={t} onCreateTemplate={onCreateTemplate} />,
      );
      expect(queryByTestId('notification-create-template')).toBeNull();
      await fireEvent.press(getByText('Chat'));
      await fireEvent.press(getByTestId('notification-create-template'));
      expect(onCreateTemplate).toHaveBeenCalledWith(notification);
    });
  });
});

describe('formatDescriptorAmount', () => {
  it('signs money out and in, and leaves a transfer unsigned', () => {
    expect(formatDescriptorAmount({ type: 'expense', amount: '5.00', currency: 'USD' }, 'en')).toBe('−$5.00');
    expect(formatDescriptorAmount({ type: 'income', amount: '5.00', currency: 'USD' }, 'en')).toBe('+$5.00');
    expect(formatDescriptorAmount({ type: 'transfer', amount: '5.00', currency: 'USD' }, 'en')).toBe('$5.00');
  });

  it('keeps a currency Penny has no symbol for readable', () => {
    expect(formatDescriptorAmount({ type: 'expense', amount: '7', currency: '' })).toBe('−7');
  });

  it('returns null when there is no amount to show', () => {
    expect(formatDescriptorAmount(null)).toBeNull();
    expect(formatDescriptorAmount({ type: 'expense', amount: '' })).toBeNull();
  });
});
