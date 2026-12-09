import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, within } from '@testing-library/react-native';
import SearchInsightCard from '../../../app/components/operations/SearchInsightCard';
import { FONT_SIZE, HEIGHTS, SPACING } from '../../../app/styles/designTokens';
import { INSIGHT_MONTHS } from '../../../app/utils/searchInsight';

const colors = {
  surface: '#fff',
  border: '#ddd',
  text: '#111',
  mutedText: '#666',
  primary: '#007AFF',
  expense: '#5a3030',
  income: '#4a8a4a',
};

const t = (key) => ({
  operations_count: 'Transactions: {count}',
  operations_insight_months: 'Last 6 months',
  month_short_june: 'Jun',
  month_short_july: 'Jul',
  month_short_august: 'Aug',
  month_short_september: 'Sep',
  month_short_october: 'Oct',
  month_short_november: 'Nov',
}[key] || key);

const months = (amounts) => ['06', '07', '08', '09', '10', '11'].map((m, i) => ({
  key: `2026-${m}`,
  year: 2026,
  month: Number(m) - 1,
  amount: amounts[i],
}));

const insight = (overrides = {}) => ({
  count: 4,
  totals: { expense: { RUB: '2040' }, income: {} },
  chart: { type: 'expense', currency: 'RUB', months: months(['2400', '2900', '0', '3500', '3180', '2040']) },
  ...overrides,
});

const renderCard = (props = {}) => render(
  <SearchInsightCard
    insight={insight()}
    colors={colors}
    t={t}
    language="en"
    onReset={jest.fn()}
    {...props}
  />,
);

describe('SearchInsightCard', () => {
  it('does not name the search: the facet chip does, so the card has no title row', async () => {
    const { queryByTestId } = await renderCard();
    expect(queryByTestId('search-insight-title')).toBeNull();
  });

  it('shows the count through the shared translation', async () => {
    const { getByTestId } = await renderCard();
    expect(getByTestId('search-insight-count')).toHaveTextContent('Transactions: 4');
  });

  it('signs expenses with a minus and income with a plus, each in its colour', async () => {
    const { getByTestId, getByText } = await renderCard({
      insight: insight({ totals: { expense: { USD: '12.5' }, income: { USD: '100' } } }),
    });
    expect(getByTestId('search-insight-totals')).toHaveTextContent(/-\$12\.50\s+\+\$100\.00/);
    expect(StyleSheet.flatten(getByText(/-\$12\.50/).props.style).color).toBe(colors.expense);
    expect(StyleSheet.flatten(getByText(/\+\$100\.00/).props.style).color).toBe(colors.income);
  });

  it('leaves the totals out when nothing was summed (transfers only)', async () => {
    const { queryByTestId } = await renderCard({
      insight: insight({ totals: { expense: {}, income: {} }, chart: null }),
    });
    expect(queryByTestId('search-insight-totals')).toBeNull();
  });

  it('keeps the current bar in the series blue whatever the accent is', async () => {
    const { getByTestId } = await renderCard({ colors: { ...colors, primary: '#C8641A' } });
    const style = StyleSheet.flatten(getByTestId('search-insight-bar-2026-11').props.style);

    expect(style.backgroundColor).toBe('#007AFF');
  });

  it('draws one bar per month, the current one in the series blue and the tallest at full height', async () => {
    const { getByTestId } = await renderCard();
    const style = (key) => StyleSheet.flatten(getByTestId(`search-insight-bar-${key}`).props.style);

    expect(style('2026-11').backgroundColor).toBe('#007AFF');
    expect(style('2026-10').backgroundColor).toBe(colors.mutedText);
    expect(style('2026-09').height).toBe(36);
    expect(style('2026-08').height).toBe(2); // an empty month keeps a stub
    expect(style('2026-11').height).toBe(Math.round((2040 / 3500) * 36));
  });

  it('reads the period, the months and their amounts to a screen reader', async () => {
    const { getByTestId } = await renderCard();
    const label = getByTestId('search-insight-chart').props.accessibilityLabel;
    expect(label).toMatch(/^Last 6 months: Jun .*2,400/);
    expect(label).toMatch(/Nov .*2,040$/);
  });

  it('captions the bars with the period they cover, muted and on one line', async () => {
    const { getByTestId } = await renderCard();
    const caption = getByTestId('search-insight-chart-period');
    expect(caption).toHaveTextContent('Last 6 months');
    expect(caption.props.numberOfLines).toBe(1);
    const style = StyleSheet.flatten(caption.props.style);
    expect(style.color).toBe(colors.mutedText);
    expect(style.fontSize).toBe(FONT_SIZE.xs);
  });

  it('keeps the caption in step with the number of months the chart covers', () => {
    // The caption text is a fixed translation; if the chart window changes, so must it.
    expect(INSIGHT_MONTHS).toBe(6);
  });

  it('puts the caption above the bars', async () => {
    const { getByTestId } = await renderCard();
    const chart = getByTestId('search-insight-chart');
    expect(chart.children[0]).toBe(getByTestId('search-insight-chart-period'));
  });

  it('has the caption in every language', () => {
    ['en', 'it', 'ru', 'es', 'fr', 'zh', 'de', 'hy', 'ja', 'ko', 'pt'].forEach((language) => {
      const translations = require(`../../../assets/i18n/${language}.json`);
      expect(translations.operations_insight_months).toMatch(/6/);
    });
  });

  it('draws no chart when there is none', async () => {
    const { queryByTestId } = await renderCard({ insight: insight({ chart: null }) });
    expect(queryByTestId('search-insight-chart')).toBeNull();
  });

  it('resets the search from the Reset button in the count row', async () => {
    const onReset = jest.fn();
    const { getByTestId } = await renderCard({ onReset });
    await fireEvent.press(getByTestId('search-insight-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('labels Reset for a screen reader as resetting every filter, and reads it as a button', async () => {
    const { getByTestId } = await renderCard();
    const reset = getByTestId('search-insight-reset');
    expect(reset.props.accessibilityRole).toBe('button');
    expect(reset.props.accessibilityLabel).toBe('reset_all_filters');
    expect(within(reset).getByText('reset')).toBeTruthy();
  });

  it('widens the Reset touch target to 44 dp', async () => {
    const { getByTestId } = await renderCard();
    const { hitSlop } = getByTestId('search-insight-reset').props;
    // The text and its vertical padding, plus the slop on both sides.
    const ownHeight = FONT_SIZE.sm + 2 * SPACING.xs;
    expect(ownHeight + hitSlop.top + hitSlop.bottom).toBeGreaterThanOrEqual(HEIGHTS.buttonCompact);
  });

  it('shows Reset muted, not in the accent', async () => {
    const { getByText } = await renderCard();
    expect(StyleSheet.flatten(getByText('reset').props.style).color).toBe(colors.mutedText);
  });

  it('has no ✕: Reset is the only clear control', async () => {
    const { queryByTestId } = await renderCard();
    expect(queryByTestId('search-insight-clear')).toBeNull();
  });

  it('shows no Reset without a handler', async () => {
    const { queryByTestId } = await renderCard({ onReset: undefined });
    expect(queryByTestId('search-insight-reset')).toBeNull();
  });

  it('announces the count politely when it changes', async () => {
    const { getByTestId } = await renderCard();
    expect(getByTestId('search-insight-count').props.accessibilityLiveRegion).toBe('polite');
  });

  it('counts and resets a search about more than one thing, without bars', async () => {
    const { queryByTestId, getByTestId } = await renderCard({ insight: insight({ chart: null }) });
    expect(queryByTestId('search-insight-chart')).toBeNull();
    expect(getByTestId('search-insight-count')).toBeTruthy();
    expect(getByTestId('search-insight-reset')).toBeTruthy();
  });
});
