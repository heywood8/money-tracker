import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import PropTypes from 'prop-types';
import DonutWithLegend from './DonutWithLegend';
import CategoryOperationsList from './CategoryOperationsList';
import EmptyState from '../EmptyState';
import { FONT_SIZE } from '../../styles/designTokens';

const IncomePieChart = ({
  colors,
  t,
  language,
  loadingIncome,
  incomeChartData,
  selectedCurrency,
  onLegendItemPress,
  isLeafCategory = false,
  operations = [],
  loadingOperations = false,
  introKey = 0,
  introDelay = 0,
  periodKey = null,
  comparison = null,
  categoryChip = null,
  getAccountName = null,
  onOperationPress = null,
  categoryName = '',
  categoryIcon = undefined,
}) => {
  // The drill-down chip rides along with whatever this chart is showing: under
  // the donut when there is one, heading the body otherwise. Anywhere it can be
  // reached, so a drilled-in category is never a dead end.
  const chipHeader = categoryChip ? (
    <View style={styles.chipHeader}>{categoryChip}</View>
  ) : null;

  // A leaf category has no sub-categories left to break down — show its actual
  // operations for the period instead of a pointless single-slice donut. The
  // list heads itself with the chip so it can pair it with the category total.
  if (isLeafCategory) {
    return (
      <CategoryOperationsList
        operations={operations}
        loading={loadingOperations}
        currency={selectedCurrency}
        colors={colors}
        language={language}
        emptyText={t('no_income_data')}
        headerChip={categoryChip}
        t={t}
        getAccountName={getAccountName}
        onOperationPress={onOperationPress}
        categoryName={categoryName}
        categoryIcon={categoryIcon}
      />
    );
  }

  if (loadingIncome) {
    return (
      <View>
        {chipHeader}
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.mutedText }]}>
            {t('loading_operations')}
          </Text>
        </View>
      </View>
    );
  }

  if (incomeChartData.length === 0) {
    return (
      <View>
        {chipHeader}
        <EmptyState message={t('no_income_data')} fill={false} />
      </View>
    );
  }

  return (
    <DonutWithLegend
      data={incomeChartData}
      title={t('income_by_category')}
      currency={selectedCurrency}
      language={language}
      colors={colors}
      t={t}
      introKey={introKey}
      introDelay={introDelay}
      periodKey={periodKey}
      comparison={comparison}
      categoryChip={categoryChip}
      onItemPress={onLegendItemPress}
    />
  );
};

IncomePieChart.propTypes = {
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  loadingIncome: PropTypes.bool.isRequired,
  incomeChartData: PropTypes.array.isRequired,
  selectedCurrency: PropTypes.string.isRequired,
  onLegendItemPress: PropTypes.func.isRequired,
  isLeafCategory: PropTypes.bool,
  operations: PropTypes.array,
  loadingOperations: PropTypes.bool,
  // Bump to replay the donut intro when this chart's tab is opened.
  introKey: PropTypes.number,
  // Holds that replay back until the outgoing chart has faded out.
  introDelay: PropTypes.number,
  // The period on screen, and how it compares with the one before it (see
  // DonutWithLegend).
  periodKey: PropTypes.string,
  comparison: PropTypes.object,
  // Drill-down chip owned by the screen; placed under the donut by this chart.
  categoryChip: PropTypes.node,
  // Resolves an account id to its name for the leaf operations list.
  getAccountName: PropTypes.func,
  // Opens a listed operation for editing; without it the list is read-only.
  onOperationPress: PropTypes.func,
  // Name and icon of the drilled-into category, for the leaf list's rows.
  categoryName: PropTypes.string,
  categoryIcon: PropTypes.string,
};

const styles = StyleSheet.create({
  chipHeader: {
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  loadingText: {
    fontSize: FONT_SIZE.md,
    marginTop: 8,
  },
});

// Memoized: the closed tab's chart stays mounted, and both sit on a screen that renders
// on every step of a drill-down.
export default React.memo(IncomePieChart);
