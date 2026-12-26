import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import DonutWithLegend from '../../../app/components/graphs/DonutWithLegend';
import { CENTER, ICON_RADIUS } from '../../../app/utils/donutRing';

jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: jest.fn(() => ({ hideBalances: false })),
}));

jest.mock('../../../app/services/haptics', () => ({ selection: jest.fn() }));

const data = [
  { name: 'Food', categoryId: 'food', order: 0, amount: 600, color: '#7c83fd', icon: 'food', hasChildren: true },
  { name: 'Car', categoryId: 'car', order: 1, amount: 400, color: '#fd7c7c', icon: 'car', hasChildren: false },
];

const props = {
  data,
  title: 'Expenses',
  currency: 'USD',
  language: 'en',
  colors: { surface: '#ffffff', text: '#111111', mutedText: '#666666', border: '#e6e6e6', selected: '#dde7ff' },
  t: (key) => (key === 'compared_with_period' ? 'vs {period}' : key),
  introKey: 1,
  periodKey: '2026-12',
  onItemPress: jest.fn(),
};

const pickFood = (view) => fireEvent.press(view.getByTestId('donut-chart'), {
  nativeEvent: { locationX: CENTER, locationY: CENTER + ICON_RADIUS },
});
const marked = (view, name) => !!view.queryByTestId(`legend-picked-${name}`);
const picked = (view) => marked(view, 'Food');

describe('DonutWithLegend', () => {
  beforeEach(() => jest.clearAllMocks());

  it('marks the category picked on the donut in the legend', async () => {
    const view = await render(<DonutWithLegend {...props} />);
    expect(picked(view)).toBe(false);

    await pickFood(view);
    expect(picked(view)).toBe(true);
    expect(marked(view, 'Car')).toBe(false);

    await pickFood(view);
    expect(picked(view)).toBe(false);
  });

  it('still opens a category from its row', async () => {
    const view = await render(<DonutWithLegend {...props} />);

    await fireEvent.press(view.getByLabelText('view_details_for Car'));

    expect(props.onItemPress).toHaveBeenCalledWith('car');
    expect(picked(view)).toBe(false);
  });

  it('keeps the pick when the same period gets new figures', async () => {
    const view = await render(<DonutWithLegend {...props} />);
    await pickFood(view);

    await view.rerender(<DonutWithLegend {...props} data={data.map((item) => ({ ...item, amount: item.amount + 5 }))} />);

    expect(picked(view)).toBe(true);
  });

  it.each([
    ['the period changes', { periodKey: '2026-11' }],
    ['the currency changes', { currency: 'EUR' }],
    ['the tab is opened anew', { introKey: 2 }],
    ['the category is gone', { data: data.slice(1) }],
  ])('lets the pick go when %s', async (_, change) => {
    const view = await render(<DonutWithLegend {...props} />);
    await pickFood(view);
    expect(view.getAllByText('Food')).toHaveLength(2);

    await view.rerender(<DonutWithLegend {...props} {...change} />);

    // The name is back to the legend alone, if it is anywhere.
    expect(view.queryAllByText('Food').length).toBeLessThan(2);
  });

  it('words the comparison for the hole', async () => {
    const view = await render(
      <DonutWithLegend {...props} comparison={{ change: '-12%', period: 'Nov 1–26' }} />,
    );

    expect(view.getByText('-12%')).toBeTruthy();
    expect(view.getByText('vs Nov 1–26')).toBeTruthy();
  });
});
