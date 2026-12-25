import React, { memo, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
// ToastAndroid is intentional: this is an Android-only app, so the platform-split
// lint rule doesn't apply here.
// eslint-disable-next-line react-native/split-platform-components
import { View, StyleSheet, ToastAndroid } from 'react-native';
import { Text } from 'react-native-paper';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import * as Currency from '../../services/currency';
import { selectionTint } from '../../utils/colorUtils';
import { AMOUNT_TEXT, CARD_SURFACE, CHIP, CHIP_TEXT } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { signedMoney } from './signedMoney';

// ToastAndroid.LONG shows for ~3.5 s; a second long press inside that window
// would only queue a duplicate behind the visible one.
const CONVERT_HINT_WINDOW_MS = 3500;

const BAR_HEIGHT = 10;
// Bare track between two segments, so the break between them is legible.
const SEGMENT_GAP = 2;
// A share under a percent still has to be there to be seen.
const MIN_SEGMENT_WIDTH = 4;

/**
 * Everything the user has, on top of the Accounts screen: the total, how it
 * changed over a month, and the bar of the accounts it is made of. The bar has
 * no legend of its own: each row under it carries its segment's colour and share.
 */
const NetWorthCard = ({ netWorth, segments = [], showBar = false, sinceLabel = null, colors, t, language }) => {
  const { hideBalances } = useDisplaySettings();
  const {
    displayCurrency, hasMultipleCurrencies, convertAll, toggleConvertAll, total, change, unconvertible, byAccount,
  } = netWorth;

  // The toggle's label is two words, so a long press says in full what the total
  // currently covers (same ToastAndroid pattern as the tab bar's long
  // press). The text follows the toggle's state and names the currency, and is
  // kept short: from target SDK 31 a toast is clipped to two lines. The same
  // text is the accessibilityHint, which is how TalkBack users get it.
  const convertHint = t(convertAll ? 'net_worth_convert_hint_on' : 'net_worth_convert_hint_off')
    .replace('{currency}', displayCurrency);
  // Android queues toasts rather than replacing them, so repeated long presses
  // would stack several seconds of the same message. One per display window.
  const lastHintAtRef = useRef(0);
  const showConvertHint = useCallback(() => {
    const now = Date.now();
    if (now - lastHintAtRef.current < CONVERT_HINT_WINDOW_MS) return;
    lastHintAtRef.current = now;
    try {
      ToastAndroid.show(convertHint, ToastAndroid.LONG);
    } catch {
      // No toast on this platform: the accessibilityHint still carries the text.
    }
  }, [convertHint]);

  const isNegative = Currency.compare(total, '0') < 0;
  const direction = Currency.compare(change, '0');
  // A transfer between two accounts moves both and leaves the total alone. The
  // zero is then printed, or nothing would say what day the rows count from.
  const showsChange = !!sinceLabel
    && (direction !== 0 || Object.values(byAccount || {}).some(({ movement }) => movement !== null));
  const changeTone = direction > 0 ? colors.income : colors.expense;
  const convertTone = convertAll ? colors.primaryStrong : colors.text;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.headRow}>
        <Text style={[styles.label, { color: colors.mutedText }]}>{t('net_worth')}</Text>
        {!hideBalances && hasMultipleCurrencies && (
          <Tappable
            style={[
              styles.convertToggle,
              {
                backgroundColor: convertAll ? selectionTint(colors.primary, colors.surface) : colors.surface,
                borderColor: convertAll ? colors.primary : colors.border,
              },
            ]}
            onPress={toggleConvertAll}
            onLongPress={showConvertHint}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityState={{ checked: convertAll }}
            accessibilityLabel={t('net_worth_all_currencies')}
            accessibilityHint={convertHint}
          >
            <Icon name="cash-sync" size={16} color={convertAll ? colors.primaryStrong : colors.mutedText} />
            <Text style={[CHIP_TEXT, { color: convertTone }]}>{t('net_worth_all_currencies')}</Text>
          </Tappable>
        )}
      </View>

      {hideBalances ? (
        <View style={styles.hiddenTotal} />
      ) : (
        <>
          <Text style={[styles.total, { color: isNegative ? colors.expense : colors.text }]}>
            {Currency.formatMoney(total, displayCurrency, { language })}
          </Text>
          {showsChange && (
            <Text style={[styles.change, { color: direction === 0 ? colors.mutedText : changeTone }]}>
              {signedMoney(change, displayCurrency, language)} {sinceLabel}
            </Text>
          )}
          {/* The track stands before the shares are known, so the list does not
              jump when they arrive. The rows say the same in words, so a screen
              reader has nothing to gain from it. */}
          {showBar && (
            <View
              style={[styles.bar, segments.length === 0 && { backgroundColor: colors.border }]}
              importantForAccessibility="no-hide-descendants"
              testID="net-worth-bar"
            >
              {segments.map(({ key, color, weight }) => (
                <View
                  key={key}
                  style={[styles.segment, { backgroundColor: color, flexGrow: weight }]}
                  testID={`net-worth-segment-${key}`}
                />
              ))}
            </View>
          )}
          {unconvertible.length > 0 && (
            <View style={styles.warningRow}>
              <Icon name="alert-outline" size={13} color={colors.mutedText} />
              <Text style={[styles.warningText, { color: colors.mutedText }]}>
                {`${t('graphs_currencies_not_converted')}: ${unconvertible.join(', ')}`}
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  );
};

NetWorthCard.propTypes = {
  // useNetWorthSummary's.
  netWorth: PropTypes.object.isRequired,
  // computeNetWorthShares' segments.
  segments: PropTypes.array,
  showBar: PropTypes.bool,
  // "since Dec 15", once the change it belongs to is known.
  sinceLabel: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const styles = StyleSheet.create({
  bar: {
    borderRadius: BORDER_RADIUS.pill,
    flexDirection: 'row',
    gap: SEGMENT_GAP,
    height: BAR_HEIGHT,
    marginTop: SPACING.md,
    overflow: 'hidden',
  },
  card: {
    ...CARD_SURFACE,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    padding: SPACING.lg,
  },
  change: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
    marginTop: SPACING.xs,
  },
  convertToggle: {
    ...CHIP,
    minHeight: 32,
  },
  // Wraps rather than squeezes: both labels are long in some languages.
  headRow: {
    alignItems: 'center',
    columnGap: SPACING.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    minHeight: 32,
    rowGap: SPACING.xs,
  },
  hiddenTotal: {
    backgroundColor: 'rgba(120, 120, 120, 0.25)',
    borderRadius: BORDER_RADIUS.md,
    height: 24,
    marginTop: SPACING.sm,
    width: 120,
  },
  label: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
  },
  segment: {
    flexBasis: 0,
    minWidth: MIN_SEGMENT_WIDTH,
  },
  total: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.display,
    fontWeight: FONT_WEIGHT.bold,
    letterSpacing: -0.6,
  },
  warningRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  warningText: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
});

export default memo(NetWorthCard);
