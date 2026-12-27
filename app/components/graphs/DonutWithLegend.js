import React, { useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import DonutChart from './DonutChart';
import CustomLegend from './CustomLegend';
import { CHART_SIZE } from '../../utils/donutRing';
import { sliceKey } from '../../utils/chartSlices';

/**
 * The breakdown of one tab of the income/expense panel: the donut and the legend
 * beside it, sharing the category picked on the donut.
 *
 * The pick is let go when the reader moves on: another period or currency, or the
 * tab opened anew. New figures for the same period keep it, unless the category
 * is gone from them.
 */
const DonutWithLegend = ({
  data, title, currency, language, colors, t,
  introKey = 0, introDelay = 0, periodKey = null, comparison = null, categoryChip = null, onItemPress,
}) => {
  const scope = `${periodKey}|${currency}|${introKey}`;
  const [pick, setPick] = useState({ scope, key: null });
  const pickedKey = useMemo(() => (
    pick.scope === scope && data.some((item, index) => sliceKey(item, index) === pick.key) ? pick.key : null
  ), [pick, scope, data]);

  const compared = useMemo(() => comparison && {
    change: comparison.change,
    period: t('compared_with_period').replace('{period}', comparison.period),
  }, [comparison, t]);

  return (
    <View style={styles.row}>
      <View style={styles.donutColumn}>
        <DonutChart
          data={data}
          title={title}
          currency={currency}
          language={language}
          colors={colors}
          insetColor={colors.surface}
          introKey={introKey}
          introDelay={introDelay}
          pickedKey={pickedKey}
          onPick={(key) => setPick({ scope, key })}
          onOpen={onItemPress}
          comparison={compared}
        />
        {categoryChip ? (
          <View style={styles.donutChip}>{categoryChip}</View>
        ) : null}
      </View>
      <View style={styles.legendWrapper}>
        <CustomLegend
          data={data}
          currency={currency}
          colors={colors}
          language={language}
          t={t}
          onItemPress={onItemPress}
          pickedKey={pickedKey}
          isClickable
        />
      </View>
    </View>
  );
};

DonutWithLegend.propTypes = {
  data: PropTypes.array.isRequired,
  title: PropTypes.string.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  // Bump to replay the donut intro when this chart's tab is opened.
  introKey: PropTypes.number,
  // Holds that replay back until the outgoing chart has faded out.
  introDelay: PropTypes.number,
  // The period the screen is on; a change lets the picked category go.
  periodKey: PropTypes.string,
  // See usePeriodComparison.
  comparison: PropTypes.shape({ change: PropTypes.string, period: PropTypes.string }),
  // Drill-down chip owned by the screen; placed under the donut.
  categoryChip: PropTypes.node,
  // Opens a category, from its legend row or from the donut's hole.
  onItemPress: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  donutChip: {
    marginTop: 10,
    maxWidth: '100%',
  },
  donutColumn: {
    alignItems: 'center',
    width: CHART_SIZE,
  },
  legendWrapper: {
    flex: 1,
  },
  row: {
    // Top-aligned, not centred: the legend's height follows the category count,
    // so centring made the donut sit at a different offset on each tab and jump
    // as you switched between them.
    alignItems: 'flex-start',
    flex: 1,
    flexDirection: 'row',
    gap: 10,
  },
});

export default DonutWithLegend;
