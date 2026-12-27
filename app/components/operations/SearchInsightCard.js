import React, { memo, useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import * as Currency from '../../services/currency';
import { getMonthAbbreviations } from '../graphs/monthLabels';
import { formatMonthLabel } from '../../utils/monthUtils';
import { AMOUNT_TEXT, BUTTON_TEXT, CARD_SURFACE } from '../../styles/componentStyles';
import { primarySeriesColor } from '../../styles/chartPalette';
import { SPACING, FONT_SIZE, FONT_WEIGHT, HORIZONTAL_PADDING, BORDER_RADIUS } from '../../styles/designTokens';

// Tallest bar. Small on purpose: this is a glance above a list, not a chart to
// read values off, and every dp it takes pushes the first result down.
const BAR_MAX_HEIGHT = 36;
// A month with any money keeps at least this much bar, so a small month next to
// a large one still reads as "something" rather than as an empty slot.
const BAR_MIN_HEIGHT = 3;
// An empty month draws a stub on the baseline, so the six slots stay legible
// as six months even when most of them are empty.
const BAR_EMPTY_HEIGHT = 2;

// The Reset text is small and sits in a tight row; the slop brings its touch
// target past the 44 dp minimum (the text and its own vertical padding come to
// at least FONT_SIZE.sm + 2 * SPACING.xs, the slop adds SPACING.md on each side).
const RESET_HIT_SLOP = {
  top: SPACING.md,
  bottom: SPACING.md,
  left: SPACING.sm,
  right: SPACING.sm,
};

// The caption line is thin and the bars start right under it, so it reaches up.
const SHOW_ALL_HIT_SLOP = { top: SPACING.xl, bottom: SPACING.xs, left: SPACING.sm, right: SPACING.lg };
// The gaps between the bars, and the card's own padding under them.
const BAR_HIT_SLOP = { bottom: SPACING.md, left: SPACING.xs, right: SPACING.xs };

// Expenses print with a leading minus, income with a plus, as the day headers
// and the rows do — the sign is what tells the two apart without colour.
const formatTotal = (type, amount, currency, language) => (
  type === 'expense'
    ? Currency.formatMoney(Currency.multiply(amount, -1, currency), currency, { language })
    : `+${Currency.formatMoney(amount, currency, { language })}`
);

/**
 * The card above a search's results: how many operations it found and what they
 * add up to, and, when one category (or one label) is selected and no Period is
 * applied (see getSearchChartType), the last months of the matches as bars, the
 * current month in the series blue, under a muted caption naming that period
 * (the count and totals cover every match, the bars only those months). A muted
 * "Reset" button at the end of the count row is the card's only clear control.
 * The card does not name the search: the facet chip (or the pill listing the
 * applied filters) does.
 *
 * A tap on a month narrows the list and the card's figures to it; the bars stay,
 * with that month in the blue. The same month again, or "show all", lets it go.
 *
 * Figures come from `insight` (utils/searchInsight), which sums the result rows
 * themselves and decides whether there is a chart; this component only lays them
 * out.
 */
const SearchInsightCard = ({ insight, month = null, onPickMonth, colors, t, language, onReset }) => {
  const { count, totals, chart } = insight;

  const totalParts = useMemo(() => ['expense', 'income'].flatMap((type) => (
    Object.entries(totals[type]).map(([currency, amount]) => ({
      key: `${type}-${currency}`,
      type,
      text: formatTotal(type, amount, currency, language),
    }))
  )), [totals, language]);

  const bars = useMemo(() => {
    if (!chart) return null;
    const abbreviations = getMonthAbbreviations(t);
    const values = chart.months.map((entry) => Math.max(0, parseFloat(entry.amount) || 0));
    const max = Math.max(...values);
    return chart.months.map((entry, index) => {
      const value = values[index];
      let height = BAR_EMPTY_HEIGHT;
      if (value > 0 && max > 0) {
        height = Math.max(BAR_MIN_HEIGHT, Math.round((value / max) * BAR_MAX_HEIGHT));
      }
      return {
        key: entry.key,
        label: abbreviations[entry.month],
        height,
        empty: value === 0,
        // The month the card is about: the picked one, or the one running now.
        marked: month === null ? index === chart.months.length - 1 : entry.key === month,
        pickable: entry.count > 0 || entry.key === month,
        spoken: `${formatMonthLabel(entry.key, language)}, ${Currency.formatMoney(entry.amount, chart.currency, { language })}`,
      };
    });
  }, [chart, month, t, language]);

  // The bars span INSIGHT_MONTHS months whatever the search matched, so they say so.
  const period = t('operations_insight_months');
  const pickedLabel = month === null ? null : formatMonthLabel(month, language);

  const amountColor = (type) => (type === 'expense' ? colors.expense : colors.income);

  return (
    <View
      testID="search-insight"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.countRow}>
        {/* Polite live region: a changed count is announced once. While a reload
            holds the last answer the text does not change, so nothing is read out
            again. */}
        <Text
          testID="search-insight-count"
          accessibilityLiveRegion="polite"
          style={[styles.count, { color: colors.mutedText }]}
        >
          {t('operations_count').replace('{count}', String(count))}
        </Text>
        {onReset && (
          <Pressable
            testID="search-insight-reset"
            onPress={onReset}
            hitSlop={RESET_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={t('reset_all_filters')}
            style={({ pressed }) => [styles.reset, pressed && styles.pressed]}
          >
            <Text style={[styles.resetText, { color: colors.mutedText }]}>{t('reset')}</Text>
          </Pressable>
        )}
      </View>
      {totalParts.length > 0 && (
        <Text testID="search-insight-totals" style={styles.totals}>
          {totalParts.map((part, index) => (
            <Text key={part.key} style={{ color: amountColor(part.type) }}>
              {index > 0 ? '  ' : ''}
              {part.text}
            </Text>
          ))}
        </Text>
      )}

      {bars && (
        <View testID="search-insight-chart" style={styles.chart}>
          {/* The count and totals above cover every match, the bars only these
              months; or, with a month picked, all of the card but the bars covers
              that month. */}
          {pickedLabel === null ? (
            <Text
              testID="search-insight-chart-period"
              style={[styles.period, { color: colors.mutedText }]}
              numberOfLines={1}
            >
              {period}
            </Text>
          ) : (
            <Pressable
              testID="search-insight-show-all"
              onPress={() => onPickMonth(null)}
              hitSlop={SHOW_ALL_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={`${pickedLabel}, ${t('operations_insight_show_all')}`}
              style={({ pressed }) => [styles.showAll, pressed && styles.pressed]}
            >
              <Text style={[styles.period, { color: colors.mutedText }]} numberOfLines={1}>
                {pickedLabel}
                {' · '}
                <Text style={[styles.showAllText, { color: colors.primaryStrong }]}>
                  {t('operations_insight_show_all')}
                </Text>
              </Text>
            </Pressable>
          )}
          <View style={styles.bars}>
            {bars.map((bar) => (
              <Pressable
                key={bar.key}
                testID={`search-insight-month-${bar.key}`}
                onPress={() => onPickMonth(bar.key)}
                // A month without a single match has no list to show.
                disabled={!bar.pickable}
                hitSlop={BAR_HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel={bar.spoken}
                accessibilityState={{ selected: bar.key === month, disabled: !bar.pickable }}
                style={({ pressed }) => [styles.column, pressed && styles.pressed]}
              >
                <View style={styles.track}>
                  <View
                    testID={`search-insight-bar-${bar.key}`}
                    style={[
                      styles.bar,
                      {
                        height: bar.height,
                        // A bar is data: the fixed series blue, not the accent.
                        backgroundColor: bar.marked ? primarySeriesColor(colors) : colors.mutedText,
                      },
                      !bar.marked && styles.barPast,
                      bar.empty && styles.barEmpty,
                    ]}
                  />
                </View>
                <Text
                  style={[
                    styles.month,
                    { color: bar.marked ? colors.text : colors.mutedText },
                    bar.marked && styles.monthMarked,
                  ]}
                  numberOfLines={1}
                >
                  {bar.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
};

const monthShape = PropTypes.shape({
  key: PropTypes.string.isRequired,
  month: PropTypes.number.isRequired,
  amount: PropTypes.string.isRequired,
  count: PropTypes.number.isRequired,
});

SearchInsightCard.propTypes = {
  insight: PropTypes.shape({
    count: PropTypes.number.isRequired,
    totals: PropTypes.shape({
      expense: PropTypes.object.isRequired,
      income: PropTypes.object.isRequired,
    }).isRequired,
    chart: PropTypes.shape({
      currency: PropTypes.string.isRequired,
      months: PropTypes.arrayOf(monthShape).isRequired,
    }),
  }).isRequired,
  // The month ('YYYY-MM') the count, totals and list are narrowed to, or null.
  month: PropTypes.string,
  // Called with a month's key, or with null to show every match again.
  onPickMonth: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  // Resets the whole search (with undo, see OperationsScreen). Without it the
  // card has no way to clear anything.
  onReset: PropTypes.func,
};

const styles = StyleSheet.create({
  bar: {
    borderRadius: BORDER_RADIUS.sm,
    width: '100%',
  },
  barEmpty: {
    opacity: 0.2,
  },
  barPast: {
    opacity: 0.35,
  },
  bars: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  card: {
    ...CARD_SURFACE,
    gap: SPACING.sm,
    marginHorizontal: HORIZONTAL_PADDING,
    marginTop: SPACING.sm,
    padding: SPACING.md,
  },
  chart: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  column: {
    alignItems: 'center',
    flex: 1,
    gap: SPACING.xs,
  },
  count: {
    flexShrink: 1,
    fontSize: FONT_SIZE.sm,
  },
  countRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
  },
  month: {
    fontSize: FONT_SIZE.xs,
  },
  monthMarked: {
    fontWeight: FONT_WEIGHT.semibold,
  },
  period: {
    fontSize: FONT_SIZE.xs,
  },
  pressed: {
    opacity: 0.55,
  },
  reset: {
    justifyContent: 'center',
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  resetText: {
    ...BUTTON_TEXT,
    fontSize: FONT_SIZE.sm,
  },
  showAll: {
    alignSelf: 'flex-start',
  },
  showAllText: {
    fontWeight: FONT_WEIGHT.semibold,
  },
  totals: {
    ...AMOUNT_TEXT,
    flexShrink: 1,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.semibold,
  },
  track: {
    height: BAR_MAX_HEIGHT,
    justifyContent: 'flex-end',
    width: '70%',
  },
});

export default memo(SearchInsightCard);
