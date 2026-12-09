import React from 'react';
import { Animated } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import FacetSheet from '../../../app/components/search/FacetSheet';
import { FACET_CLEARS } from '../../../app/utils/searchFacets';
import { __setReduceMotionForTests } from '../../../app/utils/reducedMotion';

jest.mock('../../../app/services/haptics', () => ({
  selection: jest.fn(),
}));

jest.mock('../../../app/components/ModalBlurOverlay', () => () => null);

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee', card: '#fff', delete: '#f00',
    },
  }),
}));

jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (k) => k }),
}));

const mockDisplaySettings = { hideBalances: false };
jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => mockDisplaySettings,
}));

// The global mock renders a bare host element and drops its props; this one hands
// the change handler back so the date pickers can be driven.
let pickerProps = null;
jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLib = require('react');
  return {
    __esModule: true,
    default: (props) => {
      pickerProps = props;
      return ReactLib.createElement('DateTimePicker');
    },
  };
});

const colors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  inputBackground: '#fafafa',
  glassBorder: '#eeeeee',
  primary: '#2196f3',
  primaryStrong: '#0d47a1',
  primaryFill: '#1565c0',
  onPrimaryFill: '#ffffff',
  text: '#000000',
  mutedText: '#666666',
  border: '#e0e0e0',
};

const BLANK = {
  text: '',
  types: [],
  accountIds: [],
  categoryIds: [],
  labels: [],
  dateRange: { startDate: null, endDate: null },
  amountRange: { min: null, max: null },
};

const STRINGS = { facet_show: 'Show', facet_show_count: 'Show {count}' };
const t = (key) => STRINGS[key] || key;

const ACCOUNTS = [
  { id: 'a1', name: 'Card', balance: '100', currency: 'USD' },
  { id: 'a2', name: 'Cash', balance: '50', currency: 'USD' },
];

const renderSheet = (facet, props = {}) => render(
  <FacetSheet
    facet={facet}
    onClose={jest.fn()}
    searchState={BLANK}
    onChange={jest.fn()}
    resultCount={14}
    hasActiveSearch
    accounts={ACCOUNTS}
    colors={colors}
    t={t}
    language="en"
    {...props}
  />,
);

describe('FacetSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pickerProps = null;
    __setReduceMotionForTests(true);
  });

  afterEach(() => {
    __setReduceMotionForTests(false);
  });

  describe('visibility', () => {
    it('renders nothing while no facet is open', async () => {
      const { queryByTestId } = await renderSheet(null);
      expect(queryByTestId('facet-show')).toBeNull();
    });

    it('titles the sheet with the facet', async () => {
      const { getByText } = await renderSheet('type');
      expect(getByText('operation_type')).toBeTruthy();
    });
  });

  describe('footer', () => {
    it('says how many operations match on the primary button', async () => {
      const { getByTestId } = await renderSheet('type', { resultCount: 14 });
      expect(getByTestId('facet-show')).toHaveTextContent('Show 14');
      expect(getByTestId('facet-show').props.accessibilityLabel).toBe('Show 14');
    });

    it('says plain "Show" while nothing is applied, instead of counting the unfiltered list', async () => {
      const { getByTestId } = await renderSheet('type', { hasActiveSearch: false, resultCount: 40 });
      expect(getByTestId('facet-show')).toHaveTextContent(/^Show$/);
    });

    it('announces a changed count politely', async () => {
      const { getByTestId } = await renderSheet('type');
      expect(getByTestId('facet-show').props.accessibilityLiveRegion).toBe('polite');
    });

    it('closes the sheet from the primary button, keeping the changes made', async () => {
      const onClose = jest.fn();
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('type', { onClose, onChange });

      await act(async () => { fireEvent.press(getByTestId('type-option-expense')); });
      await act(async () => { fireEvent.press(getByTestId('facet-show')); });

      expect(onChange).toHaveBeenCalledWith({ types: ['expense'] });
      expect(onClose).toHaveBeenCalledTimes(1);
      // Closing applies nothing further: the changes were live.
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('resets only its facet', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('type', {
        onChange,
        searchState: { ...BLANK, text: 'taxi', types: ['expense'], accountIds: ['a1'] },
      });

      await act(async () => { fireEvent.press(getByTestId('facet-reset')); });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(FACET_CLEARS.type);
    });

    it('disables reset while its facet holds nothing', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('type', { onChange, searchState: { ...BLANK, accountIds: ['a1'] } });

      await act(async () => { fireEvent.press(getByTestId('facet-reset')); });

      expect(onChange).not.toHaveBeenCalled();
      expect(getByTestId('facet-reset').props.accessibilityState.disabled).toBe(true);
    });
  });

  describe('Period', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 11, 9, 12, 0, 0));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const pick = async (preset) => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('period', { onChange });
      await act(async () => { fireEvent.press(getByTestId(`period-preset-${preset}`)); });
      return onChange;
    };

    it('offers the four presets', async () => {
      const { getByTestId } = await renderSheet('period');
      ['this_month', 'last_month', 'last_30_days', 'this_year'].forEach((preset) => {
        expect(getByTestId(`period-preset-${preset}`)).toHaveTextContent(`period_${preset}`);
      });
    });

    it('applies "Last month" as the previous calendar month', async () => {
      expect(await pick('last_month')).toHaveBeenCalledWith({
        dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' },
      });
    });

    it('applies "This month" as the whole current month', async () => {
      expect(await pick('this_month')).toHaveBeenCalledWith({
        dateRange: { startDate: '2026-12-01', endDate: '2026-12-31' },
      });
    });

    it('applies "Last 30 days" including today', async () => {
      expect(await pick('last_30_days')).toHaveBeenCalledWith({
        dateRange: { startDate: '2026-11-10', endDate: '2026-12-09' },
      });
    });

    it('applies "This year" as the full year', async () => {
      expect(await pick('this_year')).toHaveBeenCalledWith({
        dateRange: { startDate: '2026-01-01', endDate: '2026-12-31' },
      });
    });

    it('marks the preset the range equals as selected', async () => {
      const { getByTestId } = await renderSheet('period', {
        searchState: { ...BLANK, dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' } },
      });

      expect(getByTestId('period-preset-last_month').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('period-preset-this_month').props.accessibilityState.selected).toBe(false);
    });

    it('marks nothing as selected for a stale preset range', async () => {
      // "This month" applied in November, read in December.
      const { getByTestId } = await renderSheet('period', {
        searchState: { ...BLANK, dateRange: { startDate: '2026-10-01', endDate: '2026-10-31' } },
      });

      ['this_month', 'last_month', 'last_30_days', 'this_year'].forEach((preset) => {
        expect(getByTestId(`period-preset-${preset}`).props.accessibilityState.selected).toBe(false);
      });
    });

    describe('custom range', () => {
      it('sets the From date a confirmed pick chooses, and keeps the To date', async () => {
        const onChange = jest.fn();
        const { getByTestId } = await renderSheet('period', {
          onChange,
          searchState: { ...BLANK, dateRange: { startDate: null, endDate: '2026-10-20' } },
        });
        await act(async () => { fireEvent.press(getByTestId('period-custom-start')); });
        expect(pickerProps).not.toBeNull();

        await act(async () => { pickerProps.onChange({ type: 'set' }, new Date(2026, 9, 5)); });

        expect(onChange).toHaveBeenCalledWith({ dateRange: { startDate: '2026-10-05', endDate: '2026-10-20' } });
      });

      it('sets the To date independently of the From date', async () => {
        const onChange = jest.fn();
        const { getByTestId } = await renderSheet('period', { onChange });
        await act(async () => { fireEvent.press(getByTestId('period-custom-end')); });

        await act(async () => { pickerProps.onChange({ type: 'set' }, new Date(2026, 9, 20)); });

        expect(onChange).toHaveBeenCalledWith({ dateRange: { startDate: null, endDate: '2026-10-20' } });
      });

      it('leaves the range alone when the picker is cancelled', async () => {
        const onChange = jest.fn();
        const { getByTestId } = await renderSheet('period', { onChange });
        await act(async () => { fireEvent.press(getByTestId('period-custom-start')); });

        // A cancelled Android picker still reports the date it opened on.
        await act(async () => { pickerProps.onChange({ type: 'dismissed' }, new Date()); });

        expect(onChange).not.toHaveBeenCalled();
      });

      it('shows the dates already chosen', async () => {
        const { getByTestId } = await renderSheet('period', {
          searchState: { ...BLANK, dateRange: { startDate: '2026-10-05', endDate: '2026-10-20' } },
        });

        expect(getByTestId('period-custom-start')).toHaveTextContent(/10\/5\/2026/);
        expect(getByTestId('period-custom-end')).toHaveTextContent(/10\/20\/2026/);
      });
    });
  });

  describe('Type', () => {
    it('toggles each type on and off, keeping the others', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('type', {
        onChange,
        searchState: { ...BLANK, types: ['expense'] },
      });

      await act(async () => { fireEvent.press(getByTestId('type-option-income')); });
      expect(onChange).toHaveBeenLastCalledWith({ types: ['expense', 'income'] });

      await act(async () => { fireEvent.press(getByTestId('type-option-expense')); });
      expect(onChange).toHaveBeenLastCalledWith({ types: [] });
    });

    it('exposes the selected state of each type', async () => {
      const { getByTestId } = await renderSheet('type', { searchState: { ...BLANK, types: ['transfer'] } });

      expect(getByTestId('type-option-transfer').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('type-option-expense').props.accessibilityState.selected).toBe(false);
    });
  });

  describe('Amount', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('shows the amounts already applied', async () => {
      const { getByTestId } = await renderSheet('amount', {
        searchState: { ...BLANK, amountRange: { min: 5, max: 500 } },
      });

      expect(getByTestId('amount-min-input').props.value).toBe('5');
      expect(getByTestId('amount-max-input').props.value).toBe('500');
    });

    it('applies what is typed after a short pause, not on every keystroke', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '1');
      await fireEvent.changeText(getByTestId('amount-min-input'), '12');
      expect(onChange).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: 12, max: null } });
    });

    it('reads a decimal comma as a decimal point', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-max-input'), '1,5');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: null, max: 1.5 } });
    });

    it('treats a negative or unparsable entry as no bound', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', {
        onChange,
        searchState: { ...BLANK, amountRange: { min: 5, max: null } },
      });

      await fireEvent.changeText(getByTestId('amount-min-input'), '-3');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: null, max: null } });
    });

    it('applies at once on blur and on submit', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '7');
      await fireEvent(getByTestId('amount-min-input'), 'blur');

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: 7, max: null } });

      await fireEvent.changeText(getByTestId('amount-max-input'), '70');
      await fireEvent(getByTestId('amount-max-input'), 'submitEditing');

      expect(onChange).toHaveBeenLastCalledWith({ amountRange: { min: 7, max: 70 } });
    });

    it('does not send a value that is already applied', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', {
        onChange,
        searchState: { ...BLANK, amountRange: { min: 5, max: null } },
      });

      await fireEvent(getByTestId('amount-min-input'), 'blur');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not lose the last keystrokes when the sheet closes inside the pause', async () => {
      const onChange = jest.fn();
      const { getByTestId, rerender } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '42');
      expect(onChange).not.toHaveBeenCalled();
      await rerender(
        <FacetSheet
          facet={null}
          onClose={jest.fn()}
          searchState={BLANK}
          onChange={onChange}
          resultCount={0}
          hasActiveSearch
          accounts={ACCOUNTS}
          colors={colors}
          t={t}
        />,
      );

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: 42, max: null } });
    });

    it('empties the fields when the facet is reset from outside', async () => {
      const { getByTestId, rerender } = await renderSheet('amount', {
        searchState: { ...BLANK, amountRange: { min: 5, max: 500 } },
      });

      await rerender(
        <FacetSheet
          facet="amount"
          onClose={jest.fn()}
          searchState={BLANK}
          onChange={jest.fn()}
          resultCount={0}
          hasActiveSearch
          accounts={ACCOUNTS}
          colors={colors}
          t={t}
        />,
      );

      expect(getByTestId('amount-min-input').props.value).toBe('');
      expect(getByTestId('amount-max-input').props.value).toBe('');
    });

    it('hints the currency symbol when every account shares one currency', async () => {
      const { getAllByText } = await renderSheet('amount');
      expect(getAllByText('$').length).toBe(2);
    });

    it('shows no symbol when the accounts mix currencies', async () => {
      const { queryAllByText } = await renderSheet('amount', {
        accounts: [...ACCOUNTS, { id: 'a3', name: 'Euro', balance: '1', currency: 'EUR' }],
      });
      expect(queryAllByText('$').length).toBe(0);
    });
  });

  describe('Account', () => {
    it('toggles accounts on and off through the shared account grid', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', {
        onChange,
        searchState: { ...BLANK, accountIds: ['a1'] },
      });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a2')); });
      expect(onChange).toHaveBeenLastCalledWith({ accountIds: ['a1', 'a2'] });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      expect(onChange).toHaveBeenLastCalledWith({ accountIds: [] });
    });
  });

  describe('Category', () => {
    it('points to "Find by" until the category picker lands, and still resets', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('category', {
        onChange,
        searchState: { ...BLANK, categoryIds: ['c1'] },
      });

      expect(getByTestId('facet-category-hint')).toHaveTextContent('facet_category_hint');
      await act(async () => { fireEvent.press(getByTestId('facet-reset')); });
      expect(onChange).toHaveBeenCalledWith({ categoryIds: [] });
    });
  });

  describe('motion', () => {
    let springSpy;

    beforeEach(() => {
      springSpy = jest.spyOn(Animated, 'spring');
    });

    afterEach(() => {
      springSpy.mockRestore();
    });

    const openingSprings = () => springSpy.mock.calls.filter(([, config]) => config.toValue === 0);

    it('appears in place, without sliding, under "Remove animations"', async () => {
      __setReduceMotionForTests(true);
      await renderSheet('period');
      expect(openingSprings()).toHaveLength(0);
    });

    it('slides up otherwise', async () => {
      __setReduceMotionForTests(false);
      await renderSheet('period');
      expect(openingSprings().length).toBeGreaterThan(0);
    });
  });
});
