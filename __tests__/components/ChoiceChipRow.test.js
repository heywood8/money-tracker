import React from 'react';
import { render, fireEvent, within } from '@testing-library/react-native';
import ChoiceChipRow from '../../app/components/ChoiceChipRow';

const colors = { text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee' };

const OPTIONS = [
  { value: 1, label: '1' },
  { value: 100, label: '100', accessibilityLabel: 'per hundred' },
];

const setup = async (props = {}) => render(
  <ChoiceChipRow
    options={OPTIONS}
    selected={1}
    onSelect={jest.fn()}
    colors={colors}
    testIDPrefix="amount"
    {...props}
  />,
);

describe('ChoiceChipRow', () => {
  it('renders a chip per option under the host prefix', async () => {
    const { getByTestId } = await setup();
    expect(within(getByTestId('amount-1')).getByText('1')).toBeTruthy();
    expect(within(getByTestId('amount-100')).getByText('100')).toBeTruthy();
  });

  it('marks and checks only the selected chip', async () => {
    const { getByTestId } = await setup();
    expect(getByTestId('amount-1').props.accessibilityState.selected).toBe(true);
    expect(within(getByTestId('amount-1')).getByTestId('icon-check')).toBeTruthy();
    expect(getByTestId('amount-100').props.accessibilityState.selected).toBe(false);
    expect(within(getByTestId('amount-100')).queryByTestId('icon-check')).toBeNull();
  });

  it('reports the tapped value with its own type', async () => {
    const onSelect = jest.fn();
    const { getByTestId } = await setup({ onSelect });
    await fireEvent.press(getByTestId('amount-100'));
    expect(onSelect).toHaveBeenCalledWith(100);
  });

  it('reads the label to a screen reader unless told otherwise', async () => {
    const { getByTestId } = await setup();
    expect(getByTestId('amount-1').props.accessibilityLabel).toBe('1');
    expect(getByTestId('amount-100').props.accessibilityLabel).toBe('per hundred');
  });

  describe('multi-select', () => {
    it('marks every chosen chip as a checked checkbox', async () => {
      const { getByTestId } = await setup({ selected: undefined, selectedValues: [1, 100] });
      ['amount-1', 'amount-100'].forEach((id) => {
        expect(getByTestId(id).props.accessibilityRole).toBe('checkbox');
        expect(getByTestId(id).props.accessibilityState).toEqual({ checked: true });
        expect(within(getByTestId(id)).getByTestId('icon-check')).toBeTruthy();
      });
    });

    it('leaves the others unchecked and reports every tap', async () => {
      const onSelect = jest.fn();
      const { getByTestId } = await setup({ selectedValues: [100], onSelect });

      expect(getByTestId('amount-1').props.accessibilityState).toEqual({ checked: false });
      await fireEvent.press(getByTestId('amount-100'));
      await fireEvent.press(getByTestId('amount-1'));

      expect(onSelect.mock.calls).toEqual([[100], [1]]);
    });

    it('takes precedence over a single selection', async () => {
      const { getByTestId } = await setup({ selected: 1, selectedValues: [] });
      expect(getByTestId('amount-1').props.accessibilityState).toEqual({ checked: false });
    });
  });

  describe('on one line', () => {
    const CODES = ['AMD', 'RUB', 'USD', 'TRY'];
    const layout = (width) => ({ nativeEvent: { layout: { width } } });

    // Labels of 30 make chips of 56 (padding and border), 76 with the check.
    const setupLine = async ({ rowWidth, ...props }) => {
      const onMore = jest.fn();
      const element = (extra) => (
        <ChoiceChipRow
          options={CODES.map((code) => ({ value: code, label: code }))}
          selected="AMD"
          onSelect={jest.fn()}
          onMore={onMore}
          moreLabel="More"
          moreAccessibilityLabel="More currencies"
          colors={colors}
          testIDPrefix="cur"
          {...props}
          {...extra}
        />
      );
      const view = await render(element());
      const labels = [...CODES, 'More'].map((label) => (
        view.getByText(label, { includeHiddenElements: true })
      ));
      await fireEvent(view.getByTestId('cur-row'), 'layout', layout(rowWidth));
      for (const label of labels) await fireEvent(label, 'layout', layout(30));
      const shown = () => CODES.filter((code) => view.queryByTestId(`cur-${code}`));
      return { ...view, onMore, shown, update: (extra) => view.rerender(element(extra)) };
    };

    it('has no "more" chip when everything fits', async () => {
      const { shown, queryByTestId } = await setupLine({ rowWidth: 400 });
      expect(shown()).toEqual(CODES);
      expect(queryByTestId('cur-more', { includeHiddenElements: true })).toBeNull();
    });

    it('replaces what does not fit with "more", which reports its tap', async () => {
      const { shown, getByTestId, onMore } = await setupLine({ rowWidth: 210 });
      expect(shown()).toEqual(['AMD', 'RUB']);
      expect(getByTestId('cur-more').props.accessibilityLabel).toBe('More currencies');
      await fireEvent.press(getByTestId('cur-more'));
      expect(onMore).toHaveBeenCalledTimes(1);
    });

    it('brings a selected value that was left out onto the line', async () => {
      const { shown, update, getByTestId } = await setupLine({ rowWidth: 210 });
      await update({ selected: 'TRY' });
      expect(shown()).toEqual(['AMD', 'TRY']);
      expect(getByTestId('cur-more')).toBeTruthy();
    });

    it('keeps "more" in reach on a row too narrow for anything else', async () => {
      const { shown, getByTestId } = await setupLine({ rowWidth: 120 });
      expect(shown()).toEqual([]);
      expect(getByTestId('cur-more')).toBeTruthy();
    });

    it('refits when the row changes its width', async () => {
      const { shown, getByTestId } = await setupLine({ rowWidth: 210 });
      await fireEvent(getByTestId('cur-row'), 'layout', layout(400));
      expect(shown()).toEqual(CODES);
    });
  });
});
