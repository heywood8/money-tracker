import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import FacetSheet from '../../../app/components/search/FacetSheet';
import { FACET_CLEARS } from '../../../app/utils/searchFacets';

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

  describe('haptics', () => {
    const haptics = require('../../../app/services/haptics');

    it('ticks when a type option is toggled', async () => {
      const { getByTestId } = await renderSheet('type');
      await fireEvent.press(getByTestId('type-option-expense'));
      expect(haptics.selection).toHaveBeenCalledTimes(1);
    });

    it('ticks when a period preset is picked, not when a custom date button is opened', async () => {
      const { getByTestId } = await renderSheet('period');
      await fireEvent.press(getByTestId('period-preset-this_month'));
      expect(haptics.selection).toHaveBeenCalledTimes(1);

      haptics.selection.mockClear();
      await fireEvent.press(getByTestId('period-custom-start'));
      expect(haptics.selection).not.toHaveBeenCalled();
    });
  });

  describe('body', () => {
    // The shell's scroll area has no bottom padding, so every body carries its own:
    // without it the last input or button is cut off flush at the bottom edge.
    it.each(['period', 'category', 'type', 'account', 'amount'])(
      'pads the bottom of the %s body so its last row is not clipped',
      async (facet) => {
        const { getByTestId } = await renderSheet(facet);
        const style = StyleSheet.flatten(getByTestId('facet-sheet-body').props.style);

        expect(style.paddingBottom).toBeGreaterThan(0);
      },
    );

    it('asks the shell for a divider above the footer only while the body scrolls', async () => {
      const { getByTestId } = await renderSheet('category');
      const line = () => StyleSheet.flatten(getByTestId('modal-shell-footer').props.style).borderTopColor;
      expect(line()).toBe('transparent');

      const scroll = getByTestId('modal-shell-scroll');
      await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 300 } } });
      await fireEvent(scroll, 'contentSizeChange', 300, 900);
      expect(line()).not.toBe('transparent');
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

    it('marks every preset the range equals when two coincide', async () => {
      // 30 November: "Last 30 days" is the whole of November, which is also "This month".
      jest.setSystemTime(new Date(2026, 10, 30, 12, 0, 0));
      const { getByTestId } = await renderSheet('period', {
        searchState: { ...BLANK, dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' } },
      });

      expect(getByTestId('period-preset-this_month').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('period-preset-last_30_days').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('period-preset-last_month').props.accessibilityState.selected).toBe(false);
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

      it('clears To when a From is picked after it, so the range is never empty', async () => {
        const onChange = jest.fn();
        const { getByTestId } = await renderSheet('period', {
          onChange,
          searchState: { ...BLANK, dateRange: { startDate: '2026-10-05', endDate: '2026-10-20' } },
        });
        await act(async () => { fireEvent.press(getByTestId('period-custom-start')); });

        await act(async () => { pickerProps.onChange({ type: 'set' }, new Date(2026, 10, 2)); });

        expect(onChange).toHaveBeenCalledWith({ dateRange: { startDate: '2026-11-02', endDate: null } });
      });

      it('clears From when a To is picked before it', async () => {
        const onChange = jest.fn();
        const { getByTestId } = await renderSheet('period', {
          onChange,
          searchState: { ...BLANK, dateRange: { startDate: '2026-10-05', endDate: '2026-10-20' } },
        });
        await act(async () => { fireEvent.press(getByTestId('period-custom-end')); });

        await act(async () => { pickerProps.onChange({ type: 'set' }, new Date(2026, 8, 1)); });

        expect(onChange).toHaveBeenCalledWith({ dateRange: { startDate: null, endDate: '2026-09-01' } });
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

      await fireEvent.changeText(getByTestId('amount-max-input'), '12,50');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenLastCalledWith({ amountRange: { min: null, max: 12.5 } });
    });

    it('reads a grouping comma as thousands: "1,000" is 1000, not 1', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '1,000');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: 1000, max: null } });
    });

    it('reads "0,500" as a half, not five hundred', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '0,500');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenCalledWith({ amountRange: { min: 0.5, max: null } });
    });

    it('swaps a minimum above the maximum once the field is left, and the fields follow', async () => {
      const onChange = jest.fn();
      const { getByTestId, rerender } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '500');
      await fireEvent.changeText(getByTestId('amount-max-input'), '50');
      await fireEvent(getByTestId('amount-max-input'), 'blur');

      expect(onChange).toHaveBeenLastCalledWith({ amountRange: { min: 50, max: 500 } });

      await rerender(
        <FacetSheet
          facet="amount"
          onClose={jest.fn()}
          searchState={{ ...BLANK, amountRange: { min: 50, max: 500 } }}
          onChange={onChange}
          resultCount={0}
          hasActiveSearch
          accounts={ACCOUNTS}
          colors={colors}
          t={t}
        />,
      );
      expect(getByTestId('amount-min-input').props.value).toBe('50');
      expect(getByTestId('amount-max-input').props.value).toBe('500');
    });

    it('does not swap while a maximum is still being typed over a larger minimum', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('amount', {
        onChange,
        searchState: { ...BLANK, amountRange: { min: 50, max: null } },
      });

      await fireEvent.changeText(getByTestId('amount-max-input'), '1');
      await act(async () => { jest.advanceTimersByTime(300); });

      expect(onChange).toHaveBeenLastCalledWith({ amountRange: { min: 50, max: 1 } });
    });

    it('swaps when the sheet closes with the bounds the wrong way round', async () => {
      const onChange = jest.fn();
      const { getByTestId, rerender } = await renderSheet('amount', { onChange });

      await fireEvent.changeText(getByTestId('amount-min-input'), '500');
      await fireEvent.changeText(getByTestId('amount-max-input'), '50');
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

      expect(onChange).toHaveBeenLastCalledWith({ amountRange: { min: 50, max: 500 } });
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
    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => { jest.useRealTimers(); });

    const settle = () => act(async () => { jest.advanceTimersByTime(300); });

    it('toggles accounts on and off through the shared account grid', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', {
        onChange,
        searchState: { ...BLANK, accountIds: ['a1'] },
      });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a2')); });
      await settle();
      expect(onChange).toHaveBeenLastCalledWith({ accountIds: ['a1', 'a2'] });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      await settle();
      expect(onChange).toHaveBeenLastCalledWith({ accountIds: ['a2'] });
    });

    it('shows each tap at once, but applies a burst of taps as one change', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', { onChange });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      await act(async () => { jest.advanceTimersByTime(100); });
      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a2')); });

      // Both are ticked in the grid; nothing has reached the search yet.
      expect(getByTestId('facet-account-option-a1').props.accessibilityState.checked).toBe(true);
      expect(getByTestId('facet-account-option-a2').props.accessibilityState.checked).toBe(true);
      expect(onChange).not.toHaveBeenCalled();

      await act(async () => { jest.advanceTimersByTime(299); });
      expect(onChange).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(1); });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ accountIds: ['a1', 'a2'] });
    });

    it('applies the last taps when the sheet closes inside the pause', async () => {
      const onChange = jest.fn();
      const { getByTestId, rerender } = await renderSheet('account', { onChange });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a2')); });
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

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ accountIds: ['a2'] });
      // ...and the timer that was waiting does not apply it a second time.
      await settle();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('applies nothing on close when nothing was tapped', async () => {
      const onChange = jest.fn();
      const { rerender } = await renderSheet('account', { onChange });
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
      expect(onChange).not.toHaveBeenCalled();
    });

    it('resets at once, dropping taps that were still waiting', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', {
        onChange,
        searchState: { ...BLANK, accountIds: ['a1'] },
      });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a2')); });
      await act(async () => { fireEvent.press(getByTestId('facet-reset')); });
      await settle();

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith({ accountIds: [] });
      expect(getByTestId('facet-account-option-a1').props.accessibilityState.checked).toBe(false);
      expect(getByTestId('facet-account-option-a2').props.accessibilityState.checked).toBe(false);
    });

    it('offers reset as soon as something is picked, and tells the search nothing if it holds nothing', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', { onChange });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      expect(getByTestId('facet-reset').props.accessibilityState.disabled).toBe(false);
      await act(async () => { fireEvent.press(getByTestId('facet-reset')); });
      await settle();

      expect(onChange).not.toHaveBeenCalled();
      expect(getByTestId('facet-account-option-a1').props.accessibilityState.checked).toBe(false);
    });

    it('does not reload the search for taps that cancel each other out', async () => {
      const onChange = jest.fn();
      const { getByTestId } = await renderSheet('account', { onChange });

      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      await act(async () => { fireEvent.press(getByTestId('facet-account-option-a1')); });
      await settle();

      expect(onChange).not.toHaveBeenCalled();
    });

    it('follows a change made outside the sheet (the chip\'s X)', async () => {
      const { getByTestId, rerender } = await renderSheet('account', {
        searchState: { ...BLANK, accountIds: ['a1'] },
      });
      expect(getByTestId('facet-account-option-a1').props.accessibilityState.checked).toBe(true);

      await rerender(
        <FacetSheet
          facet="account"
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

      expect(getByTestId('facet-account-option-a1').props.accessibilityState.checked).toBe(false);
    });
  });

  describe('Category', () => {
    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => { jest.useRealTimers(); });

    // Food > Groceries, Food > Cafe; Transport; Salary (income) and Bonus (income).
    const CATEGORIES = [
      { id: 'food', name: 'Food', type: 'folder', categoryType: 'expense', parentId: null },
      { id: 'groceries', name: 'Groceries', type: 'entry', categoryType: 'expense', parentId: 'food' },
      { id: 'cafe', name: 'Cafe', type: 'entry', categoryType: 'expense', parentId: 'food' },
      { id: 'transport', name: 'Transport', type: 'entry', categoryType: 'expense', parentId: null },
      { id: 'salary', name: 'Salary', type: 'entry', categoryType: 'income', parentId: null },
      { id: 'bonus', name: 'Bonus', type: 'entry', categoryType: 'income', parentId: null },
    ];
    const MANY = [
      ...CATEGORIES,
      ...Array.from({ length: 8 }, (_, i) => (
        { id: `extra-${i}`, name: `Extra ${i}`, type: 'entry', categoryType: 'expense', parentId: null }
      )),
    ];

    const settle = () => act(async () => { jest.advanceTimersByTime(300); });
    const press = (utils, testID) => act(async () => { fireEvent.press(utils.getByTestId(testID)); });
    const sheet = (props = {}) => renderSheet('category', { categories: CATEGORIES, ...props });

    describe('the Expense / Income switch', () => {
      it('opens on Expense with nothing chosen in the Type facet', async () => {
        const utils = await sheet();
        expect(utils.getByTestId('category-side-expense').props.accessibilityState.selected).toBe(true);
        expect(utils.getByTestId('category-side-income').props.accessibilityState.selected).toBe(false);
        expect(utils.getByTestId('facet-category-option-transport')).toBeTruthy();
        expect(utils.queryByTestId('facet-category-option-salary')).toBeNull();
      });

      it('opens on the side the Type facet holds when it holds exactly one', async () => {
        const utils = await sheet({ searchState: { ...BLANK, types: ['income'] } });
        expect(utils.getByTestId('category-side-income').props.accessibilityState.selected).toBe(true);
        expect(utils.getByTestId('facet-category-option-salary')).toBeTruthy();
        expect(utils.queryByTestId('facet-category-option-transport')).toBeNull();
      });

      it('opens on Expense when the Type facet holds both sides, and on the one side when Transfer joins it', async () => {
        const both = await sheet({ searchState: { ...BLANK, types: ['income', 'expense'] } });
        expect(both.getByTestId('category-side-expense').props.accessibilityState.selected).toBe(true);
        await both.unmount();

        const withTransfer = await sheet({ searchState: { ...BLANK, types: ['transfer', 'income'] } });
        expect(withTransfer.getByTestId('category-side-income').props.accessibilityState.selected).toBe(true);
      });

      it('opens on the side of the picks when the Type facet does not decide', async () => {
        const utils = await sheet({ searchState: { ...BLANK, categoryIds: ['salary'] } });

        expect(utils.getByTestId('category-side-income').props.accessibilityState.selected).toBe(true);
        expect(utils.getByTestId('facet-category-option-salary').props.accessibilityState.checked).toBe(true);
      });

      it('lets the Type facet decide over the picks', async () => {
        const utils = await sheet({ searchState: { ...BLANK, types: ['expense'], categoryIds: ['salary'] } });
        expect(utils.getByTestId('category-side-expense').props.accessibilityState.selected).toBe(true);
      });

      it('starts the other side at its top level, not inside the folder left behind', async () => {
        const utils = await sheet();

        await press(utils, 'facet-category-option-food');
        expect(utils.getByTestId('facet-category-option-breadcrumb')).toBeTruthy();
        await press(utils, 'category-side-income');

        expect(utils.getByTestId('facet-category-option-salary')).toBeTruthy();
        expect(utils.queryByTestId('facet-category-option-breadcrumb')).toBeNull();
        expect(utils.queryByTestId('facet-category-option-back')).toBeNull();
      });

      it('shows the other side on a tap, and a side with picks says how many', async () => {
        const utils = await sheet({ searchState: { ...BLANK, categoryIds: ['salary', 'bonus', 'cafe'] } });
        expect(utils.getByTestId('category-side-expense')).toHaveTextContent('expense · 1');
        expect(utils.getByTestId('category-side-income')).toHaveTextContent('income · 2');
        expect(utils.getByTestId('category-side-income').props.accessibilityLabel).toBe('income · 2');

        await press(utils, 'category-side-income');

        expect(utils.getByTestId('category-side-income').props.accessibilityState.selected).toBe(true);
        expect(utils.getByTestId('facet-category-option-salary').props.accessibilityState.checked).toBe(true);
      });

      it('keeps picks from both sides together, whichever side is showing', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange });

        await press(utils, 'facet-category-option-transport');
        await press(utils, 'category-side-income');
        await press(utils, 'facet-category-option-salary');
        await press(utils, 'category-side-expense');

        // Switching back, the first pick is still ticked.
        expect(utils.getByTestId('facet-category-option-transport').props.accessibilityState.checked).toBe(true);
        await settle();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ categoryIds: ['transport', 'salary'] });
      });
    });

    describe('system back', () => {
      const back = (utils) => act(async () => {
        fireEvent(utils.getByTestId('facet-sheet-body'), 'requestClose');
      });

      it('leaves the folder first, and the sheet after it', async () => {
        const onClose = jest.fn();
        const utils = await sheet({ onClose });
        await press(utils, 'facet-category-option-food');
        expect(utils.getByTestId('facet-category-option-groceries')).toBeTruthy();

        await back(utils);
        expect(utils.getByTestId('facet-category-option-transport')).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();

        await back(utils);
        expect(onClose).toHaveBeenCalledTimes(1);
      });

      it('closes the sheet once the folder is gone with its side', async () => {
        const onClose = jest.fn();
        const utils = await sheet({ onClose });
        await press(utils, 'facet-category-option-food');
        await press(utils, 'category-side-income');

        await back(utils);
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    });

    describe('picking', () => {
      it('toggles a category on and off, as a multi-select grid', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange });

        await press(utils, 'facet-category-option-transport');
        expect(utils.getByTestId('facet-category-option-transport').props.accessibilityState.checked).toBe(true);
        await settle();
        expect(onChange).toHaveBeenLastCalledWith({ categoryIds: ['transport'] });

      });

      it('applies the removal of a category that was already applied', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange, searchState: { ...BLANK, categoryIds: ['transport'] } });

        await press(utils, 'facet-category-option-transport');
        expect(utils.getByTestId('facet-category-option-transport').props.accessibilityState.checked).toBe(false);
        await settle();

        expect(onChange).toHaveBeenCalledWith({ categoryIds: [] });
      });

      it('picks a folder as a whole from inside it, and keeps its place in the tree', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange });

        // A tap on the folder walks in; the "whole category" chip inside picks it.
        await press(utils, 'facet-category-option-food');
        expect(onChange).not.toHaveBeenCalled();
        expect(utils.getByTestId('facet-category-option-breadcrumb')).toHaveTextContent('Food');
        await press(utils, 'facet-category-option-whole-food');
        await settle();

        expect(onChange).toHaveBeenCalledWith({ categoryIds: ['food'] });
        expect(utils.getByTestId('facet-category-option-whole-food').props.accessibilityState.checked).toBe(true);
      });

      it('applies a burst of taps as one change', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange });

        await press(utils, 'facet-category-option-transport');
        await press(utils, 'facet-category-option-food');
        await press(utils, 'facet-category-option-groceries');
        await press(utils, 'facet-category-option-cafe');
        expect(onChange).not.toHaveBeenCalled();
        await settle();

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ categoryIds: ['transport', 'groceries', 'cafe'] });
      });

      it('applies the last taps when the sheet closes inside the pause', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange });
        await press(utils, 'facet-category-option-transport');

        await utils.rerender(
          <FacetSheet
            facet={null}
            onClose={jest.fn()}
            searchState={BLANK}
            onChange={onChange}
            resultCount={0}
            hasActiveSearch
            categories={CATEGORIES}
            colors={colors}
            t={t}
          />,
        );

        expect(onChange).toHaveBeenCalledWith({ categoryIds: ['transport'] });
        await settle();
        expect(onChange).toHaveBeenCalledTimes(1);
      });

      it('searches the whole tree once a side has many categories', async () => {
        const utils = await sheet({ categories: MANY });

        await fireEvent.changeText(utils.getByTestId('facet-category-search'), 'extra 3');

        expect(utils.getByTestId('facet-category-option-extra-3')).toBeTruthy();
        expect(utils.queryByTestId('facet-category-option-extra-4')).toBeNull();
      });

      it('offers no search field for a short list', async () => {
        const utils = await sheet();
        expect(utils.queryByTestId('facet-category-search')).toBeNull();
      });
    });

    describe('reset', () => {
      it('clears the category facet only, from either side', async () => {
        const onChange = jest.fn();
        const utils = await sheet({
          onChange,
          searchState: { ...BLANK, text: 'taxi', categoryIds: ['transport', 'salary'] },
        });

        await press(utils, 'facet-reset');

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ categoryIds: [] });
        expect(utils.getByTestId('facet-category-option-transport').props.accessibilityState.checked).toBe(false);
      });
    });

    describe('with only Transfer in the Type facet', () => {
      const TRANSFER = { ...BLANK, types: ['transfer'] };

      it('shows a hint instead of the switch and the grid', async () => {
        const utils = await sheet({ searchState: TRANSFER });

        expect(utils.getByTestId('facet-category-transfer-only')).toHaveTextContent(/facet_category_transfer_only$/);
        expect(utils.queryByTestId('category-side-expense')).toBeNull();
        expect(utils.queryByTestId('category-side-income')).toBeNull();
        expect(utils.queryByTestId('facet-category-option-transport')).toBeNull();
      });

      it('has nothing to reset while no category is set', async () => {
        const utils = await sheet({ searchState: TRANSFER });
        expect(utils.getByTestId('facet-reset').props.accessibilityState.disabled).toBe(true);
      });

      it('still resets a category filter that now matches nothing', async () => {
        const onChange = jest.fn();
        const utils = await sheet({ onChange, searchState: { ...TRANSFER, categoryIds: ['transport'] } });

        expect(utils.getByTestId('facet-reset').props.accessibilityState.disabled).toBe(false);
        await press(utils, 'facet-reset');

        expect(onChange).toHaveBeenCalledWith({ categoryIds: [] });
      });

      it('shows the grid again once another type is in the facet', async () => {
        const utils = await sheet({ searchState: { ...TRANSFER, types: ['transfer', 'expense'] } });

        expect(utils.queryByTestId('facet-category-transfer-only')).toBeNull();
        expect(utils.getByTestId('facet-category-option-transport')).toBeTruthy();
      });
    });
  });
});
