import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { BORDER_RADIUS } from '../../styles/designTokens';
import { GOLD, RECORD_COIN } from '../yearReview/palette';

const COUNT = 14;
const BURST_MS = 760;
const SPARKS = Array.from({ length: COUNT }, (_, index) => ({
  angle: ((index + (index % 2) * 0.3) / COUNT) * 2 * Math.PI,
  reach: index % 2 ? 1 : 0.76,
  size: index % 3 ? 6 : 9,
  color: index % 4 === 1 ? RECORD_COIN : GOLD,
}));

const Spark = ({ spark, burst, from, to }) => {
  const style = useAnimatedStyle(() => {
    const distance = from + (to * spark.reach - from) * burst.value;
    return {
      // Out of sight before it starts, and gone by the time it stops.
      opacity: burst.value === 0 ? 0 : 1 - burst.value * burst.value,
      transform: [
        { translateX: Math.cos(spark.angle) * distance },
        { translateY: Math.sin(spark.angle) * distance },
        { scale: 1 - burst.value * 0.6 },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.spark, { width: spark.size, height: spark.size, margin: -spark.size / 2, backgroundColor: spark.color }, style]}
    />
  );
};

Spark.propTypes = {
  spark: PropTypes.object.isRequired,
  burst: PropTypes.shape({ value: PropTypes.number }).isRequired,
  from: PropTypes.number.isRequired,
  to: PropTypes.number.isRequired,
};

/**
 * One burst of gold from behind something that has just landed. Sits in the middle of
 * its parent and goes off when mounted; with reduced motion there is none.
 */
const Sparks = ({ from, to, delay = 0 }) => {
  const reduced = useReducedMotion();
  const burst = useSharedValue(0);
  useEffect(() => {
    if (!reduced) burst.value = withDelay(delay, withTiming(1, { duration: BURST_MS, easing: Easing.out(Easing.cubic) }));
  }, [reduced, delay, burst]);
  if (reduced) return null;
  return (
    <View style={styles.middle} pointerEvents="none">
      {SPARKS.map((spark) => <Spark key={spark.angle} spark={spark} burst={burst} from={from} to={to} />)}
    </View>
  );
};

Sparks.propTypes = {
  from: PropTypes.number.isRequired,
  to: PropTypes.number.isRequired,
  delay: PropTypes.number,
};

const styles = StyleSheet.create({
  middle: {
    height: 0,
    left: '50%',
    position: 'absolute',
    top: '50%',
    width: 0,
  },
  spark: {
    borderRadius: BORDER_RADIUS.pill,
    left: 0,
    position: 'absolute',
    top: 0,
  },
});

export default Sparks;
