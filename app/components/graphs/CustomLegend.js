import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, { Easing, LinearTransition } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { sliceKey } from '../../utils/chartSlices';
import { MORPH_DURATION } from './DonutChart';

const ROW_MOVE = LinearTransition.duration(MORPH_DURATION).easing(Easing.out(Easing.cubic));

const CustomLegend = ({ data, currency, colors, language, t = (key) => key, onItemPress, isClickable, pickedKey = null }) => {
  const { hideBalances } = useDisplaySettings();
  const total = data.reduce((sum, item) => sum + item.amount, 0);

  return (
    <View style={styles.legendContainer}>
      {data.map((item, index) => {
        // Whole-number percentages — "100.0%" overflowed the fixed column, and a
        // single decimal adds no real signal to a legend.
        const percentage = total > 0 ? Math.round((item.amount / total) * 100) : 0;
        // Every category row is pressable: a parent drills into its children,
        // a leaf opens the list of that category's operations for the period.
        const isPressable = isClickable && !!item.categoryId;
        const ItemWrapper = isPressable ? Tappable : View;
        const wrapperProps = isPressable ? {
          onPress: () => onItemPress(item.categoryId),
          accessibilityRole: 'button',
          accessibilityLabel: `${t('view_details_for')} ${item.name}`,
          accessibilityHint: item.hasChildren
            ? t('double_tap_to_filter_category')
            : t('double_tap_to_view_operations'),
        } : {};

        const key = sliceKey(item, index);
        return (
          // Keyed by category: when the ranking changes with the period, a row
          // travels to its new place, for as long as the donut's slices do.
          <Animated.View key={key} layout={ROW_MOVE}>
            {key === pickedKey ? (
              <View
                testID={`legend-picked-${item.name}`}
                style={[styles.pickedMark, { backgroundColor: colors.selected }]}
              />
            ) : null}
            <ItemWrapper
              style={[
                styles.legendItem,
                { borderBottomColor: colors.border },
                isPressable && styles.legendItemClickable,
              ]}
              {...wrapperProps}
            >
              {/* Category column (flexible width) */}
              <View style={styles.categoryColumn}>
                <View style={[styles.colorIndicator, { backgroundColor: item.color }]} />
                <Text style={[styles.legendName, { color: colors.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                {isPressable && (
                  <Icon
                    name={item.hasChildren ? 'chevron-right' : 'format-list-bulleted'}
                    size={16}
                    color={colors.mutedText}
                    style={styles.legendChevron}
                  />
                )}
              </View>

              {/* Amount column (fixed width) */}
              <View style={styles.amountColumn}>
                <Text style={[styles.legendAmount, { color: colors.text }]} numberOfLines={1}>
                  {hideBalances ? '••••' : Currency.formatMoney(item.amount, currency, { language, compact: true })}
                </Text>
              </View>

              {/* Separator */}
              <View style={styles.verticalDivider} />

              {/* Percentage column (fixed width) */}
              <View style={styles.percentageColumn}>
                <Text style={[styles.legendPercentage, { color: colors.text }]}>
                  {percentage}%
                </Text>
              </View>
            </ItemWrapper>
          </Animated.View>
        );
      })}
    </View>
  );
};

CustomLegend.propTypes = {
  language: PropTypes.string,
  t: PropTypes.func,
  data: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string,
      amount: PropTypes.number,
      color: PropTypes.string,
      icon: PropTypes.string,
      categoryId: PropTypes.string,
      hasChildren: PropTypes.bool,
    }),
  ).isRequired,
  currency: PropTypes.string.isRequired,
  colors: PropTypes.shape({
    border: PropTypes.string,
    text: PropTypes.string,
    mutedText: PropTypes.string,
    selected: PropTypes.string,
  }).isRequired,
  onItemPress: PropTypes.func,
  isClickable: PropTypes.bool,
  // The category picked on the donut (see sliceKey); its row is marked.
  pickedKey: PropTypes.string,
};

const styles = StyleSheet.create({
  amountColumn: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    width: 62,
  },
  categoryColumn: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    minWidth: 0,
  },
  colorIndicator: {
    borderRadius: BORDER_RADIUS.pill,
    height: 8,
    width: 8,
  },
  legendAmount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
  },
  legendChevron: {
    marginLeft: 4,
  },
  legendContainer: {
    marginTop: 4,
  },
  legendItem: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    paddingHorizontal: 2,
    paddingVertical: 12,
  },
  legendItemClickable: {
    opacity: 0.9,
  },
  legendName: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
  legendPercentage: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '500',
  },
  percentageColumn: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    width: 38,
  },
  // Behind the row and a little wider than it, so the figures do not touch the
  // edge; outside the pressable, which clips to its own bounds. Pale: it answers
  // a tap on the donut, it is not a selected control.
  pickedMark: {
    borderRadius: BORDER_RADIUS.md,
    bottom: 3,
    left: -5,
    opacity: 0.5,
    position: 'absolute',
    right: -5,
    top: 3,
  },
  verticalDivider: {
    alignSelf: 'center',
    backgroundColor: 'rgba(120,120,120,0.13)',
    height: '70%',
    marginHorizontal: 4,
    width: 1,
  },
});

export default CustomLegend;
