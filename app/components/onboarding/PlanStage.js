import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import * as Currency from '../../services/currency';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { exampleAmount } from '../../utils/tourFigures';
import { StoryText } from '../yearReview/StoryText';
import { DAY_COLORS, GOLD, NAVY_FAINT, NAVY_KEY, NAVY_MUTED, NAVY_PANEL, RECORD_COIN, WHITE } from '../yearReview/palette';
import RollHeader from './RollHeader';
import RollPanel from './RollPanel';
import { GROCERIES } from './tourCategories';
import { PLAN_FIXED_STEPS, PLAN_HOME, PLAN_RESTAURANTS, PLAN_STEPS } from './tourLayout';

const STRIDE = 1;
const DAYS_IN_MONTH = 30;
// What one step of the plan is worth.
const CUPS_IN_STEP = 11;

/** The limit she has been rolled to, and what it makes a day. */
export const planAmounts = (limit, currency, language) => {
  const step = Number(exampleAmount(currency, CUPS_IN_STEP));
  const money = (value) => Currency.formatMoney(value, currency, { language, whole: true });
  return {
    limit: money(step * limit),
    perDay: money(Number(((step * limit) / DAYS_IN_MONTH).toPrecision(2))),
    home: money(step * PLAN_HOME),
    restaurants: money(step * PLAN_RESTAURANTS),
    free: money(step * (PLAN_STEPS - PLAN_FIXED_STEPS - limit)),
  };
};

const LegendRow = ({ color, isHollow, name, amount, height, isStrong }) => (
  <View style={[styles.legendRow, { height }]}>
    <View style={[styles.dot, isHollow ? styles.hollowDot : { backgroundColor: color, borderColor: color }]} />
    <StoryText color={isStrong ? WHITE : NAVY_MUTED} style={[styles.legendText, styles.legendName]} numberOfLines={1}>{name}</StoryText>
    <StoryText color={isStrong ? WHITE : NAVY_MUTED} style={[styles.legendText, styles.legendAmount]}>{amount}</StoryText>
  </View>
);

LegendRow.propTypes = {
  color: PropTypes.string,
  isHollow: PropTypes.bool,
  name: PropTypes.string.isRequired,
  amount: PropTypes.string.isRequired,
  height: PropTypes.number.isRequired,
  isStrong: PropTypes.bool,
};

/**
 * An example month as one bar of money, with Penny standing on the end of the limit she
 * is rolled to: what it gains, the free money loses.
 */
const PlanStage = ({ layout, plan, roll, currency, language, t }) => {
  const { bar, legend, stepWidth } = plan;
  const limit = roll.step - PLAN_FIXED_STEPS;
  const amounts = planAmounts(limit, currency, language);
  const name = t(GROCERIES.nameKey);

  const fixedWidth = PLAN_FIXED_STEPS * stepWidth;
  const room = bar.width - fixedWidth;
  const { rolled } = roll;
  const startWidth = roll.startStep * stepWidth - fixedWidth;
  // As wide as it could ever be, and pushed back under the fixed part by the rest.
  const limitStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: startWidth + rolled.value * stepWidth - room }],
  }));

  return (
    <RollPanel
      box={layout.stage}
      spot={plan.spot}
      roll={roll}
      stride={STRIDE}
      label={name}
      value={amounts.limit}
      testID="tour-plan"
    >
      <RollHeader
        box={plan.header}
        isCompact={layout.isCompact}
        title={name}
        amount={amounts.limit}
        note={layout.isCompact ? undefined : t('tour_plan_per_day').replace('{amount}', amounts.perDay)}
        t={t}
        testID="tour-plan-amount"
      />
      <View style={[styles.bar, bar]}>
        <View style={[styles.limit, { left: fixedWidth, width: room }]}>
          <Animated.View style={[styles.limitFill, { width: room, height: bar.height }, limitStyle]} />
        </View>
        <View style={[styles.part, styles.home, { width: PLAN_HOME * stepWidth }]} />
        <View style={[styles.part, styles.restaurants, { left: PLAN_HOME * stepWidth, width: PLAN_RESTAURANTS * stepWidth }]} />
      </View>
      <View style={[styles.legend, { left: legend.left, top: legend.top, width: legend.width }]}>
        <LegendRow color={DAY_COLORS[1]} name={t('rent')} amount={amounts.home} height={legend.rowHeight} />
        <LegendRow color={RECORD_COIN} name={t('restaurants')} amount={amounts.restaurants} height={legend.rowHeight} />
        <LegendRow color={GOLD} name={name} amount={amounts.limit} height={legend.rowHeight} isStrong />
        <LegendRow isHollow name={t('budget_free')} amount={amounts.free} height={legend.rowHeight} />
      </View>
    </RollPanel>
  );
};

PlanStage.propTypes = {
  layout: PropTypes.object.isRequired,
  plan: PropTypes.object.isRequired,
  roll: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  bar: {
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
    position: 'absolute',
  },
  dot: {
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 2,
    height: 14,
    width: 14,
  },
  hollowDot: {
    backgroundColor: NAVY_PANEL,
    borderColor: NAVY_FAINT,
  },
  home: {
    backgroundColor: DAY_COLORS[1],
    left: 0,
  },
  legend: {
    position: 'absolute',
  },
  legendAmount: {
    fontVariant: ['tabular-nums'],
    fontWeight: FONT_WEIGHT.bold,
  },
  legendName: {
    flex: 1,
  },
  legendRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  legendText: {
    fontSize: FONT_SIZE.base,
  },
  limit: {
    bottom: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
  },
  limitFill: {
    backgroundColor: GOLD,
  },
  part: {
    borderRightColor: NAVY_PANEL,
    borderRightWidth: 2,
    bottom: 0,
    position: 'absolute',
    top: 0,
  },
  restaurants: {
    backgroundColor: RECORD_COIN,
  },
});

export default memo(PlanStage);
