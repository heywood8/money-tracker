import React from 'react';
import { StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { GOLD } from '../yearReview/palette';

// How far the light reaches, in sizes of the mark it is behind.
const REACH = 1.7;

/** The light behind Penny when she has the screen to herself. `light` is its strength, 0 to 1. */
const HeroGlow = ({ penny, light }) => {
  const reach = penny.size * REACH;
  const style = useAnimatedStyle(() => ({ opacity: light.value }));
  return (
    <Animated.View
      style={[styles.glow, { left: penny.x - reach, top: penny.y - reach, width: 2 * reach, height: 2 * reach }, style]}
      pointerEvents="none"
    >
      <Svg width={2 * reach} height={2 * reach} viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id="tourGlow" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={GOLD} stopOpacity="0.3" />
            <Stop offset="0.45" stopColor={GOLD} stopOpacity="0.1" />
            <Stop offset="1" stopColor={GOLD} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx="50" cy="50" r="50" fill="url(#tourGlow)" />
      </Svg>
    </Animated.View>
  );
};

HeroGlow.propTypes = {
  penny: PropTypes.shape({
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired,
    size: PropTypes.number.isRequired,
  }).isRequired,
  light: PropTypes.shape({ value: PropTypes.number }).isRequired,
};

const styles = StyleSheet.create({
  glow: {
    position: 'absolute',
  },
});

export default HeroGlow;
