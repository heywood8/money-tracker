import React, { memo, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  Easing, FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming,
} from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import useTimedSteps from '../../hooks/useTimedSteps';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { exampleAmount } from '../../utils/tourFigures';
import { StoryText } from '../yearReview/StoryText';
import { AMBER, GOLD, GOLD_INK, NAVY, NAVY_KEY, NAVY_LINE, NAVY_MUTED, WHITE } from '../yearReview/palette';
import TourPanel from './TourPanel';
import { COFFEE, GROCERIES, RESTAURANTS, TAXI } from './tourCategories';
import { bankLayout } from './tourLayout';

/**
 * The scene, step by step: a payment comes, its amount and shop are marked, it becomes a
 * record; the next one becomes a record with nothing done to it. The wait before each.
 */
const DELAYS = [500, 800, 850, 1150, 750];
const FIRST_CARD = 1;
const MARKED = 2;
const FIRST_RECORD = 3;
const SECOND_CARD = 4;
const SECOND_RECORD = 5;

const MARK_MS = 260;
const FLIGHT_MS = 460;
const FLIGHT_EASING = Easing.bezier(0.3, 0, 0.1, 1);
const GLOW_MS = 700;
const GLOW_INSET = SPACING.sm;
const PANEL_BORDER = 1;
const CARD_SPRING = { duration: 420, dampingRatio: 0.75 };

/** Shop names as a terminal prints them, which is the same everywhere. */
const PAYMENTS = [
  { id: 'market', shop: 'GREEN MARKET', cups: 5.2, category: GROCERIES },
  { id: 'taxi', shop: 'CITY TAXI', cups: 2.4, category: TAXI },
];

/** A highlighter over the text it is behind. */
const Marked = ({ isOn, delay, children }) => {
  const swipe = useSharedValue(0);
  useEffect(() => {
    swipe.value = isOn ? withDelay(delay, withTiming(1, { duration: MARK_MS })) : 0;
  }, [isOn, delay, swipe]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: swipe.value }] }));
  return (
    <View style={styles.marked}>
      <View style={styles.mark}>
        <Animated.View style={[styles.ink, style]} />
      </View>
      {children}
    </View>
  );
};

Marked.propTypes = {
  isOn: PropTypes.bool.isRequired,
  delay: PropTypes.number.isRequired,
  children: PropTypes.node,
};

/** A payment notification as the phone shows it. */
const PaymentCard = ({ payment, amount, isMarked, box, t }) => {
  const reduced = useReducedMotion();
  const drop = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) drop.value = withSpring(1, CARD_SPRING);
  }, [reduced, drop]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, drop.value * 1.6),
    transform: [{ translateY: (drop.value - 1) * 46 }, { scale: 0.94 + 0.06 * drop.value }],
  }));
  return (
    <Animated.View style={[styles.card, box, style]}>
      <View style={styles.bank}>
        <Icon name="bank" size={20} color={WHITE} />
      </View>
      <View style={styles.cardText}>
        <StoryText color={NAVY} style={styles.cardTitle} numberOfLines={1}>{t('tour_bank_payment')}</StoryText>
        <View style={styles.cardLine}>
          <Marked isOn={isMarked} delay={0}>
            <StoryText color={NAVY} style={styles.cardAmount}>{amount}</StoryText>
          </Marked>
          <Marked isOn={isMarked} delay={MARK_MS}>
            <StoryText color={NAVY} style={styles.cardShop}>{payment.shop}</StoryText>
          </Marked>
        </View>
      </View>
    </Animated.View>
  );
};

const boxShape = PropTypes.shape({
  left: PropTypes.number.isRequired,
  top: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  height: PropTypes.number.isRequired,
});

PaymentCard.propTypes = {
  payment: PropTypes.object.isRequired,
  amount: PropTypes.string.isRequired,
  isMarked: PropTypes.bool.isRequired,
  box: boxShape.isRequired,
  t: PropTypes.func.isRequired,
};

/**
 * A line of the day. One that has just been written flies in from the notification,
 * `flight` dp above, and glows for a moment; the ones under it make room.
 */
const LedgerRow = ({ record, index, width, height, headerHeight, flight, t }) => {
  const reduced = useReducedMotion();
  const isFlying = record.isAutomatic && !reduced;
  const top = useSharedValue(index * height);
  const fly = useSharedValue(isFlying ? 1 : 0);
  const glow = useSharedValue(isFlying ? 1 : 0);
  useEffect(() => {
    top.value = withTiming(index * height, { duration: FLIGHT_MS, easing: FLIGHT_EASING });
  }, [index, height, top]);
  useEffect(() => {
    if (!isFlying) return;
    fly.value = withTiming(0, { duration: FLIGHT_MS, easing: FLIGHT_EASING });
    glow.value = withDelay(FLIGHT_MS, withTiming(0, { duration: GLOW_MS }));
  }, [isFlying, fly, glow]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, (1 - fly.value) * 3),
    transform: [{ translateY: top.value - fly.value * flight }, { scale: 1 - 0.06 * fly.value }],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const name = t(record.category.nameKey);
  return (
    <Animated.View style={[styles.row, { top: headerHeight, width, height }, style]}>
      <Animated.View
        style={[styles.rowGlow, { width: width - 2 * GLOW_INSET, height: height - GLOW_INSET }, glowStyle]}
      />
      <View>
        <View style={styles.rowIcon}>
          <Icon name={record.category.icon} size={20} color={GOLD} />
        </View>
        {record.isAutomatic ? (
          <View style={styles.bolt}>
            <Icon name="lightning-bolt" size={11} color={GOLD_INK} />
          </View>
        ) : null}
      </View>
      <View style={styles.rowText}>
        <StoryText color={WHITE} style={styles.rowName} numberOfLines={1}>{name}</StoryText>
        {record.shop ? <StoryText color={NAVY_MUTED} style={styles.rowShop} numberOfLines={1}>{record.shop}</StoryText> : null}
      </View>
      <StoryText color={WHITE} style={styles.rowAmount} numberOfLines={1}>{record.money}</StoryText>
    </Animated.View>
  );
};

LedgerRow.propTypes = {
  record: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  height: PropTypes.number.isRequired,
  headerHeight: PropTypes.number.isRequired,
  flight: PropTypes.number.isRequired,
  t: PropTypes.func.isRequired,
};

/**
 * Bank notifications turning into records, played for the user: there is nothing to try
 * before the phone has a bank to listen to. The user's own purchase is already in the
 * day the payments are added to.
 */
const BankStage = ({ layout, currency, language, t, isCurrent, purchase, onLand }) => {
  const reduced = useReducedMotion();
  const step = useTimedSteps(DELAYS, { isRunning: isCurrent, isInstant: reduced });
  const { card, ledger, headerHeight, rowHeight, rowCount } = bankLayout(layout);

  const landed = step === FIRST_RECORD || step === SECOND_RECORD;
  const wasLandedRef = useRef(landed);
  useEffect(() => {
    if (landed && !wasLandedRef.current) {
      haptics.selection();
      onLand();
    }
    wasLandedRef.current = landed;
  }, [landed, onLand]);

  const written = (category, cups) => ({ id: category.id, category, amount: exampleAmount(currency, cups, 3) });
  const booked = PAYMENTS.map((payment) => ({
    ...payment, amount: exampleAmount(currency, payment.cups, 3), isAutomatic: true,
  }));
  const [first, second] = booked;
  const payment = step >= SECOND_CARD ? second : first;
  const records = [
    ...(step >= SECOND_RECORD ? [second] : []),
    ...(step >= FIRST_RECORD ? [first] : []),
    purchase ? { id: 'own', category: purchase.category, amount: purchase.amount } : written(COFFEE, 1),
    written(RESTAURANTS, 7.2),
  ].slice(0, rowCount);
  const spent = records.reduce((sum, { amount }) => Currency.add(sum, amount, currency), '0');
  const money = (amount) => Currency.formatMoney(amount, currency, { language });
  const flight = ledger.top + headerHeight - card.top;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {step >= FIRST_CARD ? (
        <PaymentCard
          key={payment.id}
          payment={payment}
          amount={money(payment.amount)}
          isMarked={payment === first ? step >= MARKED : step >= SECOND_RECORD}
          box={card}
          t={t}
        />
      ) : null}
      <TourPanel box={ledger} testID="tour-ledger">
        <View style={[styles.header, { height: headerHeight }]}>
          <StoryText color={NAVY_MUTED} style={styles.headerText}>{t('today')}</StoryText>
          <Animated.View key={spent} entering={FadeIn.duration(DURATION.normal)}>
            <StoryText color={WHITE} style={styles.headerText}>{money(spent)}</StoryText>
          </Animated.View>
        </View>
        {records.map((record, index) => (
          <LedgerRow
            key={record.id}
            record={{ ...record, money: money(record.amount) }}
            index={index}
            width={ledger.width - 2 * PANEL_BORDER}
            height={rowHeight}
            headerHeight={headerHeight}
            flight={flight}
            t={t}
          />
        ))}
      </TourPanel>
    </View>
  );
};

BankStage.propTypes = {
  layout: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  isCurrent: PropTypes.bool.isRequired,
  purchase: PropTypes.shape({ amount: PropTypes.string.isRequired, category: PropTypes.object.isRequired }),
  onLand: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  bank: {
    alignItems: 'center',
    backgroundColor: NAVY,
    borderRadius: BORDER_RADIUS.pill,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  bolt: {
    alignItems: 'center',
    backgroundColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    bottom: -2,
    height: 16,
    justifyContent: 'center',
    position: 'absolute',
    right: -4,
    width: 16,
  },
  card: {
    alignItems: 'center',
    backgroundColor: WHITE,
    borderRadius: BORDER_RADIUS.xl,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    position: 'absolute',
  },
  cardAmount: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.bold,
  },
  cardLine: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  cardShop: {
    fontSize: FONT_SIZE.base,
  },
  cardText: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
    opacity: 0.7,
  },
  header: {
    alignItems: 'center',
    borderBottomColor: NAVY_LINE,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
  },
  headerText: {
    fontSize: FONT_SIZE.md,
    fontVariant: ['tabular-nums'],
    fontWeight: FONT_WEIGHT.bold,
  },
  ink: {
    backgroundColor: AMBER,
    borderRadius: BORDER_RADIUS.sm,
    height: '100%',
    opacity: 0.75,
    transformOrigin: [0, 0, 0],
    width: '100%',
  },
  mark: {
    bottom: 0,
    left: -4,
    position: 'absolute',
    right: -4,
    top: 0,
  },
  marked: {
    justifyContent: 'center',
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    left: 0,
    paddingHorizontal: SPACING.lg,
    position: 'absolute',
  },
  rowAmount: {
    fontSize: FONT_SIZE.base,
    fontVariant: ['tabular-nums'],
    fontWeight: FONT_WEIGHT.bold,
  },
  rowGlow: {
    backgroundColor: NAVY_KEY,
    borderColor: GOLD,
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1.5,
    left: GLOW_INSET,
    position: 'absolute',
    top: GLOW_INSET / 2,
  },
  rowIcon: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.pill,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  rowName: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.medium,
  },
  rowShop: {
    fontSize: FONT_SIZE.sm,
  },
  rowText: {
    flex: 1,
  },
});

export default memo(BankStage);
