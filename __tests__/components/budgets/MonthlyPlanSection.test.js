// __tests__/components/budgets/MonthlyPlanSection.test.js
/* eslint-disable react/prop-types */
import React from 'react';
import { render, fireEvent, waitFor, within, act } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import { envelopeHue, envelopeTint } from '../../../app/styles/envelopePalette';
import * as overlayGeometry from '../../../app/utils/overlayGeometry';
import MonthlyPlanSection from '../../../app/components/budgets/MonthlyPlanSection';
import { OverlayHostProvider, OverlayOutlet } from '../../../app/contexts/OverlayHostContext';
import { appEvents, EVENTS } from '../../../app/services/eventEmitter';

const COLORS = {
  background: '#111318',
  surface: '#1a1d24',
  card: '#1a1d24',
  text: '#e8eaf0',
  mutedText: '#7a7f8e',
  border: '#252830',
  primary: '#4A90D9',
  danger: '#ff5555',
  delete: '#ff6b6b',
  selected: '#2a2e38',
  altRow: '#16191f',
  warning: '#F2A93B',
  overspend: '#FF6B6B',
  income: '#66aa66',
};

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: COLORS }),
}));

jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (k) => k }),
}));

const mockShowDialog = jest.fn();
jest.mock('../../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: mockShowDialog }),
}));

let mockPlans;
jest.mock('../../../app/contexts/BudgetPlansContext', () => ({
  useBudgetPlans: () => mockPlans,
}));

// Which envelopes are unfolded is UI state, kept in the app's preferences.
const mockGetJsonPreference = jest.fn(async () => null);
const mockSetJsonPreference = jest.fn(async () => {});
jest.mock('../../../app/services/PreferencesDB', () => ({
  PREF_KEYS: { BUDGET_EXPANDED_GROUPS: 'budget_expanded_groups' },
  getJsonPreference: (...args) => mockGetJsonPreference(...args),
  setJsonPreference: (...args) => mockSetJsonPreference(...args),
}));

// Budget suggestions have tests of their own; here, what the section does with them.
const mockLoadSuggestions = jest.fn(async () => ({ suggestions: [] }));
const mockSnoozeSuggestions = jest.fn(async () => {});
jest.mock('../../../app/services/BudgetSuggestions', () => ({
  loadBudgetSuggestions: (...args) => mockLoadSuggestions(...args),
  snoozeBudgetSuggestions: (...args) => mockSnoozeSuggestions(...args),
}));
let mockSuggestionTarget = null;
jest.mock('../../../app/utils/budgetSuggestions', () => ({
  suggestionTargetMonth: (month) => (typeof mockSuggestionTarget === 'function' ? mockSuggestionTarget(month) : mockSuggestionTarget),
}));
let mockSuggestionsSheet = null;
jest.mock('../../../app/components/budgets/BudgetSuggestionsSheet', () => function MockSuggestionsSheet(props) {
  mockSuggestionsSheet = props;
  return null;
});

// Stub the line editor modal: dedicated tests cover its internals. Here it just
// exposes buttons to drive the section's save/income handlers.
let capturedModalProps = null;
jest.mock('../../../app/components/budgets/BudgetPlanLineModal', () => {
  const React = require('react');
  const { View, Pressable, Text } = require('react-native');
  return function MockLineModal(props) {
    capturedModalProps = props;
    if (!props.visible) return null;
    return React.createElement(View, { testID: 'mock-line-modal' },
      React.createElement(Pressable, {
        testID: 'mock-save-line',
        onPress: () => props.onSaveLine({
          amount: '250', label: 'New', comment: null, kind: 'expense', categoryId: 'cat1', toAccountId: null, accountId: null, isRecurring: false, currency: null,
        }),
      }, React.createElement(Text, {}, 'save')),
      React.createElement(Pressable, {
        testID: 'mock-save-recurring-line',
        onPress: () => props.onSaveLine({
          amount: '65000', label: 'Rent', comment: null, kind: 'expense', categoryId: 'cat1', toAccountId: null, accountId: null, isRecurring: true, currency: 'USD',
        }),
      }, React.createElement(Text, {}, 'save recurring')),
      // Budgets v3 phase 3: expected income is a LINE now (kind 'income'), not a
      // plan-level figure — there is no separate income editor any more.
      React.createElement(Pressable, {
        testID: 'mock-save-income-line',
        onPress: () => props.onSaveLine({
          amount: '9000', label: 'Salary', comment: null, kind: 'income',
          categoryId: null, toAccountId: null, accountId: null, isRecurring: false, currency: null,
        }),
      }, React.createElement(Text, {}, 'income line')),
      React.createElement(Pressable, {
        testID: 'mock-save-template-line',
        onPress: () => props.onSaveLine({
          amount: '65000', label: 'Rent', comment: null, kind: 'expense',
          categoryId: 'cat1', toAccountId: null, accountId: 1, isRecurring: true, currency: 'USD',
        }),
      }, React.createElement(Text, {}, 'save template')),
      // Fix 1 (adversarial review round 2): re-save the currently-edited line
      // (props.line) with its scope flipped, keeping the SAME raw amount typed
      // in the editor — exactly what a real user toggling the recurring switch
      // without touching the amount field would produce. Conversion now
      // happens in BudgetPlansDB.updateLine (mocked at this level), so the
      // component is expected to forward the raw values UNTOUCHED.
      React.createElement(Pressable, {
        testID: 'mock-save-scope-to-oneoff',
        onPress: () => props.onSaveLine({
          amount: String(props.line?.amount ?? '0'),
          label: props.line?.label ?? null,
          comment: props.line?.comment ?? null,
          categoryId: props.line?.categoryId ?? null,
          toAccountId: props.line?.toAccountId ?? null,
          isRecurring: false,
          currency: null,
        }),
      }, React.createElement(Text, {}, 'to one-off')),
      React.createElement(Pressable, {
        testID: 'mock-save-scope-to-recurring',
        onPress: () => props.onSaveLine({
          amount: String(props.line?.amount ?? '0'),
          label: props.line?.label ?? null,
          comment: props.line?.comment ?? null,
          categoryId: props.line?.categoryId ?? null,
          toAccountId: props.line?.toAccountId ?? null,
          isRecurring: true,
          currency: 'EUR',
        }),
      }, React.createElement(Text, {}, 'to recurring')),
      // Fix 1's previously-missed sibling path: SAME scope (still recurring),
      // only the currency-chip picker changed — no isRecurring flip at all.
      React.createElement(Pressable, {
        testID: 'mock-save-currency-only',
        onPress: () => props.onSaveLine({
          amount: String(props.line?.amount ?? '0'),
          label: props.line?.label ?? null,
          comment: props.line?.comment ?? null,
          categoryId: props.line?.categoryId ?? null,
          toAccountId: props.line?.toAccountId ?? null,
          isRecurring: true,
          currency: 'USD',
        }),
      }, React.createElement(Text, {}, 'currency only')),
      // Line groups (migration 0022): the group rides on the same save payload
      // as every other field the editor collects.
      React.createElement(Pressable, {
        testID: 'mock-save-grouped-line',
        onPress: () => props.onSaveLine({
          amount: '250', label: 'New', comment: null, kind: 'expense',
          categoryId: 'cat1', toAccountId: null, accountId: null,
          isRecurring: false, currency: null, groupId: 'g1',
        }),
      }, React.createElement(Text, {}, 'save grouped')),
      React.createElement(Pressable, {
        testID: 'mock-delete-line',
        onPress: () => props.onDeleteLine(props.line?.id),
      }, React.createElement(Text, {}, 'delete')));
  };
});

// ── Helpers ──────────────────────────────────────────────────────────────────
const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const shift = (key, delta) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const THIS_MONTH = monthKey(new Date());
const PREV_MONTH = shift(THIS_MONTH, -1);

const EXPENSE_CATEGORIES = [
  { id: 'cat1', name: 'Food', icon: 'food', categoryType: 'expense' },
  { id: 'cat2', name: 'Transport', icon: 'bus', categoryType: 'expense' },
];
const ACCOUNTS = [
  { id: 1, name: 'Savings', currency: 'USD' },
  { id: 2, name: 'Cash', currency: 'USD' },
];

const setPlans = ({ plans = [], lines = [], planStatuses = new Map(), groups = [] } = {}) => {
  mockPlans = {
    plans,
    planStatuses,
    refreshPlanStatuses: jest.fn(async () => {}),
    addPlan: jest.fn(async () => ({ id: 'p1' })),
    copyPlan: jest.fn(async () => {}),
    updatePlan: jest.fn(async () => {}),
    addLine: jest.fn(async () => {}),
    addRecurringLine: jest.fn(async () => {}),
    updateLine: jest.fn(async () => {}),
    deleteLine: jest.fn(async () => {}),
    changeLineAmounts: jest.fn(async () => {}),
    reorderLines: jest.fn(async () => {}),
    reorderRecurringLines: jest.fn(async () => {}),
    getPlanLines: jest.fn(async () => lines),
    // The section now loads its lines (recurring UNION this month's one-off
    // lines) via getLinesForMonth rather than getPlanLines directly.
    getLinesForMonth: jest.fn(async () => lines),
    // Line groups (migration 0022) — global, loaded alongside the month's lines.
    getLineGroups: jest.fn(async () => groups),
    addLineGroup: jest.fn(async (group) => ({ id: 'g-new', isDerived: group.amount == null, ...group })),
    updateLineGroup: jest.fn(async () => {}),
    deleteLineGroup: jest.fn(async () => {}),
    reorderLineGroups: jest.fn(async () => {}),
  };
};

const INCOME_CATEGORIES = [
  { id: 'inc1', name: 'Salary', icon: 'cash', categoryType: 'income' },
];

// A line still carrying the retired executable-template columns, as a row read
// from a database written before that feature was removed. Nothing on the row
// may key off them any more.
const LEGACY_TEMPLATE_LINE = {
  id: 'l-tpl', planId: null, amount: '65000', label: 'Rent', comment: null,
  kind: 'expense', categoryId: 'cat1', toAccountId: null, accountId: 1,
  sortOrder: 0, isBroken: false, isRecurring: true, currency: 'USD',
  hasTemplate: true, lastExecutedMonth: null,
};

// Mirrors App.js: the section renders inside the (blurred) content view, and the
// long-press action menu it opens lands in the overlay outlet beside it. Without
// the outlet the menu would mount nowhere at all.
const renderSection = (ref, extraProps = {}) => render(
  <OverlayHostProvider>
    <View>
      <MonthlyPlanSection
        ref={ref}
        currency="USD"
        expenseCategories={EXPENSE_CATEGORIES}
        incomeCategories={INCOME_CATEGORIES}
        accounts={ACCOUNTS}
        {...extraProps}
      />
    </View>
    <OverlayOutlet />
  </OverlayHostProvider>,
);

const flatColor = (node) => StyleSheet.flatten(node.props.style)?.color;

// The dashed "+ Add income" / "+ Add allocation" rows are gone: the screen's
// single FAB opens the same editor through the section's imperative handle, and
// the editor's own kind segment picks income vs expense. Tests drive it the way
// the host does.
const openEditor = async (ref, kind = 'expense') => {
  await act(async () => {
    if (kind === 'income') {
      ref.current.openAddIncome();
    } else {
      ref.current.openAddLine();
    }
  });
};

// Reordering moved off the rows (a chevron pair on every one) and into the
// long-press action menu, which lifts the pressed row above a blurred backdrop
// and floats an icon bar over it. Each action is a button in that bar.
const menuAction = (getByTestId, key) => getByTestId(`plan-action-${key}`);

const hasMenuAction = (queryByTestId, key) => queryByTestId(`plan-action-${key}`) !== null;

// Always act()-wrapped: several tests here long-press a row while its own
// reorder/save round trip is still in flight, and firing an event outside act()
// in that state leaves React work half-committed — which showed up not as a
// failure here but as the NEXT test rendering an empty tree.
const longPressLine = async (getByTestId, lineId) => {
  await act(async () => {
    fireEvent(getByTestId(`plan-line-${lineId}`), 'longPress');
  });
};

const moveLine = async (getByTestId, lineId, direction) => {
  await longPressLine(getByTestId, lineId);
  await act(async () => {
    fireEvent.press(menuAction(getByTestId, direction === -1 ? 'move-up' : 'move-down'));
  });
};

// Envelopes are folded by default, so a test that wants to see a group's
// children has to open it the way a user does.
const expandGroup = async (getByTestId, groupId) => {
  await act(async () => {
    fireEvent.press(getByTestId(`plan-group-${groupId}`));
  });
};

const longPressGroup = async (getByTestId, groupId) => {
  await act(async () => {
    fireEvent(getByTestId(`plan-group-${groupId}`), 'longPress');
  });
};

describe('MonthlyPlanSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Nothing stored: every envelope starts folded.
    mockGetJsonPreference.mockResolvedValue(null);
    capturedModalProps = null;
    mockSuggestionTarget = null;
    mockLoadSuggestions.mockResolvedValue({ suggestions: [] });
  });

  describe('Budget suggestions', () => {
    const NEXT_MONTH = shift(THIS_MONTH, 1);
    const suggestion = { direction: 'raise', line: { id: 'l1' } };
    const changes = [{ lineId: 'l1', amount: '150' }];
    const offer = (targetMonth, copyFrom = null) => ({ targetMonth, copyFrom, suggestions: [suggestion] });
    const apply = (payload) => act(async () => { await mockSuggestionsSheet.onApply(payload); });
    const pressId = (screen, id) => act(async () => { fireEvent.press(screen.getByTestId(id)); });

    it('has no card when there is nothing to adjust', async () => {
      setPlans();
      mockSuggestionTarget = THIS_MONTH;
      const { queryByTestId } = await renderSection();
      expect(mockLoadSuggestions).toHaveBeenCalled();
      expect(queryByTestId('budget-suggestions-card')).toBeNull();
    });

    it('applies the choice to the month ahead, remembers the rest and goes there', async () => {
      setPlans();
      mockSuggestionTarget = NEXT_MONTH;
      mockLoadSuggestions.mockResolvedValue(offer(NEXT_MONTH));
      const onShowMonth = jest.fn();
      const screen = await renderSection(undefined, { month: THIS_MONTH, onShowMonth });

      await pressId(screen, 'budget-suggestions-card');
      expect(mockSuggestionsSheet.visible).toBe(true);
      await apply({ changes, rejected: [suggestion] });

      expect(mockPlans.changeLineAmounts).toHaveBeenCalledWith(changes, NEXT_MONTH);
      expect(mockPlans.copyPlan).not.toHaveBeenCalled();
      expect(mockSnoozeSuggestions).toHaveBeenCalledWith([suggestion], NEXT_MONTH);
      expect(mockSuggestionsSheet.visible).toBe(false);
      expect(onShowMonth).toHaveBeenCalledWith(NEXT_MONTH);
    });

    it('changes nothing and stays put when everything is turned down', async () => {
      setPlans();
      mockSuggestionTarget = NEXT_MONTH;
      mockLoadSuggestions.mockResolvedValue(offer(NEXT_MONTH));
      const onShowMonth = jest.fn();
      const screen = await renderSection(undefined, { month: THIS_MONTH, onShowMonth });
      await pressId(screen, 'budget-suggestions-card');
      await apply({ changes: [], rejected: [suggestion] });

      expect(mockPlans.changeLineAmounts).not.toHaveBeenCalled();
      expect(mockSnoozeSuggestions).toHaveBeenCalled();
      expect(onShowMonth).not.toHaveBeenCalled();
    });

    it('keeps the sheet open, and forgets nothing, when saving fails', async () => {
      setPlans();
      mockSuggestionTarget = THIS_MONTH;
      mockLoadSuggestions.mockResolvedValue(offer(THIS_MONTH));
      mockPlans.changeLineAmounts.mockRejectedValue(new Error('disk full'));
      const screen = await renderSection();
      await pressId(screen, 'budget-suggestions-card');
      await apply({ changes, rejected: [] });

      expect(mockShowDialog).toHaveBeenCalledWith('error', 'disk full', expect.anything());
      expect(mockSnoozeSuggestions).not.toHaveBeenCalled();
      expect(mockSuggestionsSheet).toMatchObject({ visible: true, saving: false });
    });

    it('asks before copying last month, then copies with the changes', async () => {
      setPlans({ plans: [{ id: 'p0', month: PREV_MONTH, currency: 'USD', expectedIncome: '5000' }] });
      mockSuggestionTarget = THIS_MONTH;
      mockLoadSuggestions.mockResolvedValue(offer(THIS_MONTH, PREV_MONTH));
      const screen = await renderSection();
      await pressId(screen, 'plan-copy-last');

      expect(mockLoadSuggestions).toHaveBeenLastCalledWith(expect.objectContaining({
        targetMonth: THIS_MONTH, copyFrom: PREV_MONTH,
      }));
      expect(mockPlans.copyPlan).not.toHaveBeenCalled();
      expect(mockSuggestionsSheet.visible).toBe(true);
      await apply({ changes, rejected: [] });
      expect(mockPlans.copyPlan).toHaveBeenCalledWith(PREV_MONTH, THIS_MONTH, { changes });
    });

    it('copies anyway when the suggestions cannot be loaded', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      setPlans({ plans: [{ id: 'p0', month: PREV_MONTH, currency: 'USD', expectedIncome: '5000' }] });
      mockSuggestionTarget = THIS_MONTH;
      mockLoadSuggestions.mockRejectedValue(new Error('nope'));
      const screen = await renderSection();
      await pressId(screen, 'plan-copy-last');
      expect(mockPlans.copyPlan).toHaveBeenCalledWith(PREV_MONTH, THIS_MONTH);
    });
  });

  describe('Empty state', () => {
    it('shows create action and no copy action when there is no previous plan', async () => {
      setPlans({ plans: [] });
      const { getByTestId, queryByTestId } = await renderSection();
      expect(getByTestId('plan-empty-state')).toBeTruthy();
      expect(getByTestId('plan-create-empty')).toBeTruthy();
      expect(queryByTestId('plan-copy-last')).toBeNull();
    });

    it('creates an empty plan for the current month', async () => {
      setPlans({ plans: [] });
      const { getByTestId } = await renderSection();
      await fireEvent.press(getByTestId('plan-create-empty'));
      expect(mockPlans.addPlan).toHaveBeenCalledWith({ month: THIS_MONTH, currency: 'USD' });
    });

    it('offers copy-from-last-month when a previous plan exists', async () => {
      setPlans({ plans: [{ id: 'p0', month: PREV_MONTH, currency: 'USD', expectedIncome: '5000' }] });
      const { getByTestId } = await renderSection();
      await fireEvent.press(getByTestId('plan-copy-last'));
      expect(mockPlans.copyPlan).toHaveBeenCalledWith(PREV_MONTH, THIS_MONTH);
    });

    // The first of the actions is the filled one.
    it('puts copying last month before starting from nothing', async () => {
      setPlans({ plans: [{ id: 'p0', month: PREV_MONTH, currency: 'USD', expectedIncome: '5000' }] });
      const { getAllByTestId } = await renderSection();
      expect(getAllByTestId(/^plan-(copy-last|create-empty)$/).map(node => node.props.testID))
        .toEqual(['plan-copy-last', 'plan-create-empty']);
    });

    it('drops the headings of a blank month and reports it as blank', async () => {
      setPlans({ plans: [] });
      const onTotalsChange = jest.fn();
      const { getByTestId, queryByTestId } = await renderSection(undefined, { onTotalsChange });
      expect(getByTestId('plan-empty-state')).toBeTruthy();
      expect(queryByTestId('plan-income-header')).toBeNull();
      expect(queryByTestId('plan-allocations-header')).toBeNull();
      expect(onTotalsChange).toHaveBeenLastCalledWith(expect.objectContaining({ isBlank: true }));
    });

    it('keeps the headings of a month whose plan has no lines yet', async () => {
      setPlans({ plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }] });
      const onTotalsChange = jest.fn();
      const { getByTestId, queryByTestId } = await renderSection(undefined, { onTotalsChange });
      expect(getByTestId('plan-income-header')).toBeTruthy();
      expect(getByTestId('plan-allocations-header')).toBeTruthy();
      expect(queryByTestId('plan-empty-state')).toBeNull();
      expect(onTotalsChange).toHaveBeenLastCalledWith(expect.objectContaining({ isBlank: false }));
    });
  });

  describe('Plan rendering', () => {
    const planWithLines = () => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
      lines: [
        { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: 'weekly', categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
        { id: 'l2', planId: 'p1', amount: '200', label: null, comment: null, categoryId: null, toAccountId: 1, sortOrder: 1, isBroken: false },
      ],
    });

    it('renders income, lines and computed totals', async () => {
      planWithLines();
      const { getByTestId, getByText } = await renderSection();
      expect(getByTestId('plan-income-header')).toBeTruthy();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      expect(getByTestId('plan-line-l2')).toBeTruthy();
      // Label falls back to the linked account name for the label-less line.
      expect(getByText('Savings')).toBeTruthy();
      // allocated = 300 + 200 = 500, remainder = 1000 - 500 = 500
      expect(getByTestId('plan-remainder')).toHaveTextContent(/500\.00/);
    });

    it('shows the remainder in the danger color when over-allocated', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '100' }],
        lines: [{ id: 'l1', planId: 'p1', amount: '500', label: 'Big', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false }],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      expect(flatColor(getByTestId('plan-remainder'))).toBe(COLORS.danger);
    });

    // Regression: with no expected income declared the remainder degenerated to
    // "minus everything you planned" and rendered in alarm red the moment a
    // first-time user added their very first line.
    it('prompts for income instead of showing a negative remainder when none is declared', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: null }],
        lines: [{ id: 'l1', planId: 'p1', amount: '500', label: 'Big', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false }],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      expect(queryByTestId('plan-remainder')).toBeNull();
      expect(getByTestId('plan-remainder-hint')).toBeTruthy();
    });

    it('shows the remainder again once an income line declares one', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: null }],
        lines: [
          { id: 'i1', planId: 'p1', amount: '900', label: null, comment: null, categoryId: null, toAccountId: null, kind: 'income', sortOrder: 0, isBroken: false },
          { id: 'l1', planId: 'p1', amount: '500', label: 'Big', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
        ],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      expect(queryByTestId('plan-remainder-hint')).toBeNull();
      expect(getByTestId('plan-remainder')).toHaveTextContent(/400\.00/);
    });
  });

  it('reads its lines again on RELOAD_ALL, without the host remounting it', async () => {
    const line = (id, label) => ({
      id, planId: 'p1', label, amount: '10', kind: 'expense', categoryId: 'cat1', isRecurring: false, currency: 'USD', sortOrder: 0,
    });
    setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
      lines: [line('l-old', 'Before restore')],
    });
    const { findByText, queryByText } = await renderSection();
    await findByText('Before restore');

    mockPlans.getLinesForMonth.mockResolvedValue([line('l-new', 'After restore')]);
    await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
    await findByText('After restore');
    expect(queryByText('Before restore')).toBeNull();
  });

  describe('A month with no plan row', () => {
    // A recurring line needs no plan, and adding one creates none, so a person
    // who budgets only with recurring lines has no plan in any month.
    const RECURRING = {
      id: 'rent', planId: null, amount: '200', label: 'Rent', comment: null,
      kind: 'expense', categoryId: 'cat1', categoryIds: ['cat1'], toAccountId: null,
      sortOrder: 0, isBroken: false, isRecurring: true, currency: 'USD',
    };
    const status = (currency = 'USD') => ({
      planId: null,
      month: THIS_MONTH,
      currency,
      convertAll: false,
      lines: [{
        lineId: 'rent', broken: false, amount: '200', actual: '50', remaining: '150',
        percentage: 25, isExceeded: false, status: 'safe',
      }],
      totals: {
        expectedIncome: '0', actualIncome: '0', allocated: '200',
        totalActual: '50', plannedRemainder: '-200', actualRemainder: '-50',
      },
      unconvertible: [],
    });

    it("shows a recurring line's spending from the status keyed by the month", async () => {
      setPlans({
        plans: [],
        lines: [RECURRING],
        planStatuses: new Map([[THIS_MONTH, status()]]),
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-rent')).toBeTruthy());

      expect(getByTestId('plan-line-pair-rent')).toHaveTextContent('50 / 200');
      expect(getByTestId('plan-line-primary-rent')).toHaveTextContent('25%');
    });

    it('keeps the figures up when the month gains a plan', async () => {
      // Creating the plan must not move the status out from under the screen:
      // the figures stay until the recompute replaces them.
      setPlans({ plans: [], lines: [RECURRING], planStatuses: new Map([[THIS_MONTH, status()]]) });
      const { getByTestId, rerender } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-pair-rent')).toHaveTextContent('50 / 200'));

      mockPlans = { ...mockPlans, plans: [{ id: 'p-new', month: THIS_MONTH, currency: 'USD', expectedIncome: null }] };
      rerender(
        <OverlayHostProvider>
          <View>
            <MonthlyPlanSection
              currency="USD"
              expenseCategories={EXPENSE_CATEGORIES}
              incomeCategories={INCOME_CATEGORIES}
              accounts={ACCOUNTS}
            />
          </View>
          <OverlayOutlet />
        </OverlayHostProvider>,
      );

      expect(getByTestId('plan-line-pair-rent')).toHaveTextContent('50 / 200');
    });

    it("does not read another month's status", async () => {
      setPlans({
        plans: [],
        lines: [RECURRING],
        planStatuses: new Map([[PREV_MONTH, { ...status(), month: PREV_MONTH }]]),
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-rent')).toBeTruthy());

      expect(queryByTestId('plan-line-pair-rent')).toBeNull();
    });
  });

  describe('Income lines tracked by label (migration 0028)', () => {
    const incomeLine = (id, amount, overrides = {}) => ({
      id, planId: 'p1', amount, label: null, comment: null, categoryId: null,
      categoryIds: [], trackedLabels: [], toAccountId: null, kind: 'income',
      sortOrder: 0, isBroken: false, ...overrides,
    });

    const setIncomePlan = (lines, lineStatuses) => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: null }],
      lines,
      planStatuses: new Map([[THIS_MONTH, {
        planId: 'p1',
        month: THIS_MONTH,
        currency: 'USD',
        convertAll: false,
        lines: lineStatuses,
        totals: {
          expectedIncome: '460', actualIncome: '350', allocated: '0',
          totalActual: '0', plannedRemainder: '460', actualRemainder: '350',
        },
        unconvertible: [],
      }]]),
    });

    it('gives a label-tracked income line its own meter and pair', async () => {
      setIncomePlan(
        [incomeLine('adv', '220', { trackedLabels: ['Аванс'] })],
        [{
          lineId: 'adv', broken: false, amount: '220', actual: '110', remaining: '110',
          percentage: 50, isExceeded: false, tracked: true, status: 'income',
        }],
      );
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-adv')).toBeTruthy());

      expect(getByTestId('plan-line-bar-adv')).toBeTruthy();
      expect(getByTestId('plan-line-pair-adv')).toHaveTextContent('110 / 220');
      expect(getByTestId('plan-line-primary-adv')).toHaveTextContent('50%');
    });

    it('leaves an income line that tracks nothing without a meter', async () => {
      setIncomePlan(
        [incomeLine('plain', '460')],
        [{
          lineId: 'plain', broken: false, amount: '460', actual: '0', remaining: '460',
          percentage: 0, isExceeded: false, tracked: false, status: 'income',
        }],
      );
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-plain')).toBeTruthy());

      expect(queryByTestId('plan-line-bar-plain')).toBeNull();
      expect(getByTestId('plan-line-primary-plain')).toHaveTextContent('460');
    });

    it('paints income above plan as a win, not an overspend', async () => {
      setIncomePlan(
        [incomeLine('sal', '240', { trackedLabels: ['Зарплата'] })],
        [{
          lineId: 'sal', broken: false, amount: '240', actual: '300', remaining: '-60',
          percentage: 125, isExceeded: true, tracked: true, status: 'income',
        }],
      );
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-sal')).toBeTruthy());

      // The overspend segment is drawn (the bar still says "past the target"),
      // but the figure reads in the income colour rather than the alarm red an
      // allocation would get.
      expect(getByTestId('plan-line-bar-sal-over')).toBeTruthy();
      expect(flatColor(getByTestId('plan-line-primary-sal'))).toBe(COLORS.income);
    });

    it('names a line that has only labels after them', async () => {
      setIncomePlan(
        [incomeLine('adv', '220', { trackedLabels: ['Аванс', 'Advance'] })],
        [],
      );
      const { getByText } = await renderSection();
      await waitFor(() => expect(getByText('Аванс +1')).toBeTruthy());
    });

    it('names two same-category lines after their labels, not the shared category', async () => {
      // The whole point: naming both rows after the income category they must
      // share puts two identical titles on the screen.
      setIncomePlan(
        [
          incomeLine('adv', '220', { categoryIds: ['inc1'], categoryId: 'inc1', trackedLabels: ['Аванс'] }),
          incomeLine('sal', '240', { categoryIds: ['inc1'], categoryId: 'inc1', trackedLabels: ['Зарплата'], sortOrder: 1 }),
        ],
        [],
      );
      const { getByText, queryByText } = await renderSection();
      await waitFor(() => expect(getByText('Аванс')).toBeTruthy());
      expect(getByText('Зарплата')).toBeTruthy();
      expect(queryByText('Salary')).toBeNull();
    });
  });

  describe('Plan vs actual', () => {
    const LINES = [
      { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
      { id: 'l2', planId: 'p1', amount: '200', label: null, comment: null, categoryId: null, toAccountId: 1, sortOrder: 1, isBroken: false },
    ];
    const STATUS = {
      planId: 'p1',
      month: THIS_MONTH,
      currency: 'USD',
      convertAll: true,
      lines: [
        { lineId: 'l1', broken: false, amount: '300', actual: '150.00', remaining: '150.00', percentage: 50, isExceeded: false, status: 'safe' },
        { lineId: 'l2', broken: false, amount: '200', actual: '250.00', remaining: '-50.00', percentage: 125, isExceeded: true, status: 'exceeded' },
      ],
      totals: {
        expectedIncome: '1000.00', actualIncome: '800.00', allocated: '500.00',
        totalActual: '400.00', plannedRemainder: '500.00', actualRemainder: '400.00',
      },
      unconvertible: [],
    };
    const setPlanWithStatus = (status = STATUS, lines = LINES) => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
      lines,
      planStatuses: new Map([[THIS_MONTH, status]]),
    });

    it('renders per-line progress with actuals and status details', async () => {
      setPlanWithStatus();
      const { getByTestId, getByText, queryByText } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      // The row leads with HOW FULL the budget is — a normalized figure, so a
      // column of them can be scanned down — and carries the actual/target pair
      // below it as the exact context for that figure.
      expect(getByTestId('plan-line-primary-l1')).toHaveTextContent('50%');
      expect(getByText('150 / 300')).toBeTruthy();
      // The labelled forms are gone: the percentage is the headline figure now,
      // and "over budget by 50" restated a subtraction the pair already shows
      // while making an overspent row two lines tall when every other row was
      // one.
      expect(queryByText('remaining_budget: 150.00')).toBeNull();
      expect(queryByText('over_budget_by 50')).toBeNull();
      // The overspent row says so with the segment past the target mark.
      expect(getByTestId('plan-line-bar-l2')).toBeTruthy();
      expect(getByTestId('plan-line-bar-l2-over')).toBeTruthy();
    });

    it('keeps the headline figure derived from the pair it sits under', async () => {
      // The status is computed from the plan's stored amount while the row's
      // target comes from the host's converted one. They normally agree, but a
      // rounding step apart on a converted line — or a status a beat behind a
      // just-saved edit — used to put a headline on the row that did not follow
      // from the pair, which is arithmetic the reader can watch fail.
      setPlanWithStatus({
        ...STATUS,
        lines: [
          { lineId: 'l1', broken: false, amount: '299.50', actual: '150.00', remaining: '149.50', percentage: 87, isExceeded: false, status: 'safe' },
          ...STATUS.lines.slice(1),
        ],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      // 150 of 300, from the two figures actually printed — not the status's own
      // percentage, which belongs to a target this row never shows.
      expect(getByTestId('plan-line-primary-l1')).toHaveTextContent('50%');
      expect(getByTestId('plan-line-pair-l1')).toHaveTextContent('150 / 300');
    });

    it('states an overspent line as more than 100 per cent', async () => {
      // 250 of 200. The headline keeps counting past the target rather than
      // saturating — "over" and "three times over" are different news.
      setPlanWithStatus();
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l2')).toBeTruthy());
      expect(getByTestId('plan-line-primary-l2')).toHaveTextContent('125%');
      expect(flatColor(getByTestId('plan-line-primary-l2'))).toBe(COLORS.overspend);
    });

    it('shows actual income against expected income in the header', async () => {
      setPlanWithStatus();
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      // Compact magnitudes: the income header is a context figure, and two exact
      // 6-digit amounts plus a currency code did not fit beside the section title.
      expect(getByTestId('plan-income-total')).toHaveTextContent(/800 \/ 1K USD/);
    });

    it('shows only the income received when none was expected', async () => {
      // A month with no plan, only a recurring allocation: "800 / 0" would state
      // a target nobody set.
      setPlans({
        lines: [{
          id: 'l-rec', planId: null, amount: '100', label: 'Rent', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: true, currency: 'USD',
        }],
        planStatuses: new Map([[THIS_MONTH, {
          ...STATUS, planId: null, lines: [], totals: { ...STATUS.totals, expectedIncome: '0' },
        }]]),
      });
      const { getByTestId } = await renderSection();
      expect(getByTestId('plan-income-total')).toHaveTextContent('800 USD');
    });

    it('renders the totals row with allocated, actual, and planned remainder', async () => {
      setPlanWithStatus();
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-actual-total')).toBeTruthy());
      // Allocated/actual are compact (orientation), the remainder stays exact —
      // it is the number the user acts on.
      expect(getByTestId('plan-actual-total')).toHaveTextContent(/400 USD/);
      expect(getByTestId('plan-remainder')).toHaveTextContent(/500\.00/);
    });

    it('shows an inline warning for a broken line instead of a progress bar', async () => {
      const brokenLine = { id: 'l3', planId: 'p1', amount: '50', label: 'Old', comment: null, categoryId: null, toAccountId: null, sortOrder: 2, isBroken: true };
      const status = {
        ...STATUS,
        lines: [...STATUS.lines, { lineId: 'l3', broken: true, amount: '50', actual: '0', remaining: '50', percentage: 0, isExceeded: false, status: 'broken' }],
      };
      setPlanWithStatus(status, [...LINES, brokenLine]);
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-broken-l3')).toBeTruthy());
      expect(getByTestId('plan-line-broken-l3')).toHaveTextContent(/relink_target/);
    });

    it('warns about unconvertible currencies', async () => {
      setPlanWithStatus({ ...STATUS, unconvertible: ['XYZ', 'ZAR'] });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-unconverted-warning')).toBeTruthy());
      expect(getByTestId('plan-unconverted-warning')).toHaveTextContent(/XYZ, ZAR/);
    });

    it('does not render the unconvertible warning when all currencies convert', async () => {
      setPlanWithStatus();
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      expect(queryByTestId('plan-unconverted-warning')).toBeNull();
    });

    it('triggers a status refresh after saving a line', async () => {
      setPlanWithStatus();
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-save-line'));
      await waitFor(() => expect(mockPlans.addLine).toHaveBeenCalled());
      expect(mockPlans.refreshPlanStatuses).toHaveBeenCalled();
    });
  });

  describe('Interactions', () => {
    it('adds a line and reloads', async () => {
      setPlans({ plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }], lines: [] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-save-line'));
      await waitFor(() => expect(mockPlans.addLine).toHaveBeenCalled());
      expect(mockPlans.addLine).toHaveBeenCalledWith('p1', expect.objectContaining({ categoryId: 'cat1', sortOrder: 0 }));
    });

    it('adds an income line from the income section (Budgets v3 phase 3)', async () => {
      setPlans({ plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }], lines: [] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref, 'income');
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      // The editor opens pre-set to the income kind.
      expect(capturedModalProps.initialKind).toBe('income');
      await fireEvent.press(getByTestId('mock-save-income-line'));
      await waitFor(() => expect(mockPlans.addLine).toHaveBeenCalledWith(
        'p1', expect.objectContaining({ kind: 'income', amount: '9000' }),
      ));
    });

    it('opens the operations behind a line, in the month shown, and closes the editor', async () => {
      const line = {
        id: 'l1', kind: 'expense', amount: '100', categoryIds: ['cat1'], sourceAccountIds: [],
        isRecurring: true, currency: 'USD',
      };
      setPlans({ lines: [line] });
      const emit = jest.spyOn(appEvents, 'emit');
      const { getByTestId, queryByTestId } = await renderSection(undefined, { month: '2026-02' });
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-l1'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      await act(async () => { capturedModalProps.onShowOperations(); });

      expect(emit).toHaveBeenCalledWith(EVENTS.OPEN_FILTERED_OPERATIONS, {
        filters: {
          types: ['expense'],
          categoryIds: ['cat1'],
          accountIds: [],
          dateRange: { startDate: '2026-02-01', endDate: '2026-02-28' },
        },
        returnTo: { tab: 'Budget', restore: expect.any(Function) },
      });
      expect(queryByTestId('mock-line-modal')).toBeNull();

      // Back from the operations: the line is open again.
      const { returnTo } = emit.mock.calls.find(([name]) => name === EVENTS.OPEN_FILTERED_OPERATIONS)[1];
      await act(async () => { returnTo.restore(); });
      expect(getByTestId('mock-line-modal')).toBeTruthy();
      expect(capturedModalProps.line).toEqual(expect.objectContaining({ id: 'l1' }));
      emit.mockRestore();
    });

    it('offers no operations for a line that is only being added', async () => {
      setPlans({ lines: [] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      expect(capturedModalProps.onShowOperations).toBeNull();
    });

    it('navigates months without state bleed (next month has no plan)', async () => {
      setPlans({ plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }], lines: [] });
      const { getByTestId, queryByTestId } = await renderSection();
      // Current month has a plan → no empty-plan CTA.
      expect(queryByTestId('plan-empty-state')).toBeNull();
      await fireEvent.press(getByTestId('plan-next-month'));
      // Next month has no plan → empty state.
      await waitFor(() => expect(getByTestId('plan-empty-state')).toBeTruthy());
    });
  });

  describe('Recurring lines (Budgets v3 phase 2)', () => {
    const recurringLine = {
      id: 'l-rec', planId: null, amount: '65000', label: 'Rent', comment: null,
      categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
      isRecurring: true, currency: 'USD',
    };

    it('renders a recurring line even for a month with no plan created yet', async () => {
      setPlans({ plans: [], lines: [recurringLine] });
      const { getByTestId, getByText, queryByTestId } = await renderSection();
      // No plan for this month, but the recurring line still shows (and so do
      // the empty-plan CTAs below it, for income/one-off allocations).
      await waitFor(() => expect(getByTestId('plan-line-l-rec')).toBeTruthy());
      expect(getByTestId('plan-empty-state')).toBeTruthy();
      expect(queryByTestId('plan-line-execute-l-rec')).toBeNull(); // no execute affordance anywhere
      // Monthly repetition is the default, so it carries no glyph — only a
      // one-off line is marked.
      expect(queryByTestId('plan-line-one-time-l-rec')).toBeNull();
      // ...but NOT the "no plan yet" copy: it sat directly under a populated
      // list and above a totals row, contradicting both.
      expect(queryByTestId('plan-create-empty')).toBeTruthy();
      expect(() => getByText('no_plan_for_month')).toThrow();
    });

    it('glyphs the one-off line and leaves the recurring one unmarked', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [
          recurringLine,
          {
            id: 'l-once', planId: 'p1', amount: '4000', label: 'Gift', comment: null,
            categoryId: 'cat1', toAccountId: null, sortOrder: 1, isBroken: false,
            isRecurring: false, currency: null,
          },
        ],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-once')).toBeTruthy());
      // The marked row is the exception (this month only); repeating every month
      // is the default and says nothing worth a glyph.
      expect(getByTestId('plan-line-one-time-l-once')).toBeTruthy();
      expect(queryByTestId('plan-line-one-time-l-rec')).toBeNull();
      // Both scopes stay spelled out for a screen reader, which cannot see the
      // absence of a glyph.
      expect(getByTestId('plan-line-l-rec').props.accessibilityLabel).toContain('recurring');
      expect(getByTestId('plan-line-l-once').props.accessibilityLabel).toContain('one_time');
    });

    it('keeps the "no plan yet" copy for a genuinely blank month', async () => {
      setPlans({ plans: [], lines: [] });
      const { getByText, getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-empty-state')).toBeTruthy());
      expect(getByText('no_plan_for_month')).toBeTruthy();
    });

    it('adding a recurring allocation calls addRecurringLine, not addLine, and needs no plan', async () => {
      setPlans({ plans: [], lines: [] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-save-recurring-line'));
      await waitFor(() => expect(mockPlans.addRecurringLine).toHaveBeenCalled());
      expect(mockPlans.addRecurringLine).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'USD', categoryId: 'cat1', sortOrder: 0 }),
      );
      expect(mockPlans.addPlan).not.toHaveBeenCalled();
    });

    it('saving a one-off allocation for a plan-less month lazily creates the plan first', async () => {
      setPlans({ plans: [], lines: [recurringLine] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-save-line'));
      await waitFor(() => expect(mockPlans.addPlan).toHaveBeenCalledWith({ month: THIS_MONTH, currency: 'USD' }));
      expect(mockPlans.addLine).toHaveBeenCalledWith('p1', expect.objectContaining({ categoryId: 'cat1' }));
    });

    it('exposes openAddLine via ref for a host FAB', async () => {
      setPlans({ plans: [], lines: [] });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      expect(getByTestId).toBeTruthy();
      await waitFor(() => expect(ref.current).toBeTruthy());
      ref.current.openAddLine();
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
    });
  });

  describe('Currency/scope changes forwarded raw to updateLine (Fix 1, adversarial review round 2)', () => {
    // The conversion invariant used to live HERE (in the component), and only
    // fired on a scope change — a direct currency-chip edit with no scope
    // change went completely unconverted (the actual money-corrupting bug).
    // It now lives in BudgetPlansDB.updateLine (see BudgetPlansDB.test.js's
    // "currency-conversion invariant" describe block for the real conversion
    // coverage) — this component's job is just to forward the raw values
    // untouched, for EVERY path: scope-to-one-off, scope-to-recurring, AND the
    // previously-missed same-scope currency-only edit.

    it('forwards the raw amount and target plan when scope changes to one-off, without converting', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [{
          id: 'l-eur', planId: null, amount: '250', label: 'Rent', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: true, currency: 'EUR',
        }],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-eur')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-l-eur'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      await fireEvent.press(getByTestId('mock-save-scope-to-oneoff'));

      await waitFor(() => expect(mockPlans.updateLine).toHaveBeenCalled());
      expect(mockPlans.updateLine).toHaveBeenCalledWith('l-eur', expect.objectContaining({
        amount: '250', isRecurring: false, planId: 'p1',
      }), { fromMonth: THIS_MONTH });
    });

    it('forwards the raw amount and new currency when scope changes to recurring, without converting', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [{
          id: 'l-oneoff', planId: 'p1', amount: '100', label: 'Groceries', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: false, currency: null,
        }],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-oneoff')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-l-oneoff'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      await fireEvent.press(getByTestId('mock-save-scope-to-recurring'));

      await waitFor(() => expect(mockPlans.updateLine).toHaveBeenCalled());
      expect(mockPlans.updateLine).toHaveBeenCalledWith('l-oneoff', expect.objectContaining({
        amount: '100', isRecurring: true, currency: 'EUR',
      }), { fromMonth: THIS_MONTH });
    });

    // The sibling path the previous round's fix missed entirely: SAME scope
    // (still recurring), only the currency changed. Must reach updateLine
    // WITHOUT an `isRecurring` key (so BudgetPlansDB.updateLine takes its
    // direct-currency-edit branch, not the scope-change one) and with the
    // raw amount untouched — the DB layer is what converts it now.
    it('forwards a direct currency-chip edit on an already-recurring line (no scope change), without converting', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [{
          id: 'l-eur', planId: null, amount: '250', label: 'Rent', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: true, currency: 'EUR',
        }],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-eur')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-l-eur'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      await fireEvent.press(getByTestId('mock-save-currency-only'));

      await waitFor(() => expect(mockPlans.updateLine).toHaveBeenCalled());
      expect(mockPlans.updateLine).toHaveBeenCalledWith('l-eur', expect.objectContaining({
        amount: '250', currency: 'USD',
      }), { fromMonth: THIS_MONTH });
      const updates = mockPlans.updateLine.mock.calls[0][1];
      expect(updates.isRecurring).toBeUndefined();
    });

    it('shows a translated error and does not save when updateLine rejects with exchange_rate_unavailable', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [{
          id: 'l-eur', planId: null, amount: '250', label: 'Rent', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: true, currency: 'EUR',
        }],
      });
      // BudgetPlansDB.updateLine throws this specific (untranslated) message
      // when no rate is available to convert through (see BudgetPlansDB.js).
      mockPlans.updateLine = jest.fn(async () => { throw new Error('exchange_rate_unavailable'); });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-eur')).toBeTruthy());
      await fireEvent.press(getByTestId('plan-line-l-eur'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      await fireEvent.press(getByTestId('mock-save-currency-only'));

      await waitFor(() => expect(mockShowDialog).toHaveBeenCalledWith(
        'error', 'exchange_rate_unavailable', expect.anything(),
      ));
      // The modal stays open on error (not silently closed) so the user can retry.
      expect(getByTestId('mock-line-modal')).toBeTruthy();
    });
  });

  describe('Allocated/remainder prefer planStatus once resolved (Bug 3, adversarial review)', () => {
    it('shows planStatus.totals.allocated/plannedRemainder instead of the local same-currency-only estimate', async () => {
      // The local `totals` memo SKIPS a recurring line whose currency differs
      // from the plan's (it can't convert without an async rate lookup) — so it
      // would compute allocated = 300 (missing the 100 EUR line) and remainder =
      // 1000 - 300 = 700. planStatus, which DOES convert it, says 410 / 590.
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [
          { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
          { id: 'l-eur', planId: null, amount: '100', label: 'Rent', comment: null, categoryId: 'cat2', toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: true, currency: 'EUR' },
        ],
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
          lines: [],
          totals: {
            expectedIncome: '1000.00', actualIncome: '0.00', allocated: '410.00',
            totalActual: '0.00', plannedRemainder: '590.00', actualRemainder: '1000.00',
          },
          unconvertible: [],
        }]]),
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      expect(getByTestId('plan-totals')).toHaveTextContent(/410 USD/);
      expect(getByTestId('plan-totals')).not.toHaveTextContent(/300 USD/);
      expect(getByTestId('plan-remainder')).toHaveTextContent(/590\.00/);
    });
  });

  // Regression: switching the header's currency chip to AMD left the whole tab
  // reading in the plan's stored currency. The section resolved its unit as
  // `plan.currency || currency`, so a plan created back when the only account
  // was in RUB pinned every figure to RUB whatever the chip said.
  describe('Display currency (host chip) wins over the plan\'s stored currency', () => {
    const planInRub = (extra = {}) => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'RUB', expectedIncome: '1000' }],
      lines: [{
        id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null,
        categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
      }],
      ...extra,
    });

    it('reports the chip currency, not the plan\'s, to the host header', async () => {
      planInRub();
      const onTotalsChange = jest.fn();
      const { getByTestId } = await renderSection(undefined, {
        currency: 'AMD', month: THIS_MONTH, onTotalsChange,
      });
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await waitFor(() => expect(onTotalsChange).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'AMD' }),
      ));
    });

    it('ignores a plan status still computed in the previous currency', async () => {
      // The context recomputes statuses in the newly picked currency, but that
      // is async: for a render or two the map still holds RUB figures. Printing
      // those beside rows already converted to AMD is exactly the mixed-units
      // bug the conversion exists to prevent — so the section falls back to its
      // own same-currency estimate (300) and hides the actual column entirely.
      planInRub({
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'RUB', convertAll: false,
          lines: [],
          totals: {
            expectedIncome: '1000.00', actualIncome: '0.00', allocated: '99999.00',
            totalActual: '88888.00', plannedRemainder: '-98999.00', actualRemainder: '0.00',
          },
          unconvertible: [],
        }]]),
      });
      // Allocated and actual are reported to the host rather than printed at the
      // bottom of the card, so this reads them where the host does.
      const onTotalsChange = jest.fn();
      const { getByTestId, queryByTestId } = await renderSection(undefined, {
        currency: 'AMD', month: THIS_MONTH, onTotalsChange,
      });
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      // The line has no currency of its own, so it is in the plan's stored RUB:
      // the local estimate is its AMD conversion (it used to be read as 300 AMD).
      const { fetchRatesToTarget, convertWithRateMap } = jest.requireActual('../../../app/services/OperationsDB');
      const rates = await fetchRatesToTarget(['RUB'], 'AMD');
      const expectedAllocated = convertWithRateMap('300', 'RUB', 'AMD', rates);
      expect(expectedAllocated).not.toBeNull();
      await waitFor(() => expect(onTotalsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ allocated: expectedAllocated, actual: null }),
      ));
      expect(onTotalsChange).not.toHaveBeenLastCalledWith(
        expect.objectContaining({ allocated: '99999.00' }),
      );
      // Nothing is printed in the card either — the totals row there is for
      // uncontrolled mode, where there is no host header to carry them.
      expect(queryByTestId('plan-totals')).toBeNull();
      expect(queryByTestId('plan-actual-total')).toBeNull();
    });

    it('uses a status once it arrives in the chip currency', async () => {
      planInRub({
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'AMD', convertAll: false,
          lines: [],
          totals: {
            expectedIncome: '1000.00', actualIncome: '0.00', allocated: '410.00',
            totalActual: '250.00', plannedRemainder: '590.00', actualRemainder: '750.00',
          },
          unconvertible: [],
        }]]),
      });
      const onTotalsChange = jest.fn();
      const { getByTestId } = await renderSection(undefined, {
        currency: 'AMD', month: THIS_MONTH, onTotalsChange,
      });
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      expect(onTotalsChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ allocated: '410.00', actual: '250.00' }),
      );
    });

    // With no RUB rate the row falls back to its stored figure, labelled with
    // the unit it is really in: the plan's RUB, not the screen's AMD.
    it('labels an unconvertible currency-less line with the plan currency', async () => {
      planInRub({
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'AMD', convertAll: false,
          lines: [{
            lineId: 'l1', broken: false, amount: '300', actual: '0', remaining: '300',
            percentage: 0, isExceeded: false, status: 'unconvertible',
          }],
          totals: {
            expectedIncome: '0', actualIncome: '0', allocated: '0',
            totalActual: '0', plannedRemainder: '0', actualRemainder: '0',
          },
          unconvertible: ['RUB'],
        }]]),
      });
      const { getByTestId } = await renderSection(undefined, { currency: 'AMD', month: THIS_MONTH });
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      expect(getByTestId('plan-line-l1')).toHaveTextContent(/300(\.00)? RUB/);
      expect(getByTestId('plan-line-l1')).not.toHaveTextContent(/300(\.00)? AMD/);
    });
  });

  describe('Totals freshness after a mutation (Fix 2, adversarial review round 2)', () => {
    // Mirrors Bug 3 above but from the OTHER direction: refreshPlanStatuses()
    // is fired-and-forgotten by the save/delete handlers (never awaited), so a
    // still-in-flight (or, as here, permanently stubbed no-op) status recompute
    // must not keep showing its now-stale totals once the user has saved —
    // this component's own `lines`/`plan` state is already fresh at that point.
    it('shows fresh local totals immediately after adding a line, not the stale planStatus', async () => {
      const staleStatus = {
        planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
        lines: [],
        totals: {
          expectedIncome: '1000.00', actualIncome: '0.00', allocated: '999.00',
          totalActual: '0.00', plannedRemainder: '1.00', actualRemainder: '1000.00',
        },
        unconvertible: [],
      };
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [],
        planStatuses: new Map([[THIS_MONTH, staleStatus]]),
      });
      // refreshPlanStatuses is a no-op jest.fn() in this test (setPlans's
      // default) — planStatus never actually changes, so the ONLY way the
      // totals row can stop showing 999.00/1.00 after the save is by no longer
      // trusting a stale planStatus.
      mockPlans.getLinesForMonth = jest.fn()
        .mockResolvedValueOnce([]) // initial mount load
        .mockResolvedValue([
          { id: 'l1', planId: 'p1', amount: '300', label: 'New', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
        ]);
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);

      // Before any mutation: the (not-yet-stale) planStatus totals show as-is.
      await waitFor(() => expect(getByTestId('plan-totals')).toHaveTextContent(/999 USD/));

      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-save-line'));
      await waitFor(() => expect(mockPlans.addLine).toHaveBeenCalled());

      // allocated = 300 (the new line), remainder = 1000 - 300 = 700 — the
      // fresh LOCAL estimate, not the stale planStatus's 999.00 / 1.00.
      await waitFor(() => expect(getByTestId('plan-totals')).toHaveTextContent(/300 USD/));
      expect(getByTestId('plan-totals')).not.toHaveTextContent(/999 USD/);
      expect(getByTestId('plan-remainder')).toHaveTextContent(/700\.00/);
    });

    it('shows fresh local totals immediately after deleting a line, not the stale planStatus', async () => {
      const staleStatus = {
        planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
        lines: [],
        totals: {
          expectedIncome: '1000.00', actualIncome: '0.00', allocated: '300.00',
          totalActual: '0.00', plannedRemainder: '700.00', actualRemainder: '1000.00',
        },
        unconvertible: [],
      };
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [
          { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
        ],
        planStatuses: new Map([[THIS_MONTH, staleStatus]]),
      });
      mockPlans.getLinesForMonth = jest.fn()
        .mockResolvedValueOnce([
          { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
        ])
        .mockResolvedValue([]); // after delete
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      await fireEvent.press(getByTestId('plan-line-l1'));
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      await fireEvent.press(getByTestId('mock-delete-line'));

      // allocated = 0, remainder = 1000 — fresh, not the stale 300.00 / 700.00.
      await waitFor(() => expect(getByTestId('plan-remainder')).toHaveTextContent(/1000\.00/));
      expect(getByTestId('plan-totals')).not.toHaveTextContent(/300 USD/);
    });
  });

  describe('Double-tap save race guard (Bug 4, adversarial review)', () => {
    it('ignores a second rapid line-save while the first ensurePlan()/addPlan() is still in flight', async () => {
      setPlans({ plans: [], lines: [] });
      let resolveAddPlan;
      mockPlans.addPlan = jest.fn(() => new Promise((resolve) => { resolveAddPlan = resolve; }));
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await openEditor(ref);
      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());

      // First tap: starts handleSaveLine, which sets the busy flag synchronously
      // before awaiting ensurePlan()/addPlan() (deliberately left unresolved).
      // Don't await the press itself — that would block on the whole handler,
      // including the still-pending addPlan() promise. Instead wait for the
      // observable side effect (addPlan actually invoked) as the signal that
      // busy=true has committed, matching how two real taps land on separate
      // event-loop turns milliseconds apart (never the same microtask).
      fireEvent.press(getByTestId('mock-save-line'));
      await waitFor(() => expect(mockPlans.addPlan).toHaveBeenCalledTimes(1));

      // Second tap while the first save is still in flight — must be a no-op.
      fireEvent.press(getByTestId('mock-save-line'));

      resolveAddPlan({ id: 'p1' });
      await waitFor(() => expect(mockPlans.addLine).toHaveBeenCalled());

      expect(mockPlans.addPlan).toHaveBeenCalledTimes(1);
    });

  });

  describe('Optimistic reorder (Bug 6, adversarial review)', () => {
    it('reflects a recurring-line move immediately, before reorderRecurringLines resolves', async () => {
      setPlans({
        plans: [],
        lines: [
          { id: 'l-a', planId: null, amount: '10', label: 'A', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: true, currency: 'USD' },
          { id: 'l-b', planId: null, amount: '20', label: 'B', comment: null, categoryId: 'cat2', toAccountId: null, sortOrder: 1, isBroken: false, isRecurring: true, currency: 'USD' },
        ],
      });
      // Held open across the assertions below — proves the visible order change
      // comes from the optimistic setLines(), not from awaiting this call +
      // reloadLines(). Released at the end of the test rather than left dangling:
      // a promise that never settles leaves React work in flight past teardown,
      // which corrupted every test that ran after this one.
      let releaseReorder;
      mockPlans.reorderRecurringLines = jest.fn(
        () => new Promise((resolve) => { releaseReorder = resolve; }),
      );
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-a')).toBeTruthy());
      // Before the move: l-a is first, so its action bar offers only "down".
      // (The bar omits a move that has nowhere to land — it used to be a pair
      // of chevrons whose disabled state said the same thing.)
      await longPressLine(getByTestId, 'l-a');
      expect(hasMenuAction(queryByTestId, 'move-up')).toBe(false);
      expect(hasMenuAction(queryByTestId, 'move-down')).toBe(true);

      await moveLine(getByTestId, 'l-a', 1);

      // reorderRecurringLines never resolves in this test, so reloadLines()
      // (which runs AFTER awaiting it) never runs either — the only way the
      // order below can have changed is the optimistic setLines() call that
      // happens BEFORE that await.
      await longPressLine(getByTestId, 'l-a');
      expect(hasMenuAction(queryByTestId, 'move-up')).toBe(true);
      expect(hasMenuAction(queryByTestId, 'move-down')).toBe(false);

      await act(async () => { releaseReorder(); });
    });
  });

  describe('Move double-tap race guard (Fix 3, adversarial review round 2)', () => {
    // Neither move handler had ANY double-tap guard before this fix — two fast
    // taps on the same arrow (both landing before reorderRecurringLines/
    // reorderLines resolves) could each read the same pre-move snapshot and
    // fire two overlapping, conflicting reorder calls.
    it('ignores a second rapid move tap on a recurring line while the first reorder is still in flight', async () => {
      setPlans({
        plans: [],
        lines: [
          { id: 'l-a', planId: null, amount: '10', label: 'A', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: true, currency: 'USD' },
          { id: 'l-b', planId: null, amount: '20', label: 'B', comment: null, categoryId: 'cat2', toAccountId: null, sortOrder: 1, isBroken: false, isRecurring: true, currency: 'USD' },
        ],
      });
      // Resolves on its own microtask (not manually controlled) — the two taps
      // below still land in the same synchronous JS task, before that microtask
      // runs, which is all the race needs; avoids leaving a manually-resolved
      // promise's continuation to settle at some unpredictable point relative
      // to test boundaries.
      mockPlans.reorderRecurringLines = jest.fn().mockResolvedValue(undefined);
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-a')).toBeTruthy());

      // Two taps in immediate succession (same JS task, before either resolves)
      // — a state-only guard would not catch this; only a synchronous ref does.
      // The button is grabbed once and pressed twice, which is what a real
      // double tap on one action does; re-opening the menu in between would
      // instead exercise the menu's own bounds check.
      await longPressLine(getByTestId, 'l-a');
      const moveDown = menuAction(getByTestId, 'move-down');
      await act(async () => {
        fireEvent.press(moveDown);
        fireEvent.press(moveDown);
      });

      await waitFor(() => expect(mockPlans.getLinesForMonth).toHaveBeenCalledTimes(2)); // mount + one reconcile

      expect(mockPlans.reorderRecurringLines).toHaveBeenCalledTimes(1);
    });

    it('ignores a second rapid move tap on a one-off line while the first reorder is still in flight', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [
          { id: 'l1', planId: 'p1', amount: '100', label: 'A', comment: null, categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false },
          { id: 'l2', planId: 'p1', amount: '200', label: 'B', comment: null, categoryId: 'cat2', toAccountId: null, sortOrder: 1, isBroken: false },
        ],
      });
      mockPlans.reorderLines = jest.fn().mockResolvedValue(undefined);
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      await longPressLine(getByTestId, 'l1');
      const moveDown = menuAction(getByTestId, 'move-down');
      await act(async () => {
        fireEvent.press(moveDown);
        fireEvent.press(moveDown);
      });

      await waitFor(() => expect(mockPlans.getLinesForMonth).toHaveBeenCalledTimes(2));

      expect(mockPlans.reorderLines).toHaveBeenCalledTimes(1);
    });
  });

  describe('Row density', () => {
    // Carries the retired template columns, as a row from a pre-removal
    // database would: they must change nothing about how it renders.
    const doneLine = {
      id: 'l-done', planId: null, amount: '300', label: 'Rent', comment: 'monthly',
      kind: 'expense', categoryId: 'cat1', toAccountId: null, accountId: 1, sortOrder: 0,
      isBroken: false, isRecurring: true, currency: 'USD',
      hasTemplate: true, lastExecutedMonth: THIS_MONTH,
    };
    const statusFor = (actual, amount, isExceeded) => new Map([[THIS_MONTH, {
      planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
      lines: [{
        lineId: 'l-done', broken: false, amount, actual,
        remaining: String(Number(amount) - Number(actual)), percentage: (actual / amount) * 100,
        isExceeded, status: isExceeded ? 'exceeded' : 'safe',
      }],
      totals: {
        expectedIncome: '1000.00', actualIncome: '0.00', allocated: amount,
        totalActual: actual, plannedRemainder: '700.00', actualRemainder: '1000.00',
      },
      unconvertible: [],
    }]]);

    // Regression: a row stamped `last_executed_month` used to collapse to a
    // single line — no bar, no pair, no comment, plus a check badge — because
    // "executed" meant its bar read 100% by construction. Nothing executes a
    // line any more, so a stale stamp is just data: the row is an ordinary
    // budget target and shows everything an ordinary target shows.
    it('renders a row carrying a stale execution stamp like any other', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [doneLine],
        planStatuses: statusFor('300', '300', false),
      });
      const { getByTestId, queryByTestId, getByText } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-done')).toBeTruthy());
      expect(getByTestId('plan-line-bar-l-done')).toBeTruthy();
      expect(getByTestId('plan-line-pair-l-done')).toBeTruthy();
      expect(getByText('monthly')).toBeTruthy();
      expect(queryByTestId('plan-line-check-l-done')).toBeNull();
      expect(queryByTestId('plan-line-pending-l-done')).toBeNull();
    });

    it('shows the bar on a row that went over target', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [doneLine],
        planStatuses: statusFor('420', '300', true),
      });
      const { getByTestId, getByText } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-done')).toBeTruthy());
      // Overspend is news; burying it under a state the user set by hand is how
      // a row stops being worth reading.
      expect(getByText('420 / 300')).toBeTruthy();
      expect(getByTestId('plan-line-bar-l-done')).toBeTruthy();
      expect(barOverColor(getByTestId, 'l-done')).toBe(COLORS.overspend);
    });

    // The bar carries the status now, in geometry: how much of the target is
    // gone is its length, and going PAST the target is a second segment beyond
    // the mark at 72% of the track. Colour was tried for both and could not
    // carry them — on a real month-end plan most rows are at or over target, so
    // tinting them all separated nothing, and the amber and red tints were
    // within a few units of each other at the alpha they were drawn with.
    const trackedLine = (id, actual, amount, isExceeded = false) => ({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
      lines: [{
        id, planId: 'p1', amount, label: 'Food', comment: null, kind: 'expense',
        categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
      }],
      planStatuses: new Map([[THIS_MONTH, {
        planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
        lines: [{
          lineId: id, broken: false, amount, actual,
          remaining: String(Number(amount) - Number(actual)),
          percentage: (Number(actual) / Number(amount)) * 100,
          isExceeded, status: isExceeded ? 'exceeded' : 'safe',
        }],
        totals: {
          expectedIncome: '1000.00', actualIncome: '0.00', allocated: amount,
          totalActual: actual, plannedRemainder: '0.00', actualRemainder: '0.00',
        },
        unconvertible: [],
      }]]),
    });

    const barOverColor = (getByTestId, id) =>
      StyleSheet.flatten(getByTestId(`plan-line-bar-${id}-over`).props.style).backgroundColor;
    const barFillColor = (getByTestId, id) =>
      StyleSheet.flatten(getByTestId(`plan-line-bar-${id}-plan`).props.style).backgroundColor;

    it('draws the bar without a second mark for the month, on any month', async () => {
      // A row's bar said two things at once: fill against target, and a tick for
      // how far through the month today is. The tick was dropped — on a screen
      // where every row draws a bar, a vertical per row is furniture, and the
      // one vertical left on the strip is the target boundary.
      setPlans(trackedLine('l-bar', '10', '100'));
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-bar-l-bar')).toBeTruthy());
      expect(queryByTestId('plan-line-bar-l-bar-pace')).toBeNull();
    });

    it('gives a line inside its target no signal colour at all', async () => {
      // 1% spent. The fill is a neutral material, not a grade: the only
      // saturated colour left on the screen is the segment past the target, so
      // an alarm on the row means one thing and reads at a glance.
      setPlans(trackedLine('l-calm', '1', '100'));
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-bar-l-calm')).toBeTruthy());
      const fill = barFillColor(getByTestId, 'l-calm');
      expect(fill).toContain(COLORS.mutedText);
      expect(fill).not.toContain(COLORS.warning);
      expect(fill).not.toContain(COLORS.overspend);
      expect(queryByTestId('plan-line-bar-l-calm-over')).toBeNull();
      expect(flatColor(getByTestId('plan-line-primary-l-calm'))).toBe(COLORS.text);
    });

    it('says how nearly spent a line is by length, not by tone', async () => {
      // 99% spent but not over. That used to be an amber wash indistinguishable
      // from the red one; it is now a fill that stops just short of the target
      // gap, with no overspend segment and no colour on the row.
      setPlans(trackedLine('l-ahead', '99', '100'));
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-bar-l-ahead')).toBeTruthy());
      expect(barFillColor(getByTestId, 'l-ahead')).not.toContain(COLORS.warning);
      expect(queryByTestId('plan-line-bar-l-ahead-over')).toBeNull();
    });

    it('spills a line past its target into the overspend segment', async () => {
      setPlans(trackedLine('l-over', '140', '100', true));
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-bar-l-over')).toBeTruthy());
      expect(barOverColor(getByTestId, 'l-over')).toBe(COLORS.overspend);
      // And the headline figure passes 100% in the same colour — the row's
      // "this budget is this full" is now "this budget is past full".
      expect(getByTestId('plan-line-primary-l-over')).toHaveTextContent('140%');
      expect(flatColor(getByTestId('plan-line-primary-l-over'))).toBe(COLORS.overspend);
    });

    it('has no add rows — the screen FAB owns adding', async () => {
      setPlans({ plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }], lines: [] });
      const { queryByTestId } = await renderSection();
      expect(queryByTestId('plan-add-line')).toBeNull();
      expect(queryByTestId('plan-add-income')).toBeNull();
    });
  });

  describe('Single-currency display', () => {
    // The screen is scoped to one selected currency, so no amount on it may be
    // printed in another. A recurring line that stores its own currency used to
    // render the STORED figure ("300000 AMD") directly above a progress bar built
    // from the converted one ("69000 / 69000" in RUB) — two units stacked with
    // nothing saying which was which. AMD→RUB is 0.23 in the bundled offline rate
    // table, so 300000 AMD is exactly the 69000 RUB the bar was already showing.
    const rubPlanWithAmdLine = () => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'RUB', expectedIncome: '450000' }],
      lines: [{
        id: 'l-amd', planId: null, amount: '300000', label: 'Rent', comment: null,
        kind: 'expense', categoryId: 'cat1', toAccountId: null, sortOrder: 0,
        isBroken: false, isRecurring: true, currency: 'AMD',
      }],
    });

    it('converts a foreign-currency line into the plan currency and prints no foreign code', async () => {
      rubPlanWithAmdLine();
      const { getByTestId } = await renderSection(undefined, { currency: 'RUB' });
      // 69000 RUB, as the compact magnitude a row prints.
      await waitFor(() => expect(getByTestId('plan-line-l-amd')).toHaveTextContent(/69K/));
      expect(getByTestId('plan-line-l-amd')).not.toHaveTextContent(/300/);
      expect(getByTestId('plan-line-l-amd')).not.toHaveTextContent(/AMD/);
    });

    it('counts a converted line in the local allocated total instead of skipping it', async () => {
      rubPlanWithAmdLine();
      const { getByTestId } = await renderSection(undefined, { currency: 'RUB' });
      // The local estimate used to skip any line whose currency differed from the
      // plan's, so this row contributed 0 and the remainder read the full 450000.
      await waitFor(() => expect(getByTestId('plan-totals')).toHaveTextContent(/69K RUB/));
      expect(getByTestId('plan-remainder')).toHaveTextContent(/381000/);
    });

  });

  describe('Unconvertible recurring line (Bug 5, adversarial review)', () => {
    it('shows the line\'s own currency/amount instead of mislabeling it as the plan currency', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [{
          id: 'l-jpy', planId: null, amount: '10000', label: 'Rent Tokyo', comment: null,
          categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false,
          isRecurring: true, currency: 'JPY',
        }],
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
          lines: [{
            lineId: 'l-jpy', broken: false, amount: '10000', actual: '0', remaining: '10000',
            percentage: 0, isExceeded: false, status: 'unconvertible',
          }],
          totals: {
            expectedIncome: '1000.00', actualIncome: '0.00', allocated: '0.00',
            totalActual: '0.00', plannedRemainder: '1000.00', actualRemainder: '1000.00',
          },
          unconvertible: ['JPY'],
        }]]),
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-unconvertible-l-jpy')).toBeTruthy());
      // The screen is single-currency, so the amount column normally prints a
      // bare number in the plan currency. This is the one exception: with no rate
      // there is nothing to convert, so the row keeps the stored figure AND its
      // own code — a labelled foreign number is honest, an unlabelled one is not.
      // The warning sub-row just explains it, without repeating the amount.
      expect(getByTestId('plan-line-l-jpy')).toHaveTextContent(/10000 JPY/);
      expect(getByTestId('plan-line-unconvertible-l-jpy'))
        .toHaveTextContent(/graphs_currencies_not_converted/);
      // Not rendered as a normal progress bar (which would mislabel it as USD).
      expect(queryByTestId('plan-line-broken-l-jpy')).toBeNull();
    });
  });
  // The former Planned tab's mechanics — swipe to execute / mark done / undo, and
  // the badges that tracked that state — are gone: operations are captured
  // automatically from bank notifications, so nothing runs a budget line. What
  // remains is the tracking, and a line still holding the retired columns must
  // render exactly like one that never had them.
  describe('Retired executable templates', () => {
    it('offers no execute, mark-done or undo affordance on any row', async () => {
      setPlans({ plans: [], lines: [LEGACY_TEMPLATE_LINE] });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      expect(queryByTestId('plan-line-execute-l-tpl')).toBeNull();
      expect(queryByTestId('plan-line-done-l-tpl')).toBeNull();
      expect(queryByTestId('plan-line-undo-l-tpl')).toBeNull();
    });

    it('draws no template badge, stamped or not', async () => {
      setPlans({
        plans: [],
        lines: [
          LEGACY_TEMPLATE_LINE,
          { ...LEGACY_TEMPLATE_LINE, id: 'l-stamped', lastExecutedMonth: THIS_MONTH },
        ],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      expect(queryByTestId('plan-line-pending-l-tpl')).toBeNull();
      expect(queryByTestId('plan-line-check-l-stamped')).toBeNull();
    });

    // The accessibility label used to spell out the template state alongside the
    // scope ("recurring, pending_execution"). Only what the row still shows is
    // named: its figures and its scope.
    it('names only the figures and the scope for a screen reader', async () => {
      setPlans({ plans: [], lines: [LEGACY_TEMPLATE_LINE] });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      const label = getByTestId('plan-line-l-tpl').props.accessibilityLabel;
      expect(label).toContain('recurring');
      expect(label).not.toContain('pending_execution');
      expect(label).not.toContain('done');
    });

    // The pending-out / done / pending-in strip that used to sit above the card
    // is gone. It was the old Planned tab's header, and on the merged Budgets
    // screen every figure it carried is already stated below it.
    it('has no template summary strip above the card', async () => {
      setPlans({
        plans: [],
        lines: [
          LEGACY_TEMPLATE_LINE,
          {
            ...LEGACY_TEMPLATE_LINE, id: 'l-inc', kind: 'income', label: 'Salary', amount: '220000',
            categoryId: null, accountId: 2, lastExecutedMonth: THIS_MONTH,
          },
        ],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      expect(queryByTestId('planned-summary-strip')).toBeNull();
      expect(queryByTestId('summary-done-count')).toBeNull();
      expect(queryByTestId('summary-pending-out')).toBeNull();
      expect(queryByTestId('summary-pending-in')).toBeNull();
      expect(queryByTestId('summary-progress-bar')).toBeNull();
    });
  });

  describe('Income lines (Budgets v3 phase 3)', () => {
    it('sums income lines into the expected income shown in the income header', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: [
          { id: 'i1', planId: 'p1', amount: '220', label: 'Salary', comment: null, kind: 'income', categoryId: null, toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: false, currency: null },
          { id: 'i2', planId: 'p1', amount: '180', label: 'Advance', comment: null, kind: 'income', categoryId: null, toAccountId: null, sortOrder: 1, isBroken: false, isRecurring: false, currency: null },
          { id: 'l1', planId: 'p1', amount: '300', label: 'Groceries', comment: null, kind: 'expense', categoryId: 'cat1', toAccountId: null, sortOrder: 2, isBroken: false, isRecurring: false, currency: null },
        ],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-i1')).toBeTruthy());
      // Expected income = 220 + 180 = 400; income lines are NOT allocations, so
      // allocated stays 300 and the remainder is 100.
      expect(getByTestId('plan-income-total')).toHaveTextContent(/400 USD/);
      expect(getByTestId('plan-totals')).toHaveTextContent(/300 USD/);
      expect(getByTestId('plan-remainder')).toHaveTextContent(/100\.00/);
    });

    it('falls back to the stored expected income of the plan when there are no income lines', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
        lines: [],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-income-total')).toBeTruthy());
      expect(getByTestId('plan-income-total')).toHaveTextContent(/1K USD/);
    });

    it('renders no progress bar for an income line', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: [
          { id: 'i1', planId: 'p1', amount: '220', label: 'Salary', comment: null, kind: 'income', categoryId: null, toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: false, currency: null },
        ],
        planStatuses: new Map([[THIS_MONTH, {
          planId: 'p1', month: THIS_MONTH, currency: 'USD', convertAll: false,
          lines: [{ lineId: 'i1', broken: false, amount: '220', actual: '0', remaining: '220', percentage: 0, isExceeded: false, status: 'income' }],
          totals: {
            expectedIncome: '220.00', actualIncome: '150.00', allocated: '0.00',
            totalActual: '0.00', plannedRemainder: '220.00', actualRemainder: '150.00',
          },
          unconvertible: [],
        }]]),
      });
      const { getByTestId, queryByText } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-i1')).toBeTruthy());
      expect(queryByText('0 / 220')).toBeNull();
      expect(getByTestId('plan-income-total')).toHaveTextContent(/150 \/ 220 USD/);
    });
  });
  describe('Long-press action menu', () => {
    // Long-pressing a budget used to open a "Select an action" dialog listing the
    // row's name — the same actions, one step removed from the thing they act on.
    // The row is now lifted above a blurred backdrop with an icon bar floating
    // over it, exactly as an operation row already behaved.
    const LINE = {
      id: 'l1', planId: 'p1', amount: '100', label: 'Books', comment: null, kind: 'expense',
      categoryId: 'cat1', toAccountId: null, sortOrder: 0, isBroken: false, isRecurring: false,
      currency: 'USD',
    };
    const withLine = (line = LINE) => setPlans({
      plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '1000' }],
      lines: [line],
    });

    it('opens the action bar instead of a dialog, and offers no move for a lone row', async () => {
      withLine();
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());

      await longPressLine(getByTestId, 'l1');

      expect(getByTestId('plan-action-menu-backdrop')).toBeTruthy();
      expect(getByTestId('plan-action-edit')).toBeTruthy();
      expect(getByTestId('plan-action-delete')).toBeTruthy();
      // A single line has nowhere to move to, so neither move action is offered.
      expect(hasMenuAction(queryByTestId, 'move-up')).toBe(false);
      expect(hasMenuAction(queryByTestId, 'move-down')).toBe(false);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('opens the line editor from the menu', async () => {
      withLine();
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await longPressLine(getByTestId, 'l1');

      await act(async () => { fireEvent.press(menuAction(getByTestId, 'edit')); });

      await waitFor(() => expect(getByTestId('mock-line-modal')).toBeTruthy());
      expect(capturedModalProps.line.id).toBe('l1');
    });

    it('dismisses the menu once an action has run', async () => {
      withLine();
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await longPressLine(getByTestId, 'l1');

      await act(async () => { fireEvent.press(menuAction(getByTestId, 'edit')); });

      expect(queryByTestId('plan-action-menu-backdrop')).toBeNull();
    });

    it('dismisses on a backdrop tap without acting', async () => {
      withLine();
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await longPressLine(getByTestId, 'l1');

      await act(async () => { fireEvent.press(getByTestId('plan-action-menu-backdrop')); });

      expect(queryByTestId('plan-action-menu-backdrop')).toBeNull();
      expect(queryByTestId('mock-line-modal')).toBeNull();
      expect(mockPlans.deleteLine).not.toHaveBeenCalled();
    });

    it('still confirms before deleting a line', async () => {
      withLine();
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await longPressLine(getByTestId, 'l1');

      await act(async () => { fireEvent.press(menuAction(getByTestId, 'delete')); });

      expect(mockShowDialog).toHaveBeenCalledWith(
        'delete_allocation', 'delete_allocation_confirm', expect.anything(),
      );
      expect(mockPlans.deleteLine).not.toHaveBeenCalled();
      const confirm = mockShowDialog.mock.calls.at(-1)[2].find(b => b.style === 'destructive');
      await act(async () => { confirm.onPress(); });
      expect(mockPlans.deleteLine).toHaveBeenCalledWith('l1', { fromMonth: THIS_MONTH });
    });

    // Execute / mark-done / undo are gone from the menu with the feature itself,
    // on the current month and every other — a line still carrying the retired
    // columns gets edit, move and delete, the same as any other row.
    it('offers no execution actions for a line with the retired template columns', async () => {
      setPlans({ plans: [], lines: [LEGACY_TEMPLATE_LINE] });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      await longPressLine(getByTestId, 'l-tpl');

      expect(hasMenuAction(queryByTestId, 'execute')).toBe(false);
      expect(hasMenuAction(queryByTestId, 'done')).toBe(false);
      expect(hasMenuAction(queryByTestId, 'undo')).toBe(false);
      expect(getByTestId('plan-action-edit')).toBeTruthy();
    });

    it('offers no undo for a line stamped as executed this month either', async () => {
      setPlans({ plans: [], lines: [{ ...LEGACY_TEMPLATE_LINE, lastExecutedMonth: THIS_MONTH }] });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-tpl')).toBeTruthy());
      await longPressLine(getByTestId, 'l-tpl');

      expect(hasMenuAction(queryByTestId, 'undo')).toBe(false);
      expect(getByTestId('plan-action-edit')).toBeTruthy();
    });

    it('names the shortened labels in full for a screen reader', async () => {
      withLine();
      const { getByTestId, getByLabelText } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l1')).toBeTruthy());
      await longPressLine(getByTestId, 'l1');

      // The bar has room for one word per button; the phrase goes to the label.
      expect(getByLabelText('edit_allocation')).toBeTruthy();
      expect(getByLabelText('delete_allocation')).toBeTruthy();
    });
  });

  describe('Line groups (migration 0022)', () => {
    const GROUP = { id: 'g1', label: 'Car', amount: null, currency: null, sortOrder: 0, isDerived: true };
    const groupedLines = () => ([
      {
        id: 'l-fuel', planId: 'p1', amount: '300', label: 'Fuel', comment: null, kind: 'expense',
        categoryId: 'cat1', categoryIds: ['cat1'], toAccountId: null, sortOrder: 0, isBroken: false,
        isRecurring: false, currency: null, groupId: 'g1',
      },
      {
        id: 'l-parking', planId: 'p1', amount: '120', label: 'Parking', comment: null, kind: 'expense',
        categoryId: 'cat2', categoryIds: ['cat2'], toAccountId: null, sortOrder: 1, isBroken: false,
        isRecurring: false, currency: null, groupId: 'g1',
      },
      {
        id: 'l-loose', planId: 'p1', amount: '50', label: 'Books', comment: null, kind: 'expense',
        categoryId: 'cat1', categoryIds: ['cat1'], toAccountId: null, sortOrder: 2, isBroken: false,
        isRecurring: false, currency: null, groupId: null,
      },
    ]);

    it('renders a group header with the sum of its lines on one tinted block with them', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      await expandGroup(getByTestId, 'g1');

      // Derived budget: 300 + 120, formatted compactly like every other figure.
      expect(getByTestId('plan-group-g1')).toHaveTextContent(/420/);
      // The header and both children sit on one tinted block. An indent alone was
      // a small offset that read as a typo beside a full-width sibling; the
      // ungrouped line is outside the block.
      const envelope = getByTestId('plan-envelope-g1');
      expect(StyleSheet.flatten(envelope.props.style).backgroundColor)
        .toBe(envelopeTint(envelopeHue(0)));
      const inside = within(envelope);
      expect(inside.getByTestId('plan-group-g1')).toBeTruthy();
      expect(inside.getByTestId('plan-line-l-fuel')).toBeTruthy();
      expect(inside.getByTestId('plan-line-l-parking')).toBeTruthy();
      expect(inside.queryByTestId('plan-line-l-loose')).toBeNull();
      expect(getByTestId('plan-line-l-loose')).toBeTruthy();
    });

    // The tint is drawn behind the rows, so a row lifted out by a long press
    // would otherwise lose it and read as a loose allocation.
    it('keeps the tint under a row the action menu lifts out of the group', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      await expandGroup(getByTestId, 'g1');

      // The test renderer measures nothing, and without a rect no copy is drawn.
      const measure = jest.spyOn(overlayGeometry, 'measureAnchorRect')
        .mockImplementation((row, host, onMeasured) => onMeasured({ x: 0, y: 100, width: 300, height: 50 }));
      try {
        await longPressLine(getByTestId, 'l-fuel');

        const tint = getByTestId('plan-lifted-tint', { includeHiddenElements: true });
        expect(StyleSheet.flatten(tint.props.style).backgroundColor).toBe(envelopeTint(envelopeHue(0)));
        expect(within(tint).getByTestId('plan-line-lifted-l-fuel', { includeHiddenElements: true })).toBeTruthy();
      } finally {
        measure.mockRestore();
      }
    });

    it('counts a custom group budget in the month total instead of its children', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [{ ...GROUP, amount: '500', currency: 'USD', isDerived: false }],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());

      // 500 (the override) + 50 (the ungrouped line) — NOT 300 + 120 + 50.
      expect(getByTestId('plan-totals')).toHaveTextContent(/550 USD/);
      expect(getByTestId('plan-group-g1')).toHaveTextContent(/500/);
    });

    it('leaves the month total alone for a derived group', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      expect(getByTestId('plan-totals')).toHaveTextContent(/470 USD/);
    });

    it('shows a group only in months where it has a line', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: [groupedLines()[2]],
        groups: [GROUP],
      });
      const { queryByTestId, getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-line-l-loose')).toBeTruthy());
      expect(queryByTestId('plan-group-g1')).toBeNull();
    });

    it('opens the group editor from the long-press action menu', async () => {
      // Editing moved off the tap, which folds the envelope now — the menu is
      // where every other whole-row action already lived.
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      await longPressGroup(getByTestId, 'g1');
      await act(async () => { fireEvent.press(menuAction(getByTestId, 'edit')); });
      await waitFor(() => expect(getByTestId('plan-group-modal')).toBeTruthy());
      expect(getByTestId('plan-group-name').props.value).toBe('Car');
    });

    describe('closing the group editor', () => {
      const openEditor = async () => {
        setPlans({
          plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
          lines: groupedLines(),
          groups: [GROUP],
        });
        const view = await renderSection();
        await waitFor(() => expect(view.getByTestId('plan-group-g1')).toBeTruthy());
        await longPressGroup(view.getByTestId, 'g1');
        await act(async () => { fireEvent.press(menuAction(view.getByTestId, 'edit')); });
        await waitFor(() => expect(view.getByTestId('plan-group-modal')).toBeTruthy());
        mockShowDialog.mockClear();
        return view;
      };

      it('closes at once when nothing was changed', async () => {
        const { getByText, queryByTestId } = await openEditor();
        await act(async () => { fireEvent.press(getByText('cancel')); });
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(queryByTestId('plan-group-modal')).toBeNull();
      });

      it('asks before it loses a new name', async () => {
        const { getByText, getByTestId, queryByTestId } = await openEditor();
        await act(async () => { fireEvent.changeText(getByTestId('plan-group-name'), 'Garage'); });
        await act(async () => { fireEvent.press(getByText('cancel')); });
        expect(mockShowDialog.mock.calls.at(-1)[0]).toBe('discard_changes_title');
        expect(getByTestId('plan-group-name').props.value).toBe('Garage');

        const discard = mockShowDialog.mock.calls.at(-1)[2].find(b => b.style === 'destructive');
        await act(async () => { discard.onPress(); });
        expect(queryByTestId('plan-group-modal')).toBeNull();
        expect(mockPlans.updateLineGroup).not.toHaveBeenCalled();
      });

      it('does not ask about an amount that is switched off again', async () => {
        const { getByText, getByTestId, queryByTestId } = await openEditor();
        const toggle = () => act(async () => { fireEvent.press(getByTestId('plan-group-custom-toggle')); });
        await toggle();
        await act(async () => { fireEvent.changeText(getByTestId('plan-group-amount'), '900'); });
        await toggle();
        await act(async () => { fireEvent.press(getByText('cancel')); });
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(queryByTestId('plan-group-modal')).toBeNull();
      });
    });

    it('confirms before deleting a group from the action menu', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      await longPressGroup(getByTestId, 'g1');

      await act(async () => { fireEvent.press(menuAction(getByTestId, 'delete')); });

      expect(mockShowDialog).toHaveBeenCalledWith(
        'delete_group', 'delete_group_confirm', expect.anything(),
      );
      expect(mockPlans.deleteLineGroup).not.toHaveBeenCalled();
      const confirm = mockShowDialog.mock.calls.at(-1)[2].find(b => b.style === 'destructive');
      await act(async () => { confirm.onPress(); });
      expect(mockPlans.deleteLineGroup).toHaveBeenCalledWith('g1');
    });

    it('offers no move actions to an only envelope', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const { getByTestId, queryByTestId } = await renderSection();
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      await longPressGroup(getByTestId, 'g1');

      expect(hasMenuAction(queryByTestId, 'move-up')).toBe(false);
      expect(hasMenuAction(queryByTestId, 'move-down')).toBe(false);
    });

    describe('Folding', () => {
      const planWithGroup = () => setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });

      it('folds every envelope by default, keeping the header and its figures', async () => {
        // The header carries the whole budget — its figure, its actual, its bar
        // — so the rows under it are detail, and a plan of five envelopes was
        // forty rows of scrolling for five numbers.
        planWithGroup();
        const { getByTestId, queryByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        expect(queryByTestId('plan-line-l-fuel')).toBeNull();
        expect(queryByTestId('plan-line-l-parking')).toBeNull();
        expect(getByTestId('plan-group-g1')).toHaveTextContent(/420/);
        // An ungrouped line belongs to no envelope, so nothing folds it away.
        expect(getByTestId('plan-line-l-loose')).toBeTruthy();
      });

      it('unfolds and refolds an envelope on tap', async () => {
        planWithGroup();
        const { getByTestId, queryByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());

        await expandGroup(getByTestId, 'g1');
        expect(getByTestId('plan-line-l-fuel')).toBeTruthy();
        expect(getByTestId('plan-line-l-parking')).toBeTruthy();

        await expandGroup(getByTestId, 'g1');
        expect(queryByTestId('plan-line-l-fuel')).toBeNull();
      });

      it('says which state it is in on the folder glyph and to a screen reader', async () => {
        planWithGroup();
        const { getByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        expect(getByTestId('plan-group-folder-g1')).toHaveTextContent('folder');
        expect(getByTestId('plan-group-g1').props.accessibilityState.expanded).toBe(false);
        expect(getByTestId('plan-group-g1').props.accessibilityHint).toBe('expand_group');

        await expandGroup(getByTestId, 'g1');
        expect(getByTestId('plan-group-folder-g1')).toHaveTextContent('folder-open');
        expect(getByTestId('plan-group-g1').props.accessibilityState.expanded).toBe(true);
        expect(getByTestId('plan-group-g1').props.accessibilityHint).toBe('collapse_group');
      });

      it('remembers which envelopes were left open', async () => {
        planWithGroup();
        const { getByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        await expandGroup(getByTestId, 'g1');
        expect(mockSetJsonPreference).toHaveBeenLastCalledWith('budget_expanded_groups', ['g1']);

        await expandGroup(getByTestId, 'g1');
        expect(mockSetJsonPreference).toHaveBeenLastCalledWith('budget_expanded_groups', []);
      });

      it('restores a stored open envelope on load', async () => {
        planWithGroup();
        mockGetJsonPreference.mockResolvedValue(['g1']);
        const { getByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-line-l-fuel')).toBeTruthy());
        expect(getByTestId('plan-group-g1').props.accessibilityState.expanded).toBe(true);

        // A restored backup brings its own.
        mockGetJsonPreference.mockResolvedValue([]);
        await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
        await waitFor(() => expect(getByTestId('plan-group-g1').props.accessibilityState.expanded).toBe(false));
      });

      it('writes nothing back before the stored state has been read', async () => {
        // The initial (empty) set must never race the read and clobber it.
        planWithGroup();
        const { getByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        expect(mockSetJsonPreference).not.toHaveBeenCalled();
      });

      it('does not undo a tap that landed while the stored state was loading', async () => {
        planWithGroup();
        let resolveStored;
        mockGetJsonPreference.mockReturnValue(new Promise((resolve) => { resolveStored = resolve; }));
        const { getByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        await expandGroup(getByTestId, 'g1');
        // The stored state says "everything folded" and arrives second — the
        // tap is the newer statement of the two.
        await act(async () => { resolveStored([]); });
        expect(getByTestId('plan-line-l-fuel')).toBeTruthy();
      });

      it('keeps everything folded when the stored preference is unusable', async () => {
        planWithGroup();
        mockGetJsonPreference.mockResolvedValue('not-an-array');
        const { getByTestId, queryByTestId } = await renderSection();
        await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
        expect(queryByTestId('plan-line-l-fuel')).toBeNull();
      });
    });

    it('carries the picked group through to the saved line', async () => {
      setPlans({
        plans: [{ id: 'p1', month: THIS_MONTH, currency: 'USD', expectedIncome: '0' }],
        lines: groupedLines(),
        groups: [GROUP],
      });
      const ref = React.createRef();
      const { getByTestId } = await renderSection(ref);
      await waitFor(() => expect(getByTestId('plan-group-g1')).toBeTruthy());
      // The stubbed editor is what a real pick would produce: the group travels
      // on the same payload as every other field of the line.
      await act(async () => { ref.current.openAddLine(); });
      await waitFor(() => expect(getByTestId('mock-save-grouped-line')).toBeTruthy());
      await act(async () => { fireEvent.press(getByTestId('mock-save-grouped-line')); });
      expect(mockPlans.addLine).toHaveBeenCalledWith('p1', expect.objectContaining({ groupId: 'g1' }));
    });
  });
});
