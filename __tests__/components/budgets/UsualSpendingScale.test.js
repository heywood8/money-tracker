import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import UsualSpendingScale from '../../../app/components/budgets/UsualSpendingScale';

const colors = { border: '#ccc', mutedText: '#666', primary: '#00aa88', text: '#111' };
const strings = {
  budget_usual_range: 'usually {range}',
  budget_usual_about: 'about the same as usual',
  budget_usual_more: '{percent}% more than usual',
  budget_usual_less: '{percent}% less than usual',
};
const usual = { usual: 240, low: 210, high: 262, scaleMax: 400, amounts: [210, 238, 245, 229, 262, 242] };

const renderScale = (props) => render(
  <UsualSpendingScale
    usual={usual}
    amount="180"
    currency="USD"
    language="en"
    colors={colors}
    t={(key) => strings[key] ?? key}
    {...props}
  />,
);
const labelOf = (view) => view.getByTestId('usual-spending').props.accessibilityLabel;

describe('UsualSpendingScale', () => {
  it('has a dot for every month, at its place', async () => {
    const view = await renderScale();

    const dots = view.getAllByTestId('usual-spending-month');
    expect(dots).toHaveLength(6);
    expect(StyleSheet.flatten(dots[0].props.style).left).toBe('52.5%');
  });

  it.each([
    ['180', '25% less than usual'],
    ['320', '33% more than usual'],
    ['250', 'about the same as usual'],
  ])('says how %s compares', async (amount, text) => {
    const view = await renderScale({ amount });

    expect(view.getByText(text)).toBeTruthy();
    expect(view.getByTestId('usual-spending-marker')).toBeTruthy();
    expect(labelOf(view)).toBe(`usually $210–262, ${text}`);
  });

  it('shows only the usual range before an amount is typed', async () => {
    const view = await renderScale({ amount: '' });

    expect(view.queryByTestId('usual-spending-marker')).toBeNull();
    expect(labelOf(view)).toBe('usually $210–262');
  });

  it('keeps its place unseen while other figures load', async () => {
    const view = await renderScale({ isLoading: true });

    const scale = view.getByTestId('usual-spending', { includeHiddenElements: true });
    expect(StyleSheet.flatten(scale.props.style).opacity).toBe(0);
    expect(scale.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('keeps the label of a range near the edge inside', async () => {
    const view = await renderScale({ usual: { ...usual, low: 0, high: 60 } });

    expect(StyleSheet.flatten(view.getByText('usually $0.00–60.00').props.style).left).toBe('25%');
  });
});
