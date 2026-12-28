import React, { memo, useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { SPACING, BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT } from '../styles/designTokens';
import { fitChips } from '../utils/fitChips';

/**
 * A row of M3 filter chips for a single choice among a handful of values the
 * form has room to show all of: tonal fill, primary outline, primary label and
 * a leading check on the selected chip.
 *
 * With `selectedValues` instead of `selected` it is a multi-select: every
 * chosen chip is marked, each tap reports its value and the host keeps the
 * array, the way AccountGridSelector's and CategoryGridSelector's options of
 * the same shape work.
 *
 * With `onMore` the row keeps to one line: the chips that do not fit are left out
 * and the last chip, "more", asks the host to open the whole list. The selected
 * chip stays on the line as long as it fits beside "more". Single-select only.
 *
 * `CurrencyChipRow` is this row with currency codes for values; the rate-chart
 * editor uses it bare for its amount and period. One component so the two kinds
 * of row stacked in one form cannot drift apart in height or selected state —
 * which is how the two budget modals' copies of the currency row ended up
 * disagreeing before it was shared.
 */

const TINT = '1F';
const CHIP_HEIGHT = 36;
const CHECK_SIZE = 16;
// What a chip adds to its label: padding and border on both sides.
const CHIP_FRAME = 2 * (SPACING.md + 1);
// The check of the selected chip and the gap after it.
const CHECK_SPACE = CHECK_SIZE + SPACING.xs;

/**
 * Lays the row out on one line when `enabled`. The labels are measured rather
 * than the chips, because a label is as wide selected as not.
 *
 * Until everything is measured `shown` holds every option and `isMeasuring` is
 * true; the row is one line tall by then already, so nothing below it moves.
 */
const useSingleLine = ({ enabled, options, selected, moreLabel }) => {
  const [rowWidth, setRowWidth] = useState(0);
  const [labelWidths, setLabelWidths] = useState({});

  const handleRowLayout = useCallback((event) => {
    setRowWidth(event.nativeEvent.layout.width);
  }, []);
  const handleLabelLayout = useCallback((label, event) => {
    const { width } = event.nativeEvent.layout;
    setLabelWidths((prev) => (prev[label] === width ? prev : { ...prev, [label]: width }));
  }, []);

  const isMeasured = rowWidth > 0
    && labelWidths[moreLabel] > 0
    && options.every(({ label }) => labelWidths[label] > 0);

  const shown = useMemo(() => {
    if (!enabled || !isMeasured) return options;
    return fitChips({
      widths: options.map(({ value, label }) => (
        labelWidths[label] + CHIP_FRAME + (value === selected ? CHECK_SPACE : 0)
      )),
      moreWidth: labelWidths[moreLabel] + CHIP_FRAME,
      gap: SPACING.sm,
      // Each chip is rounded to whole pixels on its own; the spare point keeps
      // the sum of those roundings from pushing the last chip over the edge.
      available: rowWidth - 1,
      selectedIndex: options.findIndex(({ value }) => value === selected),
    }).map((index) => options[index]);
  }, [enabled, isMeasured, options, labelWidths, moreLabel, rowWidth, selected]);

  return {
    shown,
    isMeasuring: enabled && !isMeasured,
    hasMore: shown.length < options.length,
    handleRowLayout,
    handleLabelLayout,
  };
};

const ChoiceChipRow = memo(({
  options,
  selected,
  selectedValues = null,
  onSelect,
  onMore = null,
  moreLabel = '',
  moreAccessibilityLabel,
  colors,
  testIDPrefix,
  style,
}) => {
  const multiSelect = Array.isArray(selectedValues);
  const singleLine = !!onMore;
  const { shown, isMeasuring, hasMore, handleRowLayout, handleLabelLayout } = useSingleLine({
    enabled: singleLine, options, selected, moreLabel,
  });
  return (
    <View
      style={[styles.row, singleLine && styles.singleLine, style]}
      onLayout={singleLine ? handleRowLayout : undefined}
      testID={`${testIDPrefix}-row`}
    >
      {shown.map(({ value, label, accessibilityLabel }) => {
        const isSelected = multiSelect ? selectedValues.includes(value) : selected === value;
        return (
          <Pressable
            key={String(value)}
            onPress={() => onSelect(value)}
            android_ripple={{ color: colors.primary + TINT }}
            style={[
              styles.chip,
              { borderColor: isSelected ? colors.primary : colors.border },
              isSelected && { backgroundColor: colors.primary + TINT },
            ]}
            accessibilityRole={multiSelect ? 'checkbox' : 'button'}
            accessibilityState={multiSelect ? { checked: isSelected } : { selected: isSelected }}
            accessibilityLabel={accessibilityLabel ?? label}
            testID={`${testIDPrefix}-${value}`}
          >
            {isSelected && <Icon name="check" size={CHECK_SIZE} color={colors.primaryStrong} />}
            <Text
              style={[styles.chipText, { color: isSelected ? colors.primaryStrong : colors.mutedText }]}
              onLayout={singleLine ? (event) => handleLabelLayout(label, event) : undefined}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
      {/* Its width is needed before it is known whether the chip is, so while
          measuring it is there but neither seen, pressed nor read out. */}
      {(isMeasuring || hasMore) && (
        <Pressable
          onPress={onMore}
          android_ripple={{ color: colors.primary + TINT }}
          style={[styles.chip, { borderColor: colors.border }, isMeasuring && styles.measured]}
          pointerEvents={isMeasuring ? 'none' : 'auto'}
          importantForAccessibility={isMeasuring ? 'no-hide-descendants' : 'auto'}
          accessibilityRole="button"
          accessibilityLabel={moreAccessibilityLabel ?? moreLabel}
          testID={`${testIDPrefix}-more`}
        >
          <Text
            style={[styles.chipText, { color: colors.mutedText }]}
            onLayout={(event) => handleLabelLayout(moreLabel, event)}
          >
            {moreLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
});

ChoiceChipRow.displayName = 'ChoiceChipRow';

ChoiceChipRow.propTypes = {
  options: PropTypes.arrayOf(PropTypes.shape({
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
    label: PropTypes.string.isRequired,
    // Defaults to the label.
    accessibilityLabel: PropTypes.string,
  })).isRequired,
  selected: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  // Multi-select: takes precedence over `selected`.
  selectedValues: PropTypes.arrayOf(PropTypes.oneOfType([PropTypes.string, PropTypes.number])),
  onSelect: PropTypes.func.isRequired,
  // Keeps the row to one line; called by the "more" chip that stands for the
  // options left out. Comes with `moreLabel`.
  onMore: PropTypes.func,
  moreLabel: PropTypes.string,
  // Defaults to `moreLabel`.
  moreAccessibilityLabel: PropTypes.string,
  colors: PropTypes.object.isRequired,
  testIDPrefix: PropTypes.string.isRequired,
  // The row's placement in its host's layout (a margin, a flex) — never its
  // chips' own look, which is the whole point of the component.
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
};

const styles = StyleSheet.create({
  // Height, not vertical padding: the check appearing on select would otherwise
  // grow the chip a little taller than its neighbours and reflow the row.
  chip: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    height: CHIP_HEIGHT,
    overflow: 'hidden',
    paddingHorizontal: SPACING.md,
  },
  chipText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  measured: {
    opacity: 0,
    position: 'absolute',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  // Still wraps, so that a chip too many drops out of sight instead of
  // squeezing the others.
  singleLine: {
    height: CHIP_HEIGHT,
    overflow: 'hidden',
  },
});

export default ChoiceChipRow;
