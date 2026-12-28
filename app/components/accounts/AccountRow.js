import React, { memo, useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import { compare, formatMoney } from '../../services/currency';
import currencies from '../../../assets/currencies.json';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { signedMoney } from './signedMoney';

// Whether a symbol alone names the currency: ¥ is both yen and yuan, kr both
// krona and krone. The balance carries the symbol, so an account row spells the
// code out only where the symbol leaves a question.
const CURRENCY_ENTRIES = Object.entries(currencies);
const SHARED_SYMBOL_CODES = new Set(
  CURRENCY_ENTRIES
    .filter(([code, { symbol }]) => CURRENCY_ENTRIES.some(
      ([other, meta]) => other !== code && meta.symbol === symbol,
    ))
    .map(([code]) => code),
);

const DOT_SIZE = 10;
// Two lines of text and the padding. Fixed as a floor, so a row does not grow
// when its share and movement arrive a moment after its name.
const ROW_MIN_HEIGHT = 60;

/**
 * One account on the Accounts screen: its balance, and under it how it moved over
 * the month; under the name, its share of the assets in the colour of its segment
 * of the net worth bar.
 */
const AccountRow = ({
  item, colors, t, language, onPress, drag, onMove,
  isDefault = false, canMoveUp = false, canMoveDown = false,
  underCurrencyHeader = false, showDot = false, share = null, isFirstShare = false,
  convertedText = null, movement = null, sinceLabel = null,
}) => {
  const { hideBalances } = useDisplaySettings();
  const isNegative = parseFloat(item.balance) < 0;
  // A hidden balance takes its symbol with it, so the code stands in. Under a
  // header that names the currency neither is needed.
  const showCurrencyCode = !underCurrencyHeader && (hideBalances || SHARED_SYMBOL_CODES.has(item.currency));
  const balanceText = hideBalances ? null : formatMoney(item.balance, item.currency, { language });

  const shareText = !hideBalances && share ? t('share_of_assets').replace('{percent}', share.percent) : null;
  const convertedLabel = hideBalances ? null : convertedText;
  // The first share says what it is a share of; the ones under it need only the figure.
  const subtitle = [
    showCurrencyCode && item.currency,
    shareText && (isFirstShare ? shareText : share.percent),
    convertedLabel,
  ].filter(Boolean).join(' · ');

  const movementSign = !hideBalances && movement ? compare(movement, '0') : 0;
  const movementText = movementSign !== 0 ? signedMoney(movement, item.currency, language) : null;

  // A label on the row replaces everything inside it, so it has to say what the
  // row shows: with the action alone, every account sounded the same.
  const rowLabel = [
    item.name,
    isDefault && t('default_account'),
    item.currency,
    balanceText,
    movementText && [movementText, sinceLabel].filter(Boolean).join(' '),
    shareText,
    convertedLabel,
  ].filter(Boolean).join(', ');

  const handlePress = useCallback(() => {
    onPress(item.id);
  }, [onPress, item.id]);

  // Dragging is out of reach with a screen reader, so the row offers the same
  // reorder one step at a time in TalkBack's actions menu.
  const accessibilityActions = useMemo(() => [
    canMoveUp && { name: 'moveUp', label: t('move_up') },
    canMoveDown && { name: 'moveDown', label: t('move_down') },
  ].filter(Boolean), [canMoveUp, canMoveDown, t]);

  const handleAccessibilityAction = useCallback(({ nativeEvent: { actionName } }) => {
    if (actionName === 'moveUp') onMove(item.id, -1);
    if (actionName === 'moveDown') onMove(item.id, 1);
  }, [onMove, item.id]);

  return (
    <Tappable
      testID={`account-row-${(item.name ?? '').toLowerCase().replace(/\s+/g, '-')}`}
      onPress={handlePress}
      // Long-pressing anywhere on the row drags it. There is no handle: it
      // repeated the same glyph on every row, and the FAB covered the one on
      // whichever row was passing under it.
      onLongPress={drag}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={rowLabel}
      accessibilityHint={t('edit_account')}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={handleAccessibilityAction}
    >
      {/* The slot stays on a row without a share (a debt, an empty account), so
          the names keep one left edge. Not collapsable: Android makes no view of it
          until it has a colour, then gives that view the colour alone, and without
          its radius the dot was a square. */}
      {showDot && !hideBalances && (
        <View
          collapsable={false}
          style={[styles.dot, share && { backgroundColor: share.color }]}
          testID={share ? `account-dot-${item.id}` : undefined}
        />
      )}
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1} ellipsizeMode="tail">
            {item.name}
          </Text>
          {isDefault && (
            <Icon
              name="star"
              size={16}
              color={colors.primary}
              style={styles.defaultStar}
              accessibilityLabel={t('default_account') || 'Default account'}
            />
          )}
        </View>
        {subtitle !== '' && (
          <Text style={[styles.detail, { color: colors.mutedText }]} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      {hideBalances ? (
        <View style={styles.hiddenBalance} />
      ) : (
        <View style={styles.amounts}>
          <Text
            style={[styles.balance, { color: isNegative ? colors.expense : colors.text }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {balanceText}
          </Text>
          {movementText && (
            <Text
              style={[styles.detail, { color: movementSign > 0 ? colors.income : colors.expense }]}
              numberOfLines={1}
            >
              {movementText}
            </Text>
          )}
        </View>
      )}
    </Tappable>
  );
};

AccountRow.propTypes = {
  item: PropTypes.object.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  onPress: PropTypes.func.isRequired,
  drag: PropTypes.func,
  onMove: PropTypes.func.isRequired,
  isDefault: PropTypes.bool,
  canMoveUp: PropTypes.bool,
  canMoveDown: PropTypes.bool,
  // Whether a header over the row names its currency.
  underCurrencyHeader: PropTypes.bool,
  // Whether the rows carry the colours of the net worth bar.
  showDot: PropTypes.bool,
  // This account's entry in computeNetWorthShares' shares.
  share: PropTypes.shape({ percent: PropTypes.string, color: PropTypes.string }),
  isFirstShare: PropTypes.bool,
  // The balance in the net worth's currency, for an account in another one.
  convertedText: PropTypes.string,
  // What the account gained or lost since `sinceLabel`, in its own currency.
  movement: PropTypes.string,
  sinceLabel: PropTypes.string,
};

const styles = StyleSheet.create({
  amounts: {
    alignItems: 'flex-end',
    flexShrink: 1,
    marginLeft: SPACING.sm,
  },
  balance: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.row,
    fontWeight: FONT_WEIGHT.semibold,
    letterSpacing: -0.2,
    textAlign: 'right',
  },
  defaultStar: {
    marginLeft: SPACING.xs,
  },
  detail: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  dot: {
    borderRadius: BORDER_RADIUS.pill,
    height: DOT_SIZE,
    marginRight: SPACING.md,
    width: DOT_SIZE,
  },
  hiddenBalance: {
    backgroundColor: 'rgba(120, 120, 120, 0.25)',
    borderRadius: BORDER_RADIUS.md,
    height: 16,
    marginLeft: SPACING.sm,
    width: 80,
  },
  info: {
    flex: 1,
    justifyContent: 'center',
  },
  name: {
    flexShrink: 1,
    fontSize: FONT_SIZE.row,
    fontWeight: FONT_WEIGHT.semibold,
    letterSpacing: -0.1,
  },
  nameRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: ROW_MIN_HEIGHT,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
});

export default memo(AccountRow);
