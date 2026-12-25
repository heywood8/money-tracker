import React, { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  Easing, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withRepeat, withSpring, withTiming,
} from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import * as Currency from '../../services/currency';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { exampleAmount } from '../../utils/tourFigures';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_LINE, NAVY_PANEL, WHITE } from '../yearReview/palette';
import HeroGlow from './HeroGlow';
import { coinRadius } from './tourLayout';

/**
 * The purchases she remembers, around her: where they are as shares of the room on that
 * side, and what they cost in cups of coffee. The ponytail has the upper right corner.
 */
const MEMORIES = [
  { icon: 'coffee', cups: 1, x: 0.44, y: -1 },
  { icon: 'cart', cups: 8.3, x: -0.94, y: -0.42 },
  { icon: 'gift-outline', cups: 11, x: 1, y: -0.2 },
  { icon: 'bus', cups: 0.7, x: -0.5, y: -0.92 },
  { icon: 'movie-open-outline', cups: 3.4, x: 0.7, y: 0.66 },
  { icon: 'silverware-fork-knife', cups: 7.2, x: -0.74, y: 0.58 },
];

const SLOT_WIDTH = 132;
const PILL_HEIGHT = 36;
const POP_STAGGER_MS = 90;
const POP_SPRING = { duration: 520, dampingRatio: 0.62 };
const DRIFT = 5;
const DRIFT_MS = 6000;
// The light comes up just before the first of them: the splash screen has none.
const GLOW_LEAD_MS = 420;
const GLOW_MS = 700;

const Memory = ({ memory, index, center, reach, currency, language, drift, progress, startsAt }) => {
  const isStill = startsAt === null;
  const pop = useSharedValue(isStill ? 1 : 0);
  useEffect(() => {
    if (!isStill) pop.value = withDelay(startsAt + index * POP_STAGGER_MS, withSpring(1, POP_SPRING));
  }, [isStill, startsAt, index, pop]);

  const style = useAnimatedStyle(() => {
    // They fly apart as the page is left.
    const away = Math.max(0, progress.value);
    const spread = pop.value * (1 + away * 0.7);
    return {
      opacity: Math.min(1, pop.value * 2) * Math.max(0, 1 - away * 1.6),
      transform: [
        { translateX: memory.x * reach.x * spread },
        { translateY: memory.y * reach.y * spread + Math.sin(drift.value + index * 1.9) * DRIFT * pop.value },
        { scale: 0.4 + 0.6 * pop.value },
      ],
    };
  });

  return (
    <Animated.View style={[styles.slot, { left: center.x - SLOT_WIDTH / 2, top: center.y - PILL_HEIGHT / 2 }, style]}>
      <View style={styles.memory}>
        <Icon name={memory.icon} size={ICON_SIZE.sm} color={GOLD} />
        <StoryText color={WHITE} style={styles.amount} numberOfLines={1}>
          {Currency.formatMoney(exampleAmount(currency, memory.cups, 3), currency, { language })}
        </StoryText>
      </View>
    </Animated.View>
  );
};

const sharedValue = PropTypes.shape({ value: PropTypes.number });
const pointShape = PropTypes.shape({ x: PropTypes.number.isRequired, y: PropTypes.number.isRequired });
const pennyShape = PropTypes.shape({
  x: PropTypes.number.isRequired, y: PropTypes.number.isRequired, size: PropTypes.number.isRequired,
});

Memory.propTypes = {
  memory: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  center: pointShape.isRequired,
  reach: pointShape.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  drift: sharedValue.isRequired,
  progress: sharedValue.isRequired,
  startsAt: PropTypes.number,
};

/**
 * The light around her and the purchases that come to her mind. Decoration: the words
 * under it say the same.
 *
 * @param {number|null} startsAt When the first one comes, in ms; null to have them there.
 */
const HelloStage = ({ hello, width, currency, language, progress, startsAt }) => {
  const reduced = useReducedMotion();
  const { penny, heroHeight } = hello;
  const radius = coinRadius(penny.size);
  const reach = {
    // Wide enough to clear her, and never past the edge of the screen.
    x: Math.min(width / 2 - SLOT_WIDTH / 2 + SPACING.sm, radius + 84),
    y: Math.min(heroHeight / 2 - PILL_HEIGHT, radius + 76),
  };

  const isStill = reduced || startsAt === null;
  const drift = useSharedValue(0);
  const light = useSharedValue(isStill ? 1 : 0);
  useEffect(() => {
    if (!isStill) light.value = withDelay(startsAt - GLOW_LEAD_MS, withTiming(1, { duration: GLOW_MS }));
    if (!reduced) drift.value = withRepeat(withTiming(2 * Math.PI, { duration: DRIFT_MS, easing: Easing.linear }), -1, false);
  }, [isStill, startsAt, reduced, drift, light]);

  // It reaches past the edge of the screen, so it goes out before the next page is in.
  const glow = useDerivedValue(() => light.value * Math.max(0, 1 - Math.max(0, progress.value) * 1.4));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <HeroGlow penny={penny} light={glow} />
      {MEMORIES.map((memory, index) => (
        <Memory
          key={memory.icon}
          memory={memory}
          index={index}
          center={penny}
          reach={reach}
          currency={currency}
          language={language}
          drift={drift}
          progress={progress}
          startsAt={isStill ? null : startsAt}
        />
      ))}
    </View>
  );
};

HelloStage.propTypes = {
  hello: PropTypes.shape({ penny: pennyShape.isRequired, heroHeight: PropTypes.number.isRequired }).isRequired,
  width: PropTypes.number.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  progress: sharedValue.isRequired,
  startsAt: PropTypes.number,
};

const styles = StyleSheet.create({
  amount: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  memory: {
    alignItems: 'center',
    backgroundColor: NAVY_PANEL,
    borderColor: NAVY_LINE,
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    height: PILL_HEIGHT,
    paddingHorizontal: SPACING.md,
  },
  slot: {
    alignItems: 'center',
    position: 'absolute',
    width: SLOT_WIDTH,
  },
});

export default memo(HelloStage);
