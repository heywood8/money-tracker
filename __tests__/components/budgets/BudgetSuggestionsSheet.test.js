/* eslint-disable react/prop-types */
import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import BudgetSuggestionsSheet from '../../../app/components/budgets/BudgetSuggestionsSheet';
import BudgetSuggestionsCard from '../../../app/components/budgets/BudgetSuggestionsCard';

const mockColors = {
  text: '#000', mutedText: '#666', border: '#ccc', primary: '#00f', primaryFill: '#00f', onPrimaryFill: '#fff',
  surface: '#fff', card: '#fff', warning: '#c70', income: '#4a4', overspend: '#c22', delete: '#c22',
};
jest.mock('../../../app/contexts/ThemeColorsContext', () => ({ useThemeColors: () => ({ colors: mockColors }) }));
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({
    t: (key) => ({
      budget_suggestions_apply: 'Apply: {count}',
      budget_months_over: 'over {count}/{total}',
    }[key] || key),
    language: 'en',
  }),
}));
const mockAskToDiscard = jest.fn();
jest.mock('../../../app/hooks/useDiscardDialog', () => () => mockAskToDiscard);
let mockShell;
jest.mock('../../../app/components/ModalShell', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  return function MockShell(props) {
    mockShell = props;
    if (!props.visible) return null;
    return (
      <View>
        <Text>{props.subtitle}</Text>
        {props.children}
        <Pressable testID={props.saveTestID} onPress={props.onSave} disabled={props.saveDisabled}>
          <Text testID="save-label">{props.saveLabel}</Text>
        </Pressable>
      </View>
    );
  };
});

const months = [1, 2, 3, 4, 5, 6].map(m => ({ month: `2026-0${m}`, amount: 150, estimated: m === 6 }));
const line = (id, amount, extra = {}) => ({ id, label: id, kind: 'expense', amount, currency: 'USD', groupId: null, ...extra });
const LINES = [line('pay', '1000', { kind: 'income' }), line('bills', '100'), line('taxi', '80'), line('gym', '50'), line('rent', '300')];
const suggestion = (index, direction, amount) => ({
  direction, amount, currency: 'USD', monthsOff: 4, monthsSeen: 6, months, line: LINES[index],
});
const SUGGESTIONS = [suggestion(1, 'raise', '150'), suggestion(2, 'lower', '40'), suggestion(3, 'remove', null)];
const DATA = {
  targetMonth: '2026-07', copyFrom: null, planCurrency: null, lines: LINES, groups: [], suggestions: SUGGESTIONS,
};

const onApply = jest.fn();
const renderSheet = (data = DATA) => render(
  <BudgetSuggestionsSheet
    visible
    data={data}
    currency="USD"
    lineName={(l) => l.label}
    onApply={onApply}
    onClose={jest.fn()}
  />,
);
const press = (screen, id) => act(async () => { fireEvent.press(screen.getByTestId(id)); });
const isChecked = (screen, id) => screen.getByTestId(`budget-suggestion-toggle-${id}`).props.accessibilityState.checked;
const textOf = (node) => (typeof node === 'string' ? node : (node.children || []).map(textOf).join(''));
const shown = (screen, id) => textOf(screen.getByTestId(id));

beforeEach(() => jest.clearAllMocks());

describe('BudgetSuggestionsSheet', () => {
  it('lists what is raised, lowered and removed apart, each with its change', async () => {
    const screen = await renderSheet();
    expect(shown(screen, 'budget-suggestions-raise')).toContain('budget_raise_limit');
    expect(shown(screen, 'budget-suggestions-raise')).toContain('over 4/6');
    expect(shown(screen, 'budget-suggestion-mark-bills')).toContain('+50%');
    expect(shown(screen, 'budget-suggestion-after-bills')).toBe('$150.00');
    expect(shown(screen, 'budget-suggestions-lower')).toContain('budget_lower_limit');
    expect(shown(screen, 'budget-suggestion-mark-taxi')).toContain('−50%');
    expect(shown(screen, 'budget-suggestions-remove')).toContain('budget_remove_unused');
  });

  it('starts with raises and cuts ticked and removals not', async () => {
    const screen = await renderSheet();
    expect(['bills', 'taxi', 'gym'].map(id => isChecked(screen, id))).toEqual([true, true, false]);
    await press(screen, 'budget-suggestions-save');
    expect(onApply).toHaveBeenCalledWith({
      changes: [{ lineId: 'bills', amount: '150' }, { lineId: 'taxi', amount: '40' }],
      rejected: [SUGGESTIONS[2]],
    });
  });

  it('takes everything', async () => {
    const screen = await renderSheet();
    await press(screen, 'budget-suggestions-all');
    expect(shown(screen, 'save-label')).toBe('Apply: 3');
    await press(screen, 'budget-suggestions-save');
    expect(onApply).toHaveBeenCalledWith({
      changes: [{ lineId: 'bills', amount: '150' }, { lineId: 'taxi', amount: '40' }, { lineId: 'gym', amount: null }],
      rejected: [],
    });
  });

  it('turns everything down but one', async () => {
    const screen = await renderSheet();
    await press(screen, 'budget-suggestions-none');
    await press(screen, 'budget-suggestion-toggle-taxi');
    await press(screen, 'budget-suggestions-save');
    expect(onApply).toHaveBeenCalledWith({
      changes: [{ lineId: 'taxi', amount: '40' }],
      rejected: [SUGGESTIONS[0], SUGGESTIONS[2]],
    });
  });

  it('can keep every budget as it is', async () => {
    const screen = await renderSheet();
    await press(screen, 'budget-suggestions-none');
    expect(shown(screen, 'save-label')).toBe('budget_keep_as_is');
    await press(screen, 'budget-suggestions-save');
    expect(onApply).toHaveBeenCalledWith({ changes: [], rejected: SUGGESTIONS });
  });

  it('follows the choice in the totals', async () => {
    const screen = await renderSheet();
    // 530 allocated: bills +50, taxi −40.
    expect(shown(screen, 'budget-suggestions-allocated-total')).toBe('$530.00 → $540.00');
    expect(shown(screen, 'budget-suggestions-remainder-total')).toBe('$470.00 → $460.00');
    await press(screen, 'budget-suggestion-toggle-gym');
    expect(shown(screen, 'budget-suggestions-allocated-total')).toBe('$530.00 → $490.00');
    await press(screen, 'budget-suggestions-none');
    expect(shown(screen, 'budget-suggestions-allocated-total')).toBe('$530.00');
  });

  describe('typing another amount', () => {
    const type = async (screen, id, text) => {
      await press(screen, `budget-suggestion-edit-${id}`);
      await act(async () => { fireEvent.changeText(screen.getByTestId(`budget-suggestion-amount-${id}`), text); });
    };

    it('takes the typed amount, ticks the row and shows which way it goes now', async () => {
      const screen = await renderSheet();
      await press(screen, 'budget-suggestions-none');
      await type(screen, 'taxi', '100');
      expect(isChecked(screen, 'taxi')).toBe(true);
      expect(shown(screen, 'budget-suggestion-mark-taxi')).toContain('+25%');
      await press(screen, 'budget-suggestions-save');
      expect(onApply).toHaveBeenCalledWith({
        changes: [{ lineId: 'taxi', amount: '100' }],
        // Taxi too: the amount taken is not the one suggested.
        rejected: SUGGESTIONS,
      });
    });

    it('cannot be saved without a usable amount, unless the row is unticked', async () => {
      const screen = await renderSheet();
      await type(screen, 'taxi', '');
      expect(mockShell.saveDisabled).toBe(true);
      await press(screen, 'budget-suggestion-toggle-taxi');
      expect(mockShell.saveDisabled).toBe(false);
    });

    it('asks before closing over it', async () => {
      const screen = await renderSheet();
      const leave = jest.fn();
      expect(mockShell.confirmDismiss(leave)).toBe(false);
      await type(screen, 'taxi', '70');
      expect(mockShell.confirmDismiss(leave)).toBe(true);
      expect(mockAskToDiscard).toHaveBeenCalledWith(leave);
    });
  });

  it('says that saving copies last month when it does', async () => {
    const screen = await renderSheet({ ...DATA, copyFrom: '2026-06' });
    expect(screen.getByTestId('budget-suggestions-copy-hint')).toBeTruthy();
    await press(screen, 'budget-suggestions-none');
    expect(shown(screen, 'save-label')).toBe('budget_suggestions_copy');
  });

  it('draws nothing before there is data', async () => {
    await render(<BudgetSuggestionsSheet currency="USD" lineName={(l) => l.label} onApply={onApply} onClose={jest.fn()} />);
    expect(mockShell.visible).toBe(false);
  });
});

describe('BudgetSuggestionsCard', () => {
  it('says how many budgets go each way, and opens', async () => {
    const onPress = jest.fn();
    const screen = await render(
      <BudgetSuggestionsCard
        suggestions={SUGGESTIONS.slice(0, 2)}
        targetMonth="2026-07"
        onPress={onPress}
        colors={mockColors}
        t={(key) => key}
        language="en"
      />,
    );
    expect(shown(screen, 'budget-suggestions-count-raise')).toContain('1');
    expect(shown(screen, 'budget-suggestions-count-lower')).toContain('1');
    expect(screen.queryByTestId('budget-suggestions-count-remove')).toBeNull();
    expect(screen.getByTestId('budget-suggestions-card').props.accessibilityLabel)
      .toBe('budget_suggestions, July 2026, budget_raise_limit: 1, budget_lower_limit: 1');
    await press(screen, 'budget-suggestions-card');
    expect(onPress).toHaveBeenCalled();
  });
});
