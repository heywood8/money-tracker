import React, { useMemo } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { Easing } from 'react-native-reanimated';
import { NumberFlow } from 'number-flow-react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import { FONT_SIZE, SPACING } from '../../styles/designTokens';
import { AMOUNT_TEXT } from '../../styles/componentStyles';

// The strip's height is fixed (GraphsScreen animates the panel from it), and two
// lines of type past this scale touch its edges.
const MAX_FONT_SCALE = 1.2;

// A little longer than the donut's own change: the figure settles last.
const ROLL = { duration: 420, easing: Easing.out(Easing.cubic) };

/**
 * One half of the income/expense tab strip. The whole tab is the press target —
 * the chevron is decoration, not a separate button — and the active tab is
 * marked with a tinted background plus an accent underline.
 *
 * The drill-down "back" chip deliberately lives OUTSIDE this component (it is an
 * overlay owned by GraphsScreen): nesting a button inside this button would give
 * screen readers nested controls.
 */
const SummaryTab = ({
  colors,
  testID,
  icon,
  accent,
  label,
  accessibilityLabel,
  amount,
  loading,
  selectedCurrency,
  language,
  onPress,
  expanded = false,
}) => {
  const { hideBalances } = useDisplaySettings();
  const { fontScale } = useWindowDimensions();
  // One flat object: NumberFlow reads the style's keys, not a style array. It has
  // no maxFontSizeMultiplier either, so the cap is taken off the size.
  const amountStyle = useMemo(() => StyleSheet.flatten([styles.amount, {
    color: colors.text,
    fontSize: FONT_SIZE.base * Math.min(1, MAX_FONT_SCALE / (fontScale || 1)),
  }]), [colors.text, fontScale]);
  const amountParts = useMemo(() => Currency.compactMoneyParts(amount, selectedCurrency), [amount, selectedCurrency]);
  return (
    <Tappable
      testID={testID}
      style={[
        styles.summaryCard,
        expanded && { backgroundColor: colors.altRow, borderBottomColor: accent },
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={accessibilityLabel}
    >
      <View style={styles.iconBadge}>
        <Icon name={icon} size={16} color={accent} />
      </View>
      <View style={styles.textContent}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.label, { color: colors.mutedText }]}>{label}</Text>
        {hideBalances || loading ? (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.amount, { color: colors.text }]}>
            {hideBalances ? '••••' : '...'}
          </Text>
        ) : (
          // The digits roll to the new period's total while the donut under them
          // changes shape. Another unit or currency starts afresh: the letter
          // changes at once, and "1.58M" on its way to "328K" would read "1.58K".
          <View style={styles.amountBox}>
            <NumberFlow
              key={`${amountParts.prefix}${amountParts.suffix}`}
              {...amountParts}
              locales={language || undefined}
              style={amountStyle}
              spinTiming={ROLL}
              transformTiming={ROLL}
            />
          </View>
        )}
      </View>
      <View style={styles.chevron} pointerEvents="none">
        <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedText} />
      </View>
    </Tappable>
  );
};

SummaryTab.propTypes = {
  colors: PropTypes.object.isRequired,
  testID: PropTypes.string.isRequired,
  icon: PropTypes.string.isRequired,
  accent: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  accessibilityLabel: PropTypes.string.isRequired,
  amount: PropTypes.number.isRequired,
  loading: PropTypes.bool.isRequired,
  selectedCurrency: PropTypes.string.isRequired,
  language: PropTypes.string,
  onPress: PropTypes.func.isRequired,
  expanded: PropTypes.bool,
};

const styles = StyleSheet.create({
  amount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.base,
    fontWeight: '700',
    // No letterSpacing: NumberFlow lays each glyph out at its measured width,
    // which does not include it.
    marginTop: 1,
  },
  // The wheels reach past the line; without this they roll over the label.
  amountBox: {
    overflow: 'hidden',
  },
  chevron: {
    alignItems: 'center',
    alignSelf: 'stretch',
    justifyContent: 'center',
    width: 20,
  },
  iconBadge: {
    alignItems: 'center',
    height: 26,
    justifyContent: 'center',
    width: 26,
  },
  label: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
    letterSpacing: 0.3,
  },
  summaryCard: {
    alignItems: 'center',
    // Transparent by default so activating the tab doesn't shift its height
    borderBottomColor: 'transparent',
    borderBottomWidth: 2,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  textContent: {
    flex: 1,
    minWidth: 0,
  },
});

export default SummaryTab;
