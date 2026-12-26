import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from 'react-native-reanimated';
import * as haptics from '../../services/haptics';
import { DURATION, SPACING } from '../../styles/designTokens';
import { COIN_CENTER } from '../PennyFace';
import { MARK_SIZE } from '../startup/ColdStartScreen';
import PennyMark from '../startup/PennyMark';
import { toMarkDp } from '../startup/pennyPose';
import { StoryHeadline, StoryText } from '../yearReview/StoryText';
import YearCoin from '../yearReview/YearCoin';
import { NAVY_MUTED, WHITE } from '../yearReview/palette';
import HeroGlow from './HeroGlow';
import Sparks from './Sparks';
import { TourButton } from './TourChrome';
import { BODY_LINES, coinRadius } from './tourLayout';

const PERSPECTIVE = 900;
// How much closer the coin comes while it stands on edge.
const LIFT = 0.12;
const MAX_COIN = 236;
// The sparks go off as the new side turns up, the words come when it has landed.
const SPARKS_AT = 420;
const WORDS_AT = 700;

const [COIN_X, COIN_Y] = toMarkDp(COIN_CENTER, MARK_SIZE);

/**
 * The end of the first tour: Penny turns over, and on her other side is the coin of the
 * year, with the dot of this month lit by the record the user has just made. It is the
 * coin of the Year in Review, so the promise under it is one the app keeps.
 *
 * `flip` goes from 0, Penny, to 1, the coin. At 0 there is nothing here: she is drawn by
 * `TourPenny`, at the same place and in the same `pose`, and the two swap out of sight.
 */
const TourFinale = ({ layout, hello, pose, flip, isOpen, isLeaving, icon, hasRecord, t, onDone }) => {
  const reduced = useReducedMotion();
  const { penny, heroHeight } = hello;
  const pennyCoin = 2 * coinRadius(penny.size);
  const coinSize = Math.min(MAX_COIN, Math.round(heroHeight * 0.7));
  const growth = coinSize / pennyCoin;

  const now = useMemo(() => new Date(), []);
  const activeMonths = useMemo(
    () => Array.from({ length: 12 }, (_, month) => hasRecord && month === now.getMonth()),
    [hasRecord, now],
  );

  const light = useSharedValue(0);
  const words = useSharedValue(1);
  useEffect(() => {
    if (!isOpen) return;
    haptics.success();
    light.value = withTiming(1, { duration: DURATION.slow });
  }, [isOpen, light]);
  useEffect(() => {
    if (!isLeaving) return;
    words.value = withTiming(0, { duration: DURATION.fast });
    light.value = withTiming(0, { duration: DURATION.slow });
  }, [isLeaving, words, light]);
  const wordsStyle = useAnimatedStyle(() => ({ opacity: words.value }));

  // Both sides grow together, so that the edge is as high when they trade places.
  const heads = useAnimatedStyle(() => ({
    opacity: flip.value > 0 && flip.value < 0.5 ? 1 : 0,
    transform: [
      { perspective: PERSPECTIVE },
      { scale: (1 + (growth - 1) * flip.value) * (1 + LIFT * Math.sin(Math.min(1, flip.value) * Math.PI)) },
      { rotateY: `${flip.value * 180}deg` },
    ],
  }));
  const tails = useAnimatedStyle(() => ({
    opacity: flip.value >= 0.5 ? 1 : 0,
    transform: [
      { perspective: PERSPECTIVE },
      { scale: ((1 + (growth - 1) * flip.value) / growth) * (1 + LIFT * Math.sin(Math.min(1, flip.value) * Math.PI)) },
      { rotateY: `${(flip.value - 1) * 180}deg` },
    ],
  }));
  const sideOf = (size) => ({ left: penny.x - size / 2, top: penny.y - size / 2, width: size, height: size });
  const wait = reduced ? 0 : WORDS_AT;

  return (
    <>
      <HeroGlow penny={penny} light={light} />
      <Animated.View style={[styles.side, sideOf(pennyCoin), heads]} pointerEvents="none">
        <View
          style={[styles.mark, {
            left: pennyCoin / 2 - COIN_X,
            top: pennyCoin / 2 - COIN_Y,
            transform: [{ scale: penny.size / MARK_SIZE }],
          }]}
        >
          <PennyMark size={MARK_SIZE} {...pose} />
        </View>
      </Animated.View>
      {isOpen && !isLeaving ? (
        <View style={[styles.side, sideOf(coinSize)]} pointerEvents="none">
          <Sparks from={coinSize * 0.45} to={coinSize * 0.85} delay={SPARKS_AT} />
        </View>
      ) : null}
      <Animated.View style={[styles.side, sideOf(coinSize), tails]} pointerEvents="none">
        <YearCoin year={now.getFullYear()} activeMonths={activeMonths} metal="started" icon={icon} size={coinSize} />
      </Animated.View>
      {isOpen ? (
        <Animated.View
          style={[styles.layer, layout.screen, wordsStyle]}
          pointerEvents={isLeaving ? 'none' : 'box-none'}
          testID="tour-finale"
        >
          <Animated.View
            entering={FadeInDown.delay(wait).duration(DURATION.normal)}
            style={[styles.words, hello.words]}
            accessibilityLiveRegion="polite"
          >
            <StoryHeadline size={hello.title} color={WHITE} style={styles.center} accessibilityRole="header">
              {t('tour_finale_title').replace('{year}', String(now.getFullYear()))}
            </StoryHeadline>
            <StoryText
              color={NAVY_MUTED}
              style={[styles.center, styles.body, { fontSize: hello.body, lineHeight: hello.bodyLine }]}
              numberOfLines={BODY_LINES}
              adjustsFontSizeToFit
            >
              {t(hasRecord ? 'tour_finale_record' : 'tour_finale_empty')}
            </StoryText>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(wait + 120).duration(DURATION.normal)} style={[styles.footer, layout.footer]}>
            <TourButton label={t('tour_open_penny')} onPress={onDone} testID="tour-done" />
          </Animated.View>
        </Animated.View>
      ) : null}
    </>
  );
};

const sharedValue = PropTypes.shape({ value: PropTypes.number });

TourFinale.propTypes = {
  layout: PropTypes.object.isRequired,
  hello: PropTypes.object.isRequired,
  pose: PropTypes.objectOf(sharedValue).isRequired,
  flip: sharedValue.isRequired,
  isOpen: PropTypes.bool.isRequired,
  isLeaving: PropTypes.bool.isRequired,
  icon: PropTypes.string.isRequired,
  hasRecord: PropTypes.bool.isRequired,
  t: PropTypes.func.isRequired,
  onDone: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  body: {
    marginTop: SPACING.sm,
  },
  center: {
    textAlign: 'center',
  },
  footer: {
    position: 'absolute',
  },
  layer: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
  mark: {
    height: MARK_SIZE,
    position: 'absolute',
    transformOrigin: [COIN_X, COIN_Y, 0],
    width: MARK_SIZE,
  },
  side: {
    position: 'absolute',
  },
  words: {
    justifyContent: 'center',
    position: 'absolute',
  },
});

export default TourFinale;
