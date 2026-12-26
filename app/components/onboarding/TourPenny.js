import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { interpolate, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { COIN_CENTER } from '../PennyFace';
import { MARK_SIZE } from '../startup/ColdStartScreen';
import PennyMark from '../startup/PennyMark';
import { toMarkDp } from '../startup/pennyPose';
import { SMALL_MARK } from './tourLayout';

// How high she jumps between two pages.
const ARC = 36;
// The two drawings trade places half way between their sizes, in the middle of a roll.
const TRADE_SIZE = (MARK_SIZE + SMALL_MARK) / 2;

/** One drawing of her, moved about the middle of the coin. */
const Drawing = ({ size, isBig, place, pose, veil }) => {
  const [coinX, coinY] = toMarkDp(COIN_CENTER, size);
  const style = useAnimatedStyle(() => {
    const at = place.value;
    return {
      opacity: (at.size > TRADE_SIZE) === isBig ? veil.value : 0,
      transform: [
        { translateX: at.x - coinX },
        { translateY: at.y - coinY },
        { rotate: `${at.turn}deg` },
        { scale: at.size / size },
      ],
    };
  });
  return (
    <Animated.View style={[styles.drawing, { width: size, height: size, transformOrigin: [coinX, coinY, 0] }, style]}>
      <PennyMark size={size} {...pose} />
    </Animated.View>
  );
};

const sharedValue = PropTypes.shape({ value: PropTypes.any });

Drawing.propTypes = {
  size: PropTypes.number.isRequired,
  isBig: PropTypes.bool.isRequired,
  place: sharedValue.isRequired,
  pose: PropTypes.objectOf(sharedValue).isRequired,
  veil: sharedValue.isRequired,
};

/**
 * Penny, all through the tour. She is a coin, so she rolls: one full turn from page to
 * page, which leaves her upright on every one of them. Everything about her place is
 * worked out on the UI thread, from the same `progress` that moves the pages.
 *
 * She is drawn twice, large and small, because a picture shrunk to a third shimmers at
 * its edges; only one of the two is ever visible.
 *
 *   spots     where she is on each page: the middle of the coin and the mark's size
 *   progress  the page on screen, fractions between pages
 *   home      1 while she is where the splash screen draws her, 0 on the pages
 *   homeTurn  how far she has rolled on her way home, in degrees
 *   rides     where the user has rolled her to on a page: { page, x, y, turn }
 *   veil      how much of her can be seen
 *   flip      0 while she shows her face; the finale draws her other side, and her
 */
const TourPenny = ({ spots, splash, progress, home, homeTurn, rides, pose, veil, flip }) => {
  const pages = spots.map((_, index) => index);
  const xs = spots.map(({ x }) => x);
  const ys = spots.map(({ y }) => y);
  const sizes = spots.map(({ size }) => size);

  const place = useDerivedValue(() => {
    const at = progress.value;
    let x = interpolate(at, pages, xs, 'clamp');
    let y = interpolate(at, pages, ys, 'clamp') - Math.sin((at - Math.floor(at)) * Math.PI) * ARC;
    const size = interpolate(at, pages, sizes, 'clamp');
    let turn = at * 360 + homeTurn.value;
    for (const ride of rides) {
      const nearness = Math.max(0, 1 - Math.abs(at - ride.page));
      x += ride.x.value * nearness;
      y += ride.y.value * nearness;
      turn += ride.turn.value;
    }
    const mix = (from, to) => from + (to - from) * home.value;
    return { x: mix(x, splash.x), y: mix(y, splash.y), size: mix(size, splash.size), turn };
  });

  const visible = useDerivedValue(() => (flip.value > 0 ? 0 : veil.value));

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      testID="tour-penny"
    >
      <Drawing size={MARK_SIZE} isBig place={place} pose={pose} veil={visible} />
      <Drawing size={SMALL_MARK} isBig={false} place={place} pose={pose} veil={visible} />
    </View>
  );
};

const spotShape = PropTypes.shape({
  x: PropTypes.number.isRequired,
  y: PropTypes.number.isRequired,
  size: PropTypes.number.isRequired,
});

TourPenny.propTypes = {
  spots: PropTypes.arrayOf(spotShape).isRequired,
  splash: spotShape.isRequired,
  progress: sharedValue.isRequired,
  home: sharedValue.isRequired,
  homeTurn: sharedValue.isRequired,
  rides: PropTypes.arrayOf(PropTypes.shape({
    page: PropTypes.number.isRequired,
    x: sharedValue.isRequired,
    y: sharedValue.isRequired,
    turn: sharedValue.isRequired,
  })).isRequired,
  pose: PropTypes.objectOf(sharedValue).isRequired,
  veil: sharedValue.isRequired,
  flip: sharedValue.isRequired,
};

const styles = StyleSheet.create({
  drawing: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
});

export default memo(TourPenny);
