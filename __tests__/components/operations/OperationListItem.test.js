/**
 * OperationListItem Component Tests
 *
 * Tests for the OperationListItem component which displays a single
 * financial operation (expense, income, or transfer) in a list with
 * optional suggestion chips for labeling descriptions.
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import OperationListItem from '../../../app/components/operations/OperationListItem';

const mockColors = {
  text: '#fff',
  mutedText: '#888',
  border: '#333',
  primary: '#4C9EFF',
  surface: '#1e1e1e',
  altRow: '#222',
  expense: '#ff6b6b',
  income: '#4caf50',
  transfer: '#aaa',
};

const baseOperation = {
  id: '1',
  type: 'expense',
  amount: '12.00',
  accountId: 'acc1',
  categoryId: 'cat1',
  date: '2026-04-30',
  description: null,
};

const baseProps = {
  operation: baseOperation,
  colors: mockColors,
  t: (key) => key,
  categories: [{ id: 'cat1', name: 'Transport', icon: 'bus', parentId: null }],
  getCategoryInfo: () => ({ name: 'Transport', icon: 'bus' }),
  getAccountName: () => 'Checking',
  formatCurrency: (_, amount) => `$${amount}`,
  isLast: false,
  onEdit: jest.fn(),
};

describe('OperationListItem', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('Category hint strip', () => {
    const hintProps = {
      ...baseProps,
      categories: [
        { id: 'cat1', name: 'Groceries', icon: 'cart', parentId: null },
        { id: 'cat2', name: 'Restaurants', icon: 'silverware', parentId: null },
        { id: 'cat3', name: 'Fast food', icon: 'hamburger', parentId: null },
      ],
      t: (key) => ({ category_hint_apply: 'Move to {name}' }[key] || key),
    };

    it('shows no strip without a hint', async () => {
      const { queryByTestId } = await render(<OperationListItem {...hintProps} />);

      expect(queryByTestId('category-hint-1')).toBeNull();
    });

    it('offers each alternative by name, after a lead-in', async () => {
      const { getByTestId, getByText, getByLabelText } = await render(
        <OperationListItem {...hintProps} categoryHint={['cat2', 'cat3']} />,
      );

      expect(getByTestId('category-hint-1')).toBeTruthy();
      expect(getByText('category_hint_lead')).toBeTruthy();
      expect(getByText('Restaurants')).toBeTruthy();
      expect(getByText('Fast food')).toBeTruthy();
      expect(getByLabelText('Move to Restaurants')).toBeTruthy();
    });

    it('moves the operation to the tapped alternative', async () => {
      const onApplyCategoryHint = jest.fn();
      const { getByTestId } = await render(
        <OperationListItem {...hintProps} categoryHint={['cat2', 'cat3']} onApplyCategoryHint={onApplyCategoryHint} />,
      );

      await fireEvent.press(getByTestId('category-hint-apply-cat3'));

      expect(onApplyCategoryHint).toHaveBeenCalledWith('1', 'cat3');
    });

    it('keeps the category on ✕', async () => {
      const onDismissCategoryHint = jest.fn();
      const { getByLabelText } = await render(
        <OperationListItem {...hintProps} categoryHint={['cat2']} onDismissCategoryHint={onDismissCategoryHint} />,
      );

      await fireEvent.press(getByLabelText('category_hint_keep'));

      expect(onDismissCategoryHint).toHaveBeenCalledWith('1');
    });
  });

  describe('Default-category offer strip', () => {
    const offerProps = {
      ...baseProps,
      operation: { ...baseProps.operation, categoryId: 'cat2' },
      categories: [
        { id: 'cat1', name: 'Groceries', icon: 'cart', parentId: null },
        { id: 'cat2', name: 'Restaurants', icon: 'silverware', parentId: null },
      ],
      t: (key) => ({
        category_default_offer_lead: 'Always book as {name}?',
        category_default_offer_accept: 'Make default',
        category_default_offer_apply: "Make {name} this shop's default category",
      }[key] || key),
    };

    it('asks whether to make the category the shop\'s default', async () => {
      const { getByTestId, getByText, getByLabelText, queryByTestId } = await render(
        <OperationListItem {...offerProps} defaultOffer="cat2" />,
      );

      expect(getByTestId('category-default-offer-1')).toBeTruthy();
      expect(getByText('Always book as Restaurants?')).toBeTruthy();
      expect(getByText('Make default')).toBeTruthy();
      expect(getByLabelText("Make Restaurants this shop's default category")).toBeTruthy();
      expect(queryByTestId('category-hint-1')).toBeNull();
    });

    it('answers the offer from its button and from ✕', async () => {
      const onAcceptDefaultOffer = jest.fn();
      const onDeclineDefaultOffer = jest.fn();
      const { getByTestId, getByLabelText } = await render(
        <OperationListItem
          {...offerProps}
          defaultOffer="cat2"
          onAcceptDefaultOffer={onAcceptDefaultOffer}
          onDeclineDefaultOffer={onDeclineDefaultOffer}
        />,
      );

      await fireEvent.press(getByTestId('category-default-offer-accept-1'));
      expect(onAcceptDefaultOffer).toHaveBeenCalledWith('1');

      await fireEvent.press(getByLabelText('category_default_offer_keep'));
      expect(onDeclineDefaultOffer).toHaveBeenCalledWith('1');
      expect(onAcceptDefaultOffer).toHaveBeenCalledTimes(1);
    });

    it('shows a hint rather than an offer when given both', async () => {
      const { getByTestId, queryByTestId } = await render(
        <OperationListItem {...offerProps} categoryHint={['cat1']} defaultOffer="cat2" />,
      );

      expect(getByTestId('category-hint-1')).toBeTruthy();
      expect(queryByTestId('category-default-offer-1')).toBeNull();
    });
  });

  describe('Suggestion Row Rendering', () => {
    it('renders without suggestion row when suggestionChips is not provided', async () => {
      const { queryByLabelText } = await render(<OperationListItem {...baseProps} />);
      expect(queryByLabelText('dismiss_suggestion')).toBeNull();
    });

    it('renders without suggestion row when suggestionChips is null', async () => {
      const { queryByLabelText } = await render(
        <OperationListItem {...baseProps} suggestionChips={null} />,
      );
      expect(queryByLabelText('dismiss_suggestion')).toBeNull();
    });

    it('renders without suggestion row when suggestionChips is empty array', async () => {
      const { queryByLabelText } = await render(
        <OperationListItem {...baseProps} suggestionChips={[]} />,
      );
      expect(queryByLabelText('dismiss_suggestion')).toBeNull();
    });

    it('renders suggestion row with chips when suggestionChips is provided', async () => {
      const { getByText, getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Monthly pass', 'Bus fare']}
          onApplySuggestion={jest.fn()}
          onDismissSuggestion={jest.fn()}
        />,
      );
      expect(getByLabelText('dismiss_suggestion')).toBeTruthy();
      expect(getByText('Monthly pass')).toBeTruthy();
      expect(getByText('Bus fare')).toBeTruthy();
    });
  });

  describe('Suggestion Interactions', () => {
    it('calls onApplySuggestion with chip text when chip is pressed', async () => {
      const onApplySuggestion = jest.fn();
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Monthly pass']}
          onApplySuggestion={onApplySuggestion}
          onDismissSuggestion={jest.fn()}
        />,
      );
      await fireEvent.press(getByText('Monthly pass'));
      expect(onApplySuggestion).toHaveBeenCalledWith('Monthly pass');
    });

    it('calls onDismissSuggestion when ✕ is pressed', async () => {
      const onDismissSuggestion = jest.fn();
      const { getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Monthly pass']}
          onApplySuggestion={jest.fn()}
          onDismissSuggestion={onDismissSuggestion}
        />,
      );
      await fireEvent.press(getByLabelText('dismiss_suggestion'));
      expect(onDismissSuggestion).toHaveBeenCalledTimes(1);
    });

    it('handles multiple chip presses independently', async () => {
      const onApplySuggestion = jest.fn();
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Monthly pass', 'Bus fare', 'Subscription']}
          onApplySuggestion={onApplySuggestion}
          onDismissSuggestion={jest.fn()}
        />,
      );
      await fireEvent.press(getByText('Monthly pass'));
      await fireEvent.press(getByText('Bus fare'));
      await fireEvent.press(getByText('Subscription'));

      expect(onApplySuggestion).toHaveBeenNthCalledWith(1, 'Monthly pass');
      expect(onApplySuggestion).toHaveBeenNthCalledWith(2, 'Bus fare');
      expect(onApplySuggestion).toHaveBeenNthCalledWith(3, 'Subscription');
      expect(onApplySuggestion).toHaveBeenCalledTimes(3);
    });
  });

  describe('Day label', () => {
    it('leads the subtitle and is read out where the row has no day header', async () => {
      const { getByText, getByLabelText } = await render(<OperationListItem {...baseProps} dateLabel="Tomorrow" />);

      expect(getByText('Tomorrow · Checking')).toBeTruthy();
      expect(getByLabelText('expense_label, Transport, $12.00, Tomorrow')).toBeTruthy();
    });

    it('is absent by default', async () => {
      const { getByText } = await render(<OperationListItem {...baseProps} />);

      expect(getByText('Checking')).toBeTruthy();
    });
  });

  describe('Row separator', () => {
    it('is drawn in the quieter divider colour when the theme has one', async () => {
      const { getByTestId } = await render(
        <OperationListItem {...baseProps} colors={{ ...mockColors, divider: '#262626' }} />,
      );

      expect(StyleSheet.flatten(getByTestId('op-row-separator').props.style).backgroundColor)
        .toBe('#262626');
    });

    it('falls back to the border colour without one', async () => {
      const { getByTestId } = await render(<OperationListItem {...baseProps} />);

      expect(StyleSheet.flatten(getByTestId('op-row-separator').props.style).backgroundColor)
        .toBe(mockColors.border);
    });

    it('starts where the text starts, not at the card edge', async () => {
      const { getByTestId } = await render(<OperationListItem {...baseProps} />);

      expect(StyleSheet.flatten(getByTestId('op-row-separator').props.style).marginLeft)
        .toBeGreaterThan(0);
    });

    it('is not drawn under the last row of a day', async () => {
      const { queryByTestId } = await render(<OperationListItem {...baseProps} isLast />);

      expect(queryByTestId('op-row-separator')).toBeNull();
    });
  });

  describe('List Item Rendering', () => {
    it('renders the category as the title, the account and the label under it', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            description: 'Bus ticket',
          }}
        />,
      );
      expect(getByText('Transport')).toBeTruthy();
      expect(getByText('Checking · Bus ticket')).toBeTruthy();
    });

    it('shows the account alone when there are no labels', async () => {
      const { getByText } = await render(<OperationListItem {...baseProps} />);

      expect(getByText('Checking')).toBeTruthy();
    });

    // OperationsList computes scroll offsets from a fixed row height.
    it('keeps the title and the subtitle to one line each', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, description: 'a | b | c | d | e | f | g | h' }}
        />,
      );

      expect(getByText('Transport').props.numberOfLines).toBe(1);
      expect(getByText('Checking · a, b, c, d, e, f, g, h').props.numberOfLines).toBe(1);
    });

    it('renders multiple labels parsed from the delimited description', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            description: 'work | food | lunch',
          }}
        />,
      );
      expect(getByText('Checking · work, food, lunch')).toBeTruthy();
    });

    it('hides imported system metadata labels in the list', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            description: '[MoneyOK] | Account: Cash | groceries | Category: Food | Category group: Expenses | Date: 2025.11.03 | Amount: 1172300 AMD',
          }}
        />,
      );
      // Ordinary labels and the [MoneyOK] marker remain, the imported metadata does not.
      expect(getByText('Checking · [MoneyOK], groceries')).toBeTruthy();
    });

    it('shows Note: labels with the prefix stripped', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            description: 'Note: За очки | groceries',
          }}
        />,
      );
      expect(getByText('Checking · За очки, groceries')).toBeTruthy();
    });

    it('renders amount with correct color for expense', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'expense',
          }}
        />,
      );
      const amount = getByText('$12.00');
      expect(amount.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ color: mockColors.expense }),
        ]),
      );
    });

    it('renders amount with correct color for income', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'income',
          }}
        />,
      );
      const amount = getByText('$12.00');
      expect(amount.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ color: mockColors.income }),
        ]),
      );
    });
  });

  describe('Accessibility', () => {
    it('has button accessibility role', async () => {
      const { getByRole } = await render(<OperationListItem {...baseProps} />);
      expect(getByRole('button')).toBeTruthy();
    });

    it('has accessibility label with type, title, and amount', async () => {
      const { getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            description: 'Coffee',
            type: 'expense',
          }}
        />,
      );
      // Exact format depends on translation keys, but should contain key info.
      // Labels are appended after the amount in the a11y label.
      expect(getByLabelText(/12\.00.*Coffee/)).toBeTruthy();
    });

    it('has accessibility hint', async () => {
      const { getByA11yHint } = await render(
        <OperationListItem {...baseProps} />,
      );
      expect(
        getByA11yHint('operation_row_hint'),
      ).toBeTruthy();
    });
  });

  describe('Long press', () => {
    it('forwards the operation on long press without throwing', async () => {
      // The row measures itself against the overlay host before reporting layout to
      // the caller; that native call is a no-op in the test renderer (it never
      // invokes its callback), so the (operation, layout) payload can't be observed
      // here. We assert the wiring holds — long-press runs the handler without
      // throwing.
      const onLongPress = jest.fn();
      const { getByTestId } = await render(
        <OperationListItem {...baseProps} testID="op-row" onLongPress={onLongPress} />,
      );
      expect(() => fireEvent(getByTestId('op-row'), 'longPress')).not.toThrow();
    });

    it('reports a null layout when there is no overlay host to measure against', async () => {
      // Rendered outside OverlayHostProvider (as here), there is no shared ancestor
      // to resolve coordinates in. The menu must still open — just centred rather
      // than anchored — instead of silently swallowing the long press.
      const onLongPress = jest.fn();
      const { getByTestId } = await render(
        <OperationListItem {...baseProps} testID="op-row" onLongPress={onLongPress} />,
      );
      fireEvent(getByTestId('op-row'), 'longPress');
      expect(onLongPress).toHaveBeenCalledWith(baseProps.operation, null);
    });

    it('does not throw when onLongPress is omitted', async () => {
      const { getByTestId } = await render(
        <OperationListItem {...baseProps} testID="op-row" />,
      );
      expect(() => fireEvent(getByTestId('op-row'), 'longPress')).not.toThrow();
    });
  });

  describe('PropTypes Defaults', () => {
    it('accepts default onApplySuggestion when not provided', async () => {
      // Should accept undefined onApplySuggestion and use default
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Test chip']}
          onApplySuggestion={undefined}
          onDismissSuggestion={jest.fn()}
        />,
      );
      expect(getByText('Test chip')).toBeTruthy();
    });

    it('accepts default onDismissSuggestion when not provided', async () => {
      // Should accept undefined onDismissSuggestion and use default
      const { getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          suggestionChips={['Test chip']}
          onApplySuggestion={jest.fn()}
          onDismissSuggestion={undefined}
        />,
      );
      expect(getByLabelText('dismiss_suggestion')).toBeTruthy();
    });
  });

  describe('Foreign Currency Operations', () => {
    it('renders foreign currency amount for foreign currency expense', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'expense',
            amount: '54.00',
            sourceCurrency: 'EUR',
            destinationCurrency: 'USD',
            exchangeRate: '1.08',
            destinationAmount: '50.00',
          }}
          formatCurrency={(_, amount) => `$${amount}`}
        />,
      );
      // Should show the foreign amount in parentheses
      expect(getByText(/€50\.00/)).toBeTruthy();
    });

    it('renders foreign currency amount for foreign currency income', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'income',
            amount: '54.00',
            sourceCurrency: 'EUR',
            destinationCurrency: 'USD',
            exchangeRate: '1.08',
            destinationAmount: '50.00',
          }}
          formatCurrency={(_, amount) => `$${amount}`}
        />,
      );
      expect(getByText(/€50\.00/)).toBeTruthy();
    });

    it('does NOT render foreign amount for regular same-currency expense', async () => {
      const { queryByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'expense',
            amount: '50.00',
          }}
          formatCurrency={(_, amount) => `$${amount}`}
        />,
      );
      // No foreign amount line
      expect(queryByText(/€/)).toBeNull();
    });

    it('does NOT render foreign amount for transfer even with exchange metadata', async () => {
      const { queryByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            sourceCurrency: 'EUR',
            destinationCurrency: 'USD',
            exchangeRate: '1.08',
            destinationAmount: '50.00',
          }}
          formatCurrency={(id, amount) => (id === 'acc2' ? `$${amount}` : `€${amount}`)}
        />,
      );
      // Transfer shows → destination, not the foreign-currency line
      expect(queryByText(/€50\.00/)).toBeNull();
    });

    it('uses currency code as fallback when symbol not in currencies.json', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'expense',
            amount: '100.00',
            sourceCurrency: 'XYZ',
            destinationCurrency: 'USD',
            exchangeRate: '2.00',
            destinationAmount: '50.00',
          }}
          formatCurrency={(_, amount) => `$${amount}`}
        />,
      );
      expect(getByText(/XYZ50\.00/)).toBeTruthy();
    });
  });

  describe('Transfer Operations', () => {
    it('renders transfer icon and type label', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
          }}
          getAccountName={(id) => (id === 'acc1' ? 'Checking' : 'Savings')}
        />,
      );
      expect(getByText('transfer')).toBeTruthy();
      expect(getByText('Checking arrow-right-thick Savings')).toBeTruthy();
    });

    it('renders destination amount for multi-currency transfer', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            exchangeRate: 1.1,
            destinationAmount: '13.20',
          }}
          formatCurrency={(id, amount) => {
            if (id === 'acc1') return `$${amount}`;
            return `€${amount}`;
          }}
        />,
      );
      expect(getByText('$12.00 arrow-right-thick €13.20')).toBeTruthy();
    });

    it('tints a multi-currency transfer like expense → income, landed amount larger', async () => {
      const { getByTestId } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            exchangeRate: 1.1,
            destinationAmount: '13.20',
          }}
          formatCurrency={(id, amount) => (id === 'acc1' ? `$${amount}` : `€${amount}`)}
        />,
      );
      const source = getByTestId('op-transfer-source-amount');
      const destination = getByTestId('op-transfer-destination-amount');
      const sourceStyle = StyleSheet.flatten(source.props.style);
      const destinationStyle = StyleSheet.flatten(destination.props.style);
      const rowStyle = StyleSheet.flatten(destination.parent.props.style);

      expect(source).toHaveTextContent('$12.00');
      expect(destination).toHaveTextContent('€13.20');
      expect(sourceStyle.color).toBe(mockColors.expense);
      expect(destinationStyle.color).toBe(mockColors.income);
      // The destination inherits the row's full amount size; the source is smaller.
      expect(destinationStyle.fontSize).toBeUndefined();
      expect(sourceStyle.fontSize).toBeLessThan(rowStyle.fontSize);
    });

    it('announces both sides of a multi-currency transfer', async () => {
      const { getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            exchangeRate: 1.1,
            destinationAmount: '13.20',
          }}
          formatCurrency={(id, amount) => (id === 'acc1' ? `$${amount}` : `€${amount}`)}
        />,
      );
      expect(getByLabelText('transfer_label, transfer, $12.00 → €13.20')).toBeTruthy();
    });

    it('keeps a same-currency transfer amount in the transfer colour', async () => {
      const { getByText, queryByTestId } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, type: 'transfer', toAccountId: 'acc2' }}
        />,
      );
      expect(queryByTestId('op-transfer-source-amount')).toBeNull();
      expect(StyleSheet.flatten(getByText('$12.00').props.style).color).toBe(mockColors.transfer);
    });

    it('shows the labels of a transfer after its accounts', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, type: 'transfer', toAccountId: 'acc2', description: 'rent' }}
          getAccountName={(id) => (id === 'acc1' ? 'Checking' : 'Savings')}
        />,
      );
      expect(getByText('Checking arrow-right-thick Savings · rent')).toBeTruthy();
    });

    // Roboto has no "→": Android drew it from a fallback font, below the letters.
    it('draws the arrows as icons that scale with the text', async () => {
      const { getAllByTestId, queryByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            exchangeRate: 1.1,
            destinationAmount: '13.20',
          }}
        />,
      );
      expect(queryByText(/→/)).toBeNull();
      const arrows = getAllByTestId('icon-arrow-right-thick');
      expect(arrows).toHaveLength(2);
      arrows.forEach((arrow) => {
        expect(arrow.props.allowFontScaling).toBe(true);
        expect(arrow.props.color).toBe(mockColors.mutedText);
      });
    });

    it('does not repeat the parent category', async () => {
      const categoriesWithParent = [
        { id: 'parent1', name: 'Food', icon: 'food', parentId: null },
        { id: 'cat2', name: 'Groceries', icon: 'cart', parentId: 'parent1' },
      ];
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, categoryId: 'cat2', description: 'Weekly shop' }}
          categories={categoriesWithParent}
          getCategoryInfo={() => ({ name: 'Groceries', icon: 'cart' })}
        />,
      );
      expect(getByText('Groceries')).toBeTruthy();
      expect(getByText('Checking · Weekly shop')).toBeTruthy();
    });
  });

  describe('Pending (in-flight) operation', () => {
    it('does not open the editor while the write is still in flight', async () => {
      const onEdit = jest.fn();
      const { getByTestId } = await render(
        <OperationListItem
          {...baseProps}
          testID="pending-row"
          operation={{ ...baseOperation, _pending: true }}
          onEdit={onEdit}
        />,
      );
      await fireEvent.press(getByTestId('pending-row'));
      // A placeholder row carries a temp id with no DB row behind it; tapping it
      // must not open an editor.
      expect(onEdit).not.toHaveBeenCalled();
    });

    it('opens the editor once the operation is settled (not pending)', async () => {
      const onEdit = jest.fn();
      const operation = { ...baseOperation };
      const { getByTestId } = await render(
        <OperationListItem {...baseProps} testID="settled-row" operation={operation} onEdit={onEdit} />,
      );
      await fireEvent.press(getByTestId('settled-row'));
      // The row binds its own operation to the stable onEdit handler (#1339),
      // so the pressed operation is forwarded to the caller.
      expect(onEdit).toHaveBeenCalledTimes(1);
      expect(onEdit).toHaveBeenCalledWith(operation);
    });
  });

  describe('Hidden from charts', () => {
    it('marks a row whose operation is hidden from the charts', async () => {
      const { getByTestId } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, excludeFromCharts: true }}
        />,
      );
      expect(getByTestId('op-hidden-from-charts')).toBeTruthy();
    });

    it('shows no marker for an ordinary operation', async () => {
      const { queryByTestId } = await render(<OperationListItem {...baseProps} />);
      expect(queryByTestId('op-hidden-from-charts')).toBeNull();
    });

    it('announces the hidden state to screen readers', async () => {
      const { getByLabelText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{ ...baseOperation, excludeFromCharts: true }}
        />,
      );
      expect(getByLabelText(/hidden_from_charts/)).toBeTruthy();
    });
  });

  describe('Made from a bank notification', () => {
    const show = (extra) => render(<OperationListItem {...baseProps} operation={{ ...baseOperation, ...extra }} />);

    it.each([
      ['a filled bolt when Penny booked it on its own', 'automatic', 'lightning-bolt', 'added_automatically'],
      ['a hollow bolt when the user confirmed it', 'confirmed', 'lightning-bolt-outline', 'from_bank_notification'],
    ])('has %s, and says so to a screen reader', async (_name, fromNotification, glyph, words) => {
      const { getByTestId, getByLabelText } = await show({ fromNotification });
      expect(getByTestId('op-from-notification').props).toMatchObject({ name: glyph, color: mockColors.primary });
      expect(getByLabelText(`expense_label, Transport, $12.00, ${words}`)).toBeTruthy();
    });

    it('has the bolt right after the title, which is cut to leave room for it', async () => {
      const { getByText } = await show({ fromNotification: 'automatic', excludeFromCharts: true });
      const title = getByText('Transport');
      expect(title.parent.children.map(({ props }) => props.testID)).toEqual([
        undefined, 'op-from-notification', 'op-hidden-from-charts',
      ]);
      expect(title.props.numberOfLines).toBe(1);
      expect(StyleSheet.flatten(title.props.style).flexShrink).toBe(1);
    });

    it('leaves an operation typed by hand as it is', async () => {
      const { queryByTestId, queryByLabelText } = await render(<OperationListItem {...baseProps} />);
      expect(queryByTestId('op-from-notification')).toBeNull();
      expect(queryByLabelText(/from_bank_notification|added_automatically/)).toBeNull();
    });

    it('does not wait for the save: the row looks the same before and after it', async () => {
      const { getByTestId } = await show({ fromNotification: 'confirmed', _pending: true });
      expect(getByTestId('op-from-notification')).toBeTruthy();
    });
  });

  describe('Tabular numerals', () => {
    const tabular = ['tabular-nums'];

    it('uses tabular numerals for the row amount', async () => {
      const { getByText } = await render(<OperationListItem {...baseProps} />);
      expect(StyleSheet.flatten(getByText('$12.00').props.style).fontVariant).toEqual(tabular);
    });

    it('uses tabular numerals for the foreign amount line', async () => {
      const { getByText } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            amount: '54.00',
            sourceCurrency: 'EUR',
            destinationCurrency: 'USD',
            exchangeRate: '1.08',
            destinationAmount: '50.00',
          }}
        />,
      );
      expect(StyleSheet.flatten(getByText(/€50\.00/).props.style).fontVariant).toEqual(tabular);
    });

    it('uses tabular numerals for both figures of a multi-currency transfer', async () => {
      const { getByTestId } = await render(
        <OperationListItem
          {...baseProps}
          operation={{
            ...baseOperation,
            type: 'transfer',
            toAccountId: 'acc2',
            exchangeRate: 1.1,
            destinationAmount: '13.20',
          }}
          formatCurrency={(id, amount) => (id === 'acc1' ? `$${amount}` : `€${amount}`)}
        />,
      );
      const source = getByTestId('op-transfer-source-amount');
      const destination = getByTestId('op-transfer-destination-amount');
      expect(StyleSheet.flatten(source.props.style).fontVariant).toEqual(tabular);
      // The destination figure inherits the variant from the enclosing amount Text.
      expect(StyleSheet.flatten(destination.parent.props.style).fontVariant).toEqual(tabular);
    });
  });
});
