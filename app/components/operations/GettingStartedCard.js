import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import IconButton from '../IconButton';
import PennyFace from '../PennyFace';
import Tappable from '../Tappable';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { GOLD, GOLD_INK, NAVY, NAVY_KEY, NAVY_LINE, NAVY_MUTED, WHITE } from '../yearReview/palette';

const RING = 64;
const RING_WIDTH = 5;
const FACE = 44;
const STEP_ICON = 36;
// The icons stand under her, and the names of the steps under the title.
const STEP_INDENT = (RING - STEP_ICON) / 2;
// Between two arcs, in degrees: the round ends reach into it.
const GAP = 24;

const STEPS = {
  record: { icon: 'pencil-outline', nameKey: 'getting_started_record' },
  bank: { icon: 'bell-ring-outline', nameKey: 'getting_started_bank' },
  plan: { icon: 'chart-donut', nameKey: 'getting_started_plan' },
};

/** The cards that have no steps and offer one thing instead, by their mode. */
const OFFERS = {
  sample: {
    titleKey: 'getting_started_sample_title',
    bodyKey: 'getting_started_sample_body',
    buttonKey: 'getting_started_own',
    testID: 'getting-started-own',
  },
  tour: {
    titleKey: 'tour_offer_title',
    buttonKey: 'tour_offer_button',
    testID: 'getting-started-tour',
  },
};

const RIPPLE = { color: `${GOLD}33` };
const INK_RIPPLE = { color: `${GOLD_INK}33` };

const onRing = (degrees) => {
  const angle = (degrees - 90) * Math.PI / 180;
  const radius = (RING - RING_WIDTH) / 2;
  return `${(RING / 2 + radius * Math.cos(angle)).toFixed(2)} ${(RING / 2 + radius * Math.sin(angle)).toFixed(2)}`;
};

/** One of `count` equal arcs that go round clockwise from the top. */
export const stepArc = (index, count) => {
  const sweep = 360 / count;
  const from = index * sweep + GAP / 2;
  const to = (index + 1) * sweep - GAP / 2;
  const radius = (RING - RING_WIDTH) / 2;
  return `M${onRing(from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${onRing(to)}`;
};

const Arc = ({ d, color }) => (
  <Svg width={RING} height={RING}>
    <Path d={d} stroke={color} strokeWidth={RING_WIDTH} strokeLinecap="round" fill="none" />
  </Svg>
);

Arc.propTypes = {
  d: PropTypes.string.isRequired,
  color: PropTypes.string.isRequired,
};

/** Penny, with an arc round her for every step, gold once it is done. */
const PennyRing = ({ steps }) => (
  <View style={styles.ring} importantForAccessibility="no-hide-descendants" pointerEvents="none">
    {steps.map(({ id, isDone }, index) => {
      const d = stepArc(index, steps.length);
      return (
        <View key={id} style={styles.arc}>
          <Arc d={d} color={NAVY_LINE} />
          {isDone ? (
            <Animated.View entering={FadeIn.duration(DURATION.slow)} style={styles.arc} testID={`getting-started-done-${id}`}>
              <Arc d={d} color={GOLD} />
            </Animated.View>
          ) : null}
        </View>
      );
    })}
    <PennyFace size={steps.length ? FACE : RING} />
  </View>
);

const stepsShape = PropTypes.arrayOf(PropTypes.shape({
  id: PropTypes.oneOf(Object.keys(STEPS)).isRequired,
  isDone: PropTypes.bool.isRequired,
}));

PennyRing.propTypes = { steps: stepsShape.isRequired };

/**
 * The card over the operations of someone who is new: the steps they have not taken yet,
 * or, over the sample data, the way to books of their own. To someone who had the app
 * before the tour it offers the tour.
 */
const GettingStartedCard = ({ mode, steps, t, onStep, onOffer, onDismiss }) => {
  const offer = OFFERS[mode];
  const left = steps.filter(({ isDone }) => !isDone);
  const progress = left.length === 0 ? t('done') : `${steps.length - left.length} / ${steps.length}`;
  const subtitle = offer ? offer.bodyKey && t(offer.bodyKey) : progress;
  return (
    <View style={styles.card} testID="getting-started">
      <View style={styles.header}>
        <PennyRing steps={steps} />
        <View style={styles.words} accessible>
          <Text style={styles.title} accessibilityRole="header">
            {t(offer ? offer.titleKey : 'getting_started_title')}
          </Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      </View>
      {left.map(({ id }) => (
        <Tappable
          key={id}
          onPress={() => onStep(id)}
          android_ripple={RIPPLE}
          style={styles.step}
          accessibilityRole="button"
          accessibilityLabel={t(STEPS[id].nameKey)}
          testID={`getting-started-${id}`}
        >
          <View style={styles.icon}><Icon name={STEPS[id].icon} size={ICON_SIZE.sm} color={GOLD} /></View>
          <Text style={styles.stepName}>{t(STEPS[id].nameKey)}</Text>
          <Icon name="chevron-right" size={ICON_SIZE.md} color={NAVY_MUTED} />
        </Tappable>
      ))}
      {offer ? (
        <Tappable
          onPress={onOffer}
          android_ripple={INK_RIPPLE}
          style={styles.offer}
          accessibilityRole="button"
          accessibilityLabel={t(offer.buttonKey)}
          testID={offer.testID}
        >
          <Text style={styles.offerText}>{t(offer.buttonKey)}</Text>
        </Tappable>
      ) : null}
      <IconButton
        name="close"
        size={18}
        color={NAVY_MUTED}
        label={t('close')}
        onPress={onDismiss}
        style={styles.close}
        testID="getting-started-dismiss"
      />
    </View>
  );
};

GettingStartedCard.propTypes = {
  /** One of START_MODE, or TOUR_OFFER (useGettingStarted). */
  mode: PropTypes.string.isRequired,
  steps: stepsShape.isRequired,
  t: PropTypes.func.isRequired,
  onStep: PropTypes.func.isRequired,
  onOffer: PropTypes.func.isRequired,
  onDismiss: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  arc: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
  card: {
    backgroundColor: NAVY,
    borderRadius: BORDER_RADIUS.lg,
    margin: SPACING.sm,
    overflow: 'hidden',
    paddingVertical: SPACING.md,
  },
  close: {
    position: 'absolute',
    right: 0,
    top: 0,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    paddingBottom: SPACING.xs,
    paddingLeft: SPACING.lg,
    // Clear of the close button.
    paddingRight: SPACING.xxl + SPACING.lg,
  },
  icon: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.pill,
    height: STEP_ICON,
    justifyContent: 'center',
    marginHorizontal: STEP_INDENT,
    width: STEP_ICON,
  },
  offer: {
    alignItems: 'center',
    backgroundColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    minHeight: 48,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  offerText: {
    color: GOLD_INK,
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.bold,
    textAlign: 'center',
  },
  ring: {
    alignItems: 'center',
    height: RING,
    justifyContent: 'center',
    width: RING,
  },
  step: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    minHeight: 52,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
  },
  stepName: {
    color: WHITE,
    flex: 1,
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.medium,
  },
  subtitle: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.md,
  },
  title: {
    color: GOLD,
    fontSize: FONT_SIZE.lg,
    fontWeight: FONT_WEIGHT.bold,
  },
  words: {
    flex: 1,
    gap: 2,
  },
});

export default GettingStartedCard;
