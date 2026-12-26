import React, { memo, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { FadeIn } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { isZeroAmount, typeAmountKey, typedAmountValue } from '../../utils/keypadAmount';
import Tappable from '../Tappable';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_KEY, NAVY_MUTED, NAVY_PANEL, WHITE } from '../yearReview/palette';
import TourAmount from './TourAmount';
import { CurrencyChip } from './TourChip';
import TourKeypad from './TourKeypad';
import TourPanel from './TourPanel';
import { setupPanel } from './tourLayout';

const RIPPLE = { color: `${GOLD}40` };

/** The two accounts Penny opens. More of them, and other kinds, are a matter for the app. */
export const SETUP_ACCOUNTS = [
  { id: 'card', nameKey: 'tour_card', icon: 'credit-card-outline' },
  { id: 'cash', nameKey: 'tour_cash', icon: 'cash' },
];

const Box = ({ account, name, amount, language, isActive, height, size, onPress }) => (
  <Tappable
    onPress={() => onPress(account.id)}
    android_ripple={RIPPLE}
    style={[styles.box, { height }, isActive && styles.activeBox]}
    accessibilityRole="radio"
    accessibilityState={{ checked: isActive }}
    accessibilityLabel={`${name}: ${typedAmountValue(amount)}`}
    testID={`tour-box-${account.id}`}
  >
    <View style={styles.boxTitle}>
      <Icon name={account.icon} size={ICON_SIZE.sm} color={isActive ? GOLD : NAVY_MUTED} />
      <StoryText color={isActive ? GOLD : NAVY_MUTED} style={styles.boxName} numberOfLines={1}>{name}</StoryText>
    </View>
    <TourAmount amount={amount} language={language} size={size} isActive={isActive} testID={`tour-balance-${account.id}`} />
  </Tappable>
);

Box.propTypes = {
  account: PropTypes.shape({ id: PropTypes.string.isRequired, icon: PropTypes.string.isRequired }).isRequired,
  name: PropTypes.string.isRequired,
  amount: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  isActive: PropTypes.bool.isRequired,
  height: PropTypes.number.isRequired,
  size: PropTypes.number.isRequired,
  onPress: PropTypes.func.isRequired,
};

/**
 * The only thing the app needs to know before it can start, typed on the keypad of the
 * record page. Nothing here has to be filled in.
 *
 * @param {Object} balances The typed text by account id.
 * @param {string} active The account the keys go to.
 */
const SetupStage = ({ layout, currency, language, t, balances, active, onType, onActivate, onCurrencyPress }) => {
  const panel = setupPanel(layout);
  const decimals = Currency.getDecimalPlaces(currency);
  const typeKey = useCallback((key) => {
    onType(active, (amount) => typeAmountKey(amount, key, decimals));
  }, [active, decimals, onType]);
  const activate = useCallback((id) => {
    haptics.selection();
    onActivate(id);
  }, [onActivate]);
  // One figure needs no sum.
  const filled = SETUP_ACCOUNTS.map(({ id }) => balances[id]).filter((amount) => !isZeroAmount(amount));
  const sum = filled.reduce((total, amount) => Currency.add(total, typedAmountValue(amount), currency), '0');
  const total = filled.length > 1 ? `= ${Currency.formatMoney(sum, currency, { language })}` : null;

  return (
    <TourPanel box={layout.stage} style={[styles.panel, { padding: panel.padding }]}>
      <View style={[styles.header, { height: panel.headerHeight }]}>
        <CurrencyChip currency={currency} t={t} onPress={onCurrencyPress} />
        {total ? (
          <Animated.View entering={FadeIn.duration(DURATION.normal)} style={styles.total}>
            <StoryText color={WHITE} style={styles.totalText} numberOfLines={1} testID="tour-total">{total}</StoryText>
          </Animated.View>
        ) : null}
      </View>
      <View style={styles.boxes} accessibilityRole="radiogroup">
        {SETUP_ACCOUNTS.map((account) => (
          <Box
            key={account.id}
            account={account}
            name={t(account.nameKey)}
            amount={balances[account.id]}
            language={language}
            isActive={active === account.id}
            height={panel.boxHeight}
            size={panel.amount}
            onPress={activate}
          />
        ))}
      </View>
      <TourKeypad keyHeight={panel.keyHeight} gap={panel.keyGap} decimals={decimals} onKey={typeKey} t={t} />
    </TourPanel>
  );
};

SetupStage.propTypes = {
  layout: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  balances: PropTypes.objectOf(PropTypes.string).isRequired,
  active: PropTypes.string.isRequired,
  onType: PropTypes.func.isRequired,
  onActivate: PropTypes.func.isRequired,
  onCurrencyPress: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  activeBox: {
    backgroundColor: NAVY_PANEL,
    borderColor: GOLD,
  },
  box: {
    backgroundColor: NAVY_KEY,
    borderColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 2,
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  boxName: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  boxTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  boxes: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
  },
  panel: {
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  total: {
    flexShrink: 1,
  },
  totalText: {
    fontSize: FONT_SIZE.lg,
    fontVariant: ['tabular-nums'],
    fontWeight: FONT_WEIGHT.bold,
  },
});

export default memo(SetupStage);
