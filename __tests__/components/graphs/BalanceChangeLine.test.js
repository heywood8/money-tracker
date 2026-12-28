import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import BalanceChangeLine from '../../../app/components/graphs/BalanceChangeLine';

const colors = { mutedText: '#666666', income: '#00aa00', expense: '#aa0000' };
const strings = { balance_change_day: '{amount} on the day', net_worth_since: 'since {date}' };

const renderLine = (change, props = {}) => render(
  <BalanceChangeLine
    change={change}
    currency="USD"
    selectedYear={2024}
    selectedMonth={11}
    colors={colors}
    t={(key) => strings[key] ?? key}
    language="en"
    {...props}
  />,
);
const colorOf = (node) => StyleSheet.flatten(node.props.style).color;

describe('BalanceChangeLine', () => {
  it('says what the day changed and what has changed since the start', async () => {
    const view = await renderLine({ sinceDay: 1, sinceStart: '894.00', inDay: '-28.00' });

    expect(view.getByTestId('balance-change').props.accessibilityLabel)
      .toBe('-$28.00 on the day, +$894.00 since Dec 1');
    expect(colorOf(view.getByText('-$28.00 on the day'))).toBe(colors.expense);
    expect(colorOf(view.getByText(/\+\$894\.00 since Dec 1/))).toBe(colors.income);
  });

  it('shortens large amounts like the balance above it', async () => {
    const view = await renderLine({ sinceDay: 1, sinceStart: '-350400.00', inDay: '0.00' });

    expect(view.getByTestId('balance-change').props.accessibilityLabel)
      .toBe('$0.00 on the day, -$350K since Dec 1');
    expect(colorOf(view.getByText('$0.00 on the day'))).toBe(colors.mutedText);
  });

  it('gives no sign or colour to a change that rounds away', async () => {
    const view = await renderLine({ sinceDay: 1, sinceStart: '0.40', inDay: '-0.40' }, { currency: 'JPY' });

    expect(view.getByTestId('balance-change').props.accessibilityLabel)
      .toBe('¥0 on the day, ¥0 since Dec 1');
    expect(colorOf(view.getByText('¥0 on the day'))).toBe(colors.mutedText);
    expect(colorOf(view.getByText(/¥0 since Dec 1/))).toBe(colors.mutedText);
  });

  it('counts the year from January', async () => {
    const view = await renderLine({ sinceDay: 1, sinceStart: '50.00', inDay: null }, { selectedMonth: null });

    expect(view.getByTestId('balance-change').props.accessibilityLabel).toBe('+$50.00 since Jan 1');
  });

  it('keeps its place with nothing to say', async () => {
    const view = await renderLine(null);

    const line = view.getByTestId('balance-change');
    expect(StyleSheet.flatten(line.props.style).minHeight).toBeGreaterThan(0);
    expect(line.props.accessibilityLabel).toBeUndefined();
  });
});
