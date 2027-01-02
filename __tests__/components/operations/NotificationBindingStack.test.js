/**
 * Tests for the notification binding deck — full inline review cards stacked
 * over the quick-add panel on the main operations page. The front (oldest)
 * card carries the whole binding form; cards behind it are inert peeking
 * edges; overflow beyond MAX_DECK is summed in a "+N" badge.
 */

import React from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet } from 'react-native';
import { render, fireEvent, within, act } from '@testing-library/react-native';
import { TabFocusProvider, useSetActiveTab } from '../../../app/contexts/TabFocusContext';
import NotificationBindingStack, {
  MAX_DECK,
  MIN_CARD_HEIGHT,
  PEEK_OFFSET,
  deckCardMaxHeight,
  deckCardMinHeight,
  deckPeekAllowance,
} from '../../../app/components/operations/NotificationBindingStack';
import { itemRequiresCategory } from '../../../app/services/notifications/parseBankNotification';
import { createArrival } from '../../../app/hooks/useArrivalClock';

jest.mock('../../../app/services/notifications/parseBankNotification', () => ({
  itemRequiresCategory: jest.fn(),
}));
jest.mock('../../../app/services/currency', () => ({
  convertAmount: jest.fn(() => '10.00'),
}));
// The card's category grid pulls top categories from history; stub it so the
// deck renders deterministically without touching the DB. An empty list keeps
// the grid in its filler-only state (every category shown as a shortcut).
jest.mock('../../../app/hooks/useTopCategoryIds', () => ({
  __esModule: true,
  default: jest.fn(() => []),
}));

jest.mock('../../../app/hooks/useSourceCategoryIds', () => ({
  __esModule: true,
  default: jest.fn(() => []),
}));

// The secondary-label editor's suggestions, kept off the DB the same way.
jest.mock('../../../app/hooks/useLabelSuggestions', () => ({
  __esModule: true,
  default: jest.fn(() => []),
}));

const COLORS = {
  background: '#fff', surface: '#f5f5f5', primary: '#6200ee',
  text: '#000', mutedText: '#888', border: '#ddd', selected: '#eee',
  inputBackground: '#fafafa', destructive: '#c00',
};

const borderOf = (el) => StyleSheet.flatten(el.props.style).borderColor;

const t = (key) => key;

const ACCOUNTS = [
  { id: 1, name: 'Checking', currency: 'AMD' },
  { id: 2, name: 'Cash', currency: 'AMD' },
  { id: 3, name: 'Dollars', currency: 'USD' },
];

const CATEGORIES = [
  { id: 'c1', name: 'Food', type: 'entry', categoryType: 'expense', parentId: null, isShadow: false },
  { id: 'c2', name: 'Salary', type: 'entry', categoryType: 'income', parentId: null, isShadow: false },
];

const EXPENSE = {
  id: 'p1', kind: 'PURCHASE', type: 'expense', amount: '3900.00', currency: 'AMD',
  cardMask: '4000***4242', merchant: 'SAS SUPERMARKET', date: '2026-06-28',
  accountId: 1, categoryId: 'c1', packageName: 'am.bank',
};

const TRANSFER = {
  id: 'p2', kind: 'ATM CASH', type: 'transfer', amount: '50000.00', currency: 'AMD',
  cardMask: '4000***4242', merchant: 'ATM YEREVAN', date: '2026-06-28',
  accountId: 1, categoryId: null, packageName: 'am.bank',
};

// A top-up: income arrives unbound, so no category is preselected on its card.
const INCOME = {
  id: 'p3', kind: 'INCOME', type: 'income', amount: '10000.00', currency: 'RUB',
  cardMask: null, merchant: 'ALFA-BANK', date: '2026-06-28',
  accountId: 1, categoryId: null, packageName: 'ru.bank',
};

const makeSuggestions = (count) =>
  Array.from({ length: count }, (_, i) => ({ ...EXPENSE, id: `p${i + 1}`, merchant: `SHOP ${i + 1}` }));

const defaultProps = {
  suggestions: [EXPENSE],
  choices: { p1: { accountId: 1, categoryId: 'c1', toAccountId: null, labelOverride: '' } },
  quickAddHeight: 320,
  colors: COLORS,
  t,
  accounts: ACCOUNTS,
  categories: CATEGORIES,
  onChoiceChange: jest.fn(),
  onSave: jest.fn(),
  onDismiss: jest.fn(),
};

const renderStack = (overrides = {}) =>
  render(<NotificationBindingStack {...defaultProps} {...overrides} />);

describe('system back', () => {
  const FOLDER_CATEGORIES = [
    { id: 'food', name: 'Food', type: 'folder', categoryType: 'expense', parentId: null, isShadow: false },
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `leaf${i}`, name: `Leaf ${i}`, type: 'entry', categoryType: 'expense', parentId: 'food', isShadow: false,
    })),
  ];
  let handlers;
  let backSpy;
  // As the system does: the newest listener first, until one takes it.
  const back = async () => {
    let isTaken = false;
    await act(async () => { isTaken = [...handlers].reverse().some((handler) => handler()); });
    return isTaken;
  };

  beforeEach(() => {
    handlers = [];
    backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      handlers.push(handler);
      return { remove: () => { handlers = handlers.filter((other) => other !== handler); } };
    });
  });
  afterEach(() => backSpy.mockRestore());

  it('walks the card out of its category folder, then leaves back to the app', async () => {
    const { getByTestId, queryByTestId } = await renderStack({ categories: FOLDER_CATEGORIES });
    expect(await back()).toBe(false);

    await act(async () => { fireEvent.press(getByTestId('category-grid-all')); });
    await act(async () => { fireEvent.press(getByTestId('category-grid-food')); });
    expect(getByTestId('category-grid-breadcrumb')).toBeTruthy();

    expect(await back()).toBe(true);
    expect(queryByTestId('category-grid-breadcrumb')).toBeNull();
    expect(getByTestId('category-grid-food')).toBeTruthy();

    // The top of the tree was opened from the shortcuts.
    expect(await back()).toBe(true);
    expect(getByTestId('category-grid-all')).toBeTruthy();

    expect(await back()).toBe(false);
  });

  it('is not taken while another tab is on screen', async () => {
    let setActiveTab;
    const Grab = () => {
      setActiveTab = useSetActiveTab();
      return null;
    };
    const { getByTestId } = await render(
      <TabFocusProvider>
        <Grab />
        <NotificationBindingStack {...defaultProps} categories={FOLDER_CATEGORIES} />
      </TabFocusProvider>,
    );
    await act(async () => { fireEvent.press(getByTestId('category-grid-all')); });
    await act(async () => { setActiveTab('Graphs'); });
    expect(await back()).toBe(false);

    await act(async () => { setActiveTab('Operations'); });
    expect(await back()).toBe(true);
  });
});

describe('a saved card on its way into its row', () => {
  // Shared by every host view of the preset, so it answers for the card here.
  const native = require('@react-native/jest-preset/jest/MockNativeMethods').default;
  const answer = (rect) => (callback) => callback(rect.x, rect.y, rect.width, rect.height);
  const CARD = { x: 8, y: 200, width: 384, height: 480 };
  const ROW = { x: 16, y: 720, width: 368, height: 49 };

  const saved = (row, gap = 0) => {
    const arrival = createArrival('fold', '_pending_notif_p1');
    arrival.rowRef.current = row && { measureInWindow: answer(row) };
    return { item: EXPENSE, choice: defaultProps.choices.p1, arrival, formHeight: 0, gap };
  };

  // The card as the user left it, then the pass that takes it off the deck.
  const save = async (folding, { suggestions = [], onFolded = jest.fn(), measured = true } = {}) => {
    const utils = await renderStack({ suggestions: [EXPENSE, ...suggestions] });
    if (measured) {
      await fireEvent(utils.getByTestId('notification-binding-front'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 384, height: 480 } },
      });
    }
    await utils.rerender(
      <NotificationBindingStack {...defaultProps} suggestions={suggestions} folding={folding} onFolded={onFolded} />,
    );
    return { ...utils, onFolded };
  };
  const pass = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
  const leaving = (utils) => utils.queryByTestId('notification-binding-leaving', { includeHiddenElements: true });

  beforeEach(() => {
    jest.useFakeTimers();
    native.measureInWindow.mockImplementation(answer(CARD));
  });
  afterEach(() => {
    native.measureInWindow.mockReset();
    jest.useRealTimers();
  });

  it('stays over the deck until it is in the row, out of reach of a tap and TalkBack', async () => {
    const folding = saved(ROW);
    const utils = await save(folding);

    expect(leaving(utils).props.pointerEvents).toBe('none');
    expect(leaving(utils).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(StyleSheet.flatten(leaving(utils).props.style)).toMatchObject({ position: 'absolute', width: 384, height: 480 });
    expect(folding.arrival.startedAt).not.toBeNull();
    expect(utils.onFolded).not.toHaveBeenCalled();

    await pass(1000);
    expect(utils.onFolded).toHaveBeenCalledTimes(1);
  });

  it('leaves the next card in front', async () => {
    const next = { ...EXPENSE, id: 'p9', merchant: 'NEXT SHOP' };
    const utils = await save(saved(ROW), { suggestions: [next] });
    expect(within(utils.getByTestId('notification-binding-front')).getByText('NEXT SHOP')).toBeTruthy();
    expect(leaving(utils)).not.toBeNull();
  });

  it.each([
    ['the list has not drawn the row', () => saved(null)],
    ['the row is under the tab bar', () => saved({ ...ROW, y: 5000 })],
  ])('gives up at once when %s', async (_, makeFolding) => {
    const { onFolded } = await save(makeFolding());
    expect(onFolded).toHaveBeenCalledTimes(1);
  });

  // The row shows nothing until the card is on its way: without this it would stay blank.
  it('gives up on a row that never says where it is', async () => {
    const folding = saved(ROW);
    folding.arrival.rowRef.current = { measureInWindow: () => {} };
    const { onFolded } = await save(folding);
    expect(onFolded).not.toHaveBeenCalled();
    await pass(300);
    expect(onFolded).toHaveBeenCalledTimes(1);
  });

  it('does not set out for the row of the card saved just before it', async () => {
    const next = { ...EXPENSE, id: 'p9' };
    const utils = await save(saved(ROW), { suggestions: [next] });
    const second = { ...saved(ROW), item: next };
    second.arrival.rowRef.current = { measureInWindow: () => {} };
    await utils.rerender(
      <NotificationBindingStack {...defaultProps} suggestions={[]} folding={second} onFolded={utils.onFolded} />,
    );
    expect(second.arrival.startedAt).toBeNull();
  });

  it('looks for the row where the closed gap leaves it', async () => {
    const { onFolded } = await save(saved({ ...ROW, y: 5000 }, 4600));
    expect(onFolded).not.toHaveBeenCalled();
  });

  it('gives up when the card was never laid out', async () => {
    const { onFolded } = await save(saved(ROW), { measured: false });
    expect(onFolded).toHaveBeenCalledTimes(1);
  });

  it('is an ordinary card again when its save failed', async () => {
    const utils = await save(saved(ROW), { suggestions: [EXPENSE] });
    expect(leaving(utils)).toBeNull();
    expect(utils.getByTestId('notification-binding-front')).toBeTruthy();
  });
});

describe('deckPeekAllowance', () => {
  it('needs no headroom for zero or one card', async () => {
    expect(deckPeekAllowance(0)).toBe(0);
    expect(deckPeekAllowance(1)).toBe(0);
  });

  it('adds one peek per extra visible card, capped at the deck size', async () => {
    expect(deckPeekAllowance(2)).toBe(PEEK_OFFSET);
    expect(deckPeekAllowance(MAX_DECK)).toBe((MAX_DECK - 1) * PEEK_OFFSET);
    expect(deckPeekAllowance(20)).toBe((MAX_DECK - 1) * PEEK_OFFSET);
  });
});

describe('deckCardMinHeight', () => {
  it('keeps a card at least as tall as the measured quick-add form', async () => {
    expect(deckCardMinHeight(437)).toBe(437);
  });

  it('floors an unmeasured or implausibly small form', async () => {
    expect(deckCardMinHeight(0)).toBe(MIN_CARD_HEIGHT);
    expect(deckCardMinHeight(12)).toBe(MIN_CARD_HEIGHT);
  });
});

describe('deckCardMaxHeight', () => {
  it('lets a card grow to a share of the window', async () => {
    expect(deckCardMaxHeight(1000, MIN_CARD_HEIGHT)).toBe(600);
  });

  it('never caps a card below its own floor', async () => {
    expect(deckCardMaxHeight(300, 437)).toBe(437);
  });
});

describe('NotificationBindingStack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    itemRequiresCategory.mockReturnValue(false);
  });

  it('renders nothing when there are no suggestions', async () => {
    const { toJSON } = await renderStack({ suggestions: [] });
    expect(toJSON()).toBeNull();
  });

  it('opens at the floor before the quick-add panel has been measured', async () => {
    // A panel collapsed behind the + button has no reason to have reported a
    // height yet, and a queue filled in the background must still reach the
    // screen: the cards do not wait for a measurement.
    const { getByTestId } = await renderStack({ quickAddHeight: 0 });
    const card = StyleSheet.flatten(getByTestId('notification-binding-card').props.style);
    expect(card.minHeight).toBe(MIN_CARD_HEIGHT);
  });

  it('shows the oldest suggestion as the only interactive card (FIFO)', async () => {
    const suggestions = makeSuggestions(3);
    const { getAllByTestId, getByText, queryByText } = await renderStack({
      suggestions,
      choices: { p1: { accountId: 1, categoryId: 'c1' } },
    });
    // One full card, the rest are inert peek edges.
    expect(getAllByTestId('notification-binding-card')).toHaveLength(1);
    expect(getAllByTestId('notification-binding-peek', { includeHiddenElements: true })).toHaveLength(2);
    expect(getByText('SHOP 1')).toBeTruthy();
    expect(queryByText('SHOP 2')).toBeNull();
    // Only the front card carries actions.
    expect(getByText('save')).toBeTruthy();
    expect(getByText('dismiss')).toBeTruthy();
  });

  it('never lets the card get shorter than the measured quick-add height', async () => {
    const { getByTestId } = await renderStack({ quickAddHeight: 411 });
    const card = StyleSheet.flatten(getByTestId('notification-binding-card').props.style);
    expect(card.minHeight).toBe(411);
    expect(card.maxHeight).toBeGreaterThanOrEqual(411);
  });

  it('renders the full expense binding form: label input, account picker, category grid', async () => {
    // Field captions (custom-name, ACCOUNT, CATEGORY) were dropped to reclaim
    // vertical space for three rows of the category grid — the inputs stay, their
    // captions don't. The label input is anchored by its merchant placeholder and
    // the account picker by its selected account label. The ALL-CAPS shop name is
    // tidied to first-capital for the suggested label ('SAS SUPERMARKET' ->
    // 'Sas Supermarket').
    const { getByText, getByPlaceholderText, getByTestId, queryByText } = await renderStack();
    expect(getByPlaceholderText('Sas Supermarket')).toBeTruthy();
    expect(getByText('Checking')).toBeTruthy();
    expect(getByTestId('category-grid-c1')).toBeTruthy();
    expect(queryByText('bank_notifications_custom_label')).toBeNull();
    expect(queryByText('account')).toBeNull();
    expect(queryByText('bank_notifications_transfer_to *')).toBeNull();
  });

  it('renders a transfer as from/to account pickers without a category grid', async () => {
    const { getByText, queryByTestId } = await renderStack({
      suggestions: [TRANSFER],
      choices: { p2: { accountId: 1, categoryId: null, toAccountId: 2, labelOverride: '' } },
    });
    expect(getByText('bank_notifications_transfer_from')).toBeTruthy();
    expect(getByText('bank_notifications_transfer_to *')).toBeTruthy();
    expect(queryByTestId('category-grid-c1')).toBeNull();
  });

  it('ranks the category shortcuts by the account chosen on the card', async () => {
    // Same signal as the quick-add form it sits over: what was booked from the
    // chosen account comes first.
    const useTopCategoryIds = require('../../../app/hooks/useTopCategoryIds').default;
    await renderStack({
      choices: { p1: { accountId: 3, categoryId: 'c1', toAccountId: null, labelOverride: '' } },
    });
    expect(useTopCategoryIds).toHaveBeenLastCalledWith(10, 3);
  });

  it('shows a converted-amount preview when the chosen account currency differs', async () => {
    const { getByText } = await renderStack({
      choices: { p1: { accountId: 3, categoryId: 'c1', toAccountId: null, labelOverride: '' } },
    });
    expect(getByText('≈ 10.00 USD')).toBeTruthy();
  });

  it('propagates label edits as a choice patch for the item', async () => {
    const onChoiceChange = jest.fn();
    const { getByPlaceholderText } = await renderStack({ onChoiceChange });
    fireEvent.changeText(getByPlaceholderText('Sas Supermarket'), 'My grocery');
    expect(onChoiceChange).toHaveBeenCalledWith('p1', { labelOverride: 'My grocery' });
  });

  it('propagates a category pick as a choice patch', async () => {
    const onChoiceChange = jest.fn();
    const { getByTestId } = await renderStack({ onChoiceChange });
    fireEvent.press(getByTestId('category-grid-c1'));
    expect(onChoiceChange).toHaveBeenCalledWith('p1', { categoryId: 'c1' });
  });

  it('fires onSave with the item when the choice is valid', async () => {
    const onSave = jest.fn();
    const { getByText } = await renderStack({ onSave });
    fireEvent.press(getByText('save'));
    expect(onSave).toHaveBeenCalledWith(EXPENSE);
  });

  describe('type switcher', () => {
    it('marks the type the notification was parsed as', async () => {
      const { getByTestId } = await renderStack();
      expect(getByTestId('binding-card-type-expense').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('binding-card-type-income').props.accessibilityState.selected).toBe(false);
      expect(getByTestId('binding-card-type-transfer').props.accessibilityState.selected).toBe(false);
    });

    it('reports the switch of an expense to a transfer as a choice patch', async () => {
      const onChoiceChange = jest.fn();
      const { getByTestId } = await renderStack({ onChoiceChange });
      fireEvent.press(getByTestId('binding-card-type-transfer'));
      expect(onChoiceChange).toHaveBeenCalledWith('p1', { type: 'transfer' });
    });

    it('shows the target account instead of categories once the choice holds a transfer', async () => {
      const { getByTestId, queryByTestId } = await renderStack({
        choices: { p1: { accountId: 1, categoryId: 'c1', toAccountId: null, type: 'transfer' } },
      });
      expect(getByTestId('binding-card-target-account')).toBeTruthy();
      expect(queryByTestId('binding-card-category-section')).toBeNull();
      expect(queryByTestId('binding-card-secondary-labels')).toBeNull();
      expect(getByTestId('binding-card-type-transfer').props.accessibilityState.selected).toBe(true);
    });

    it('drops a category that belongs to the other type when switching expense to income', async () => {
      const onChoiceChange = jest.fn();
      const { getByTestId } = await renderStack({ onChoiceChange });
      fireEvent.press(getByTestId('binding-card-type-income'));
      expect(onChoiceChange).toHaveBeenCalledWith('p1', { type: 'income', categoryId: null });
    });

    it('does nothing when the current type is tapped', async () => {
      const onChoiceChange = jest.fn();
      const { getByTestId } = await renderStack({ onChoiceChange });
      fireEvent.press(getByTestId('binding-card-type-expense'));
      expect(onChoiceChange).not.toHaveBeenCalled();
    });

    it('lets an ATM transfer be switched to an expense', async () => {
      const onChoiceChange = jest.fn();
      const { getByTestId } = await renderStack({
        onChoiceChange,
        suggestions: [TRANSFER],
        choices: { p2: { accountId: 1, toAccountId: 2 } },
      });
      expect(getByTestId('binding-card-type-transfer').props.accessibilityState.selected).toBe(true);
      fireEvent.press(getByTestId('binding-card-type-expense'));
      expect(onChoiceChange).toHaveBeenCalledWith('p2', { type: 'expense' });
    });
  });

  describe('secondary labels', () => {
    it('shows the seeded secondary labels as chips on an expense card', async () => {
      const { getByTestId, getByText } = await renderStack({
        choices: { p1: { accountId: 1, categoryId: 'c1', labelOverride: '', secondaryLabels: 'Groceries | Weekly' } },
      });
      expect(getByTestId('binding-card-secondary-labels')).toBeTruthy();
      expect(getByText('Groceries')).toBeTruthy();
      expect(getByText('Weekly')).toBeTruthy();
    });

    it('has no secondary-label field on a transfer (no merchant binding to keep them on)', async () => {
      const { queryByTestId } = await renderStack({
        suggestions: [TRANSFER],
        choices: { p2: { accountId: 1, toAccountId: 2, labelOverride: '' } },
      });
      expect(queryByTestId('binding-card-secondary-labels')).toBeNull();
    });

    it('propagates a committed label as a choice patch', async () => {
      const onChoiceChange = jest.fn();
      const { getByTestId } = await renderStack({ onChoiceChange });
      const input = within(getByTestId('binding-card-secondary-labels')).getByTestId('label-input-field');
      await fireEvent.changeText(input, 'Groceries,');
      expect(onChoiceChange).toHaveBeenCalledWith('p1', { secondaryLabels: 'Groceries' });
    });

    it('commits a label still being typed when Save is tapped', async () => {
      const onSave = jest.fn();
      const { getByTestId, getByText } = await renderStack({
        onSave,
        choices: { p1: { accountId: 1, categoryId: 'c1', labelOverride: '', secondaryLabels: 'Groceries' } },
      });
      const input = within(getByTestId('binding-card-secondary-labels')).getByTestId('label-input-field');
      await fireEvent.changeText(input, 'Weekly');
      await fireEvent.press(getByText('save'));
      expect(onSave).toHaveBeenCalledWith(EXPENSE, { secondaryLabels: 'Groceries | Weekly' });
    });
  });

  // Save stays tappable, as the quick-add form's add button does: a tap that
  // cannot book flashes the missing field red for a beat instead.
  describe('flashes the missing field on a Save that cannot book', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('outlines the category chips when no category is picked, then clears', async () => {
      jest.useFakeTimers();
      const onSave = jest.fn();
      const { getByText, getByTestId } = await renderStack({
        choices: { p1: { accountId: 1, categoryId: null, toAccountId: null, labelOverride: '' } },
        onSave,
      });
      expect(borderOf(getByTestId('category-grid-c1'))).toBe(COLORS.border);

      await fireEvent.press(getByText('save'));
      expect(onSave).not.toHaveBeenCalled();
      expect(borderOf(getByTestId('category-grid-c1'))).toBe(COLORS.destructive);
      expect(borderOf(getByTestId('binding-card-account'))).toBe(COLORS.border);

      await act(async () => { jest.advanceTimersByTime(1500); });
      expect(borderOf(getByTestId('category-grid-c1'))).toBe(COLORS.border);
    });

    it('tells a screen reader what is missing', async () => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
      const { getByText } = await renderStack({
        choices: { p1: { accountId: 1, categoryId: null, toAccountId: null, labelOverride: '' } },
      });
      await fireEvent.press(getByText('save'));
      expect(announce).toHaveBeenCalledWith('category_required');
      announce.mockRestore();
    });

    it('goes out as soon as the missing field is filled in', async () => {
      const choice = { accountId: null, categoryId: 'c1', toAccountId: null, labelOverride: '' };
      const { getByText, getByTestId, rerender } = await renderStack({ choices: { p1: choice } });
      await fireEvent.press(getByText('save'));
      expect(borderOf(getByTestId('binding-card-account'))).toBe(COLORS.destructive);

      await rerender(<NotificationBindingStack {...defaultProps} choices={{ p1: { ...choice, accountId: 1 } }} />);
      expect(borderOf(getByTestId('binding-card-account'))).toBe(COLORS.border);
    });

    it('outlines the account picker when no account is picked', async () => {
      const onSave = jest.fn();
      const { getByText, getByTestId } = await renderStack({
        choices: { p1: { accountId: null, categoryId: 'c1', toAccountId: null, labelOverride: '' } },
        onSave,
      });
      await fireEvent.press(getByText('save'));
      expect(onSave).not.toHaveBeenCalled();
      expect(borderOf(getByTestId('binding-card-account'))).toBe(COLORS.destructive);
    });

    it('outlines the target account for a transfer whose target equals the source', async () => {
      const onSave = jest.fn();
      const { getByText, getByTestId } = await renderStack({
        suggestions: [TRANSFER],
        choices: { p2: { accountId: 1, categoryId: null, toAccountId: 1, labelOverride: '' } },
        onSave,
      });
      await fireEvent.press(getByText('save'));
      expect(onSave).not.toHaveBeenCalled();
      expect(borderOf(getByTestId('binding-card-target-account'))).toBe(COLORS.destructive);
    });
  });

  it('fires onDismiss with the item', async () => {
    const onDismiss = jest.fn();
    const { getByText } = await renderStack({ onDismiss });
    fireEvent.press(getByText('dismiss'));
    expect(onDismiss).toHaveBeenCalledWith(EXPENSE);
  });

  describe('"Don’t bind to category" checkbox', () => {
    const toggleOf = (utils) => utils.getByTestId('binding-card-skip-category');

    it('is off by default and ticks through a choice patch', async () => {
      const onChoiceChange = jest.fn();
      const utils = await renderStack({ onChoiceChange });
      const toggle = toggleOf(utils);
      expect(toggle.props.accessibilityState).toEqual({ checked: false, disabled: false });
      await fireEvent.press(toggle);
      expect(onChoiceChange).toHaveBeenCalledWith('p1', { skipCategoryBinding: true });
    });

    it('ranks the shortcuts by the source’s own history only while ticked', async () => {
      const useSourceCategoryIds = require('../../../app/hooks/useSourceCategoryIds').default;
      useSourceCategoryIds.mockClear();

      await renderStack();
      expect(useSourceCategoryIds).toHaveBeenLastCalledWith(EXPENSE, '', false);

      useSourceCategoryIds.mockClear();
      await renderStack({
        choices: { p1: { accountId: 1, categoryId: null, skipCategoryBinding: true, labelOverride: 'Super' } },
      });
      expect(useSourceCategoryIds).toHaveBeenLastCalledWith(EXPENSE, 'Super', true);
    });

    it('unticks again while it is not locked', async () => {
      const onChoiceChange = jest.fn();
      const utils = await renderStack({
        onChoiceChange,
        choices: { p1: { accountId: 1, categoryId: 'c1', skipCategoryBinding: true } },
      });
      await fireEvent.press(toggleOf(utils));
      expect(onChoiceChange).toHaveBeenCalledWith('p1', { skipCategoryBinding: false });
    });

    it('shows ticked and locked for a merchant flagged by an earlier save, explaining on tap', async () => {
      const onChoiceChange = jest.fn();
      const utils = await renderStack({
        onChoiceChange,
        choices: {
          p1: { accountId: 1, categoryId: null, skipCategoryBinding: true, skipCategoryLocked: true },
        },
      });
      const toggle = toggleOf(utils);
      expect(toggle.props.accessibilityState).toEqual({ checked: true, disabled: true });
      expect(utils.queryByTestId('binding-card-skip-category-hint')).toBeNull();

      await fireEvent.press(toggle);
      expect(onChoiceChange).not.toHaveBeenCalled();
      expect(utils.getByText('bank_notifications_skip_category_locked_hint')).toBeTruthy();
    });

    it('shows ticked and locked for a kind that never binds a category, with its own reason', async () => {
      itemRequiresCategory.mockReturnValue(true);
      const onChoiceChange = jest.fn();
      const utils = await renderStack({
        onChoiceChange,
        suggestions: [{ ...EXPENSE, kind: 'DEBIT ACCOUNT', merchant: 'AMERIABANK API GATE' }],
        choices: { p1: { accountId: 1, categoryId: null } },
      });
      const toggle = toggleOf(utils);
      expect(toggle.props.accessibilityState).toEqual({ checked: true, disabled: true });
      await fireEvent.press(toggle);
      expect(onChoiceChange).not.toHaveBeenCalled();
      expect(utils.getByText('bank_notifications_skip_category_kind_hint')).toBeTruthy();
    });

    it('is absent without a merchant to key the rule on', async () => {
      const utils = await renderStack({ suggestions: [{ ...EXPENSE, merchant: null }] });
      expect(utils.queryByTestId('binding-card-skip-category')).toBeNull();
    });

    it('is absent on a transfer card', async () => {
      const utils = await renderStack({
        suggestions: [TRANSFER],
        choices: { p2: { accountId: 1, categoryId: null, toAccountId: 2, labelOverride: '' } },
      });
      expect(utils.queryByTestId('binding-card-skip-category')).toBeNull();
    });
  });

  it('shows an inline error when the front card has a save error', async () => {
    const { getByText } = await renderStack({ saveErrors: { p1: true } });
    expect(getByText('bank_notifications_save_error')).toBeTruthy();
  });

  it('localizes the notification date instead of rendering the raw ISO string', async () => {
    const { getByTestId } = await renderStack();
    const meta = String(getByTestId('binding-card-meta').props.children);
    // The raw machine date must not reach the UI; the localized form + card mask do.
    expect(meta).not.toContain('2026-06-28');
    expect(meta).toContain('4000***4242');
  });

  it('caps the deck at MAX_DECK layers and sums the overflow in a "+N" badge', async () => {
    const { getAllByTestId, getByText } = await renderStack({
      suggestions: makeSuggestions(6),
      choices: { p1: { accountId: 1, categoryId: 'c1' } },
    });
    expect(getAllByTestId('notification-binding-card')).toHaveLength(1);
    expect(getAllByTestId('notification-binding-peek', { includeHiddenElements: true })).toHaveLength(MAX_DECK - 1);
    expect(getByText('+2')).toBeTruthy();
  });

  it('shows no badge when everything fits in the deck', async () => {
    const { queryByText } = await renderStack({
      suggestions: makeSuggestions(MAX_DECK),
      choices: { p1: { accountId: 1, categoryId: 'c1' } },
    });
    expect(queryByText(/^\+\d+$/)).toBeNull();
  });

  describe('Regression Tests', () => {
    // The card frame used to be pinned to the quick-add form's height. With the
    // form never measured (the app opened onto a pending notification, or the
    // quick-add panel is hidden) that fell to the 260dp floor, shorter than the
    // card's own content, and the category chips were cut off at the bottom.
    it('sizes the card to its content instead of pinning a height', async () => {
      const { getByTestId } = await renderStack({ quickAddHeight: 0 });
      const card = StyleSheet.flatten(getByTestId('notification-binding-card').props.style);

      expect(card.height).toBeUndefined();
      expect(card.minHeight).toBe(MIN_CARD_HEIGHT);
      expect(card.maxHeight).toBeGreaterThanOrEqual(MIN_CARD_HEIGHT);
    });

    // `flex: 1` is a zero flex basis: the body would only ever get the space the
    // minHeight left over, clipping whatever content went past it.
    it('lets the card body grow from its content rather than a zero basis', async () => {
      const { getByTestId } = await renderStack({ quickAddHeight: 0 });
      const body = StyleSheet.flatten(getByTestId('binding-card-body').props.style);

      expect(body.flex).toBeUndefined();
      expect(body.flexBasis).toBeUndefined();
      expect(body.flexGrow).toBe(1);
      expect(body.flexShrink).toBe(1);
    });

    // An absolutely positioned front card contributes no height, which is what
    // forced the host to pin one. In flow, the card's content sizes the deck.
    it('lays the front card out in flow so it gives the deck its height', async () => {
      const { getByTestId, toJSON } = await renderStack({
        suggestions: makeSuggestions(3),
        choices: { p1: { accountId: 1, categoryId: 'c1' } },
      });
      const front = StyleSheet.flatten(getByTestId('notification-binding-front').props.style);
      const root = StyleSheet.flatten(toJSON().props.style);

      expect(front.position).toBeUndefined();
      expect(front.height).toBeUndefined();
      expect(root.position).toBeUndefined();
      expect(root.height).toBeUndefined();
      expect(root.paddingTop).toBe(deckPeekAllowance(3));
    });

    // Behind cards follow the front card's height by being anchored to both
    // edges: each layer sits one peek higher than the one in front of it.
    it('anchors the cards behind to the front card instead of a fixed height', async () => {
      const { getAllByTestId } = await renderStack({
        suggestions: makeSuggestions(3),
        choices: { p1: { accountId: 1, categoryId: 'c1' } },
      });
      // Rendered deepest first.
      const peeks = getAllByTestId('notification-binding-peek', { includeHiddenElements: true })
        .map((peek) => StyleSheet.flatten(peek.props.style));

      expect(peeks.map((p) => p.height)).toEqual([undefined, undefined]);
      expect(peeks.map((p) => [p.top, p.bottom])).toEqual([
        [0, 2 * PEEK_OFFSET],
        [PEEK_OFFSET, PEEK_OFFSET],
      ]);
    });

    // An income notification arrives with nothing bound, so the selected-category
    // row is absent — and that row used to be the only thing spacing the category
    // grid off the account picker, leaving income chips flush against it.
    it('keeps the category grid spaced off the account picker with no category bound', async () => {
      const { getByTestId } = await renderStack({
        suggestions: [INCOME],
        choices: { p3: { accountId: 1, categoryId: null, toAccountId: null, labelOverride: '' } },
      });
      const section = StyleSheet.flatten(getByTestId('binding-card-category-section').props.style);

      expect(section.marginTop).toBeGreaterThan(0);
      // The income shortcuts still render inside that section.
      expect(getByTestId('category-grid-c2')).toBeTruthy();
    });

    // The spacing lives on the section alone; a margin back on the selected row
    // would stack on top of it and push the bound case further down than the
    // unbound one — the asymmetry this fix removed.
    it('leaves the vertical spacing to the section when a category is bound', async () => {
      const { getByTestId } = await renderStack({
        choices: { p1: { accountId: 1, categoryId: 'c1', toAccountId: null, labelOverride: '' } },
      });
      const section = StyleSheet.flatten(getByTestId('binding-card-category-section').props.style);
      const row = StyleSheet.flatten(getByTestId('binding-card-selected-category').props.style);

      expect(section.marginTop).toBeGreaterThan(0);
      expect(row.marginTop).toBeUndefined();
      expect(row.marginBottom).toBeUndefined();
    });
  });
});
