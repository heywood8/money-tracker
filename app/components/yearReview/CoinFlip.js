import React, { useCallback, useMemo, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Tappable from '../Tappable';
import * as haptics from '../../services/haptics';
import { isReduceMotionEnabled } from '../../utils/reducedMotion';

const PERSPECTIVE = 900;
// How much closer the coin comes while it stands on edge.
const LIFT = 1.1;
// Loose enough to rock once as it lands.
const SPRING = { stiffness: 45, damping: 8.5, mass: 1 };
// The sides trade places when the coin is edge-on, and only then: a wider gap
// would show through as a cross-fade.
const EDGE = 0.001;
// The turning coin answers the tap; a ripple would hang in the air around it.
const NO_RIPPLE = { color: 'transparent' };

/** What `turns`, the number of half turns so far, looks like on each side. */
const sideStyles = (turns) => {
  const scale = Animated.modulo(turns, 1).interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, LIFT, 1] });
  const round = Animated.modulo(turns, 2);
  const inputRange = [0, 0.5, 0.5 + EDGE, 1.5, 1.5 + EDGE, 2];
  const side = (degrees, opacity) => ({
    opacity: round.interpolate({ inputRange, outputRange: opacity }),
    transform: [
      { perspective: PERSPECTIVE },
      { scale },
      { rotateY: turns.interpolate({ inputRange: [0, 1], outputRange: degrees }) },
    ],
  });
  return {
    heads: side(['0deg', '180deg'], [1, 1, 0, 0, 1, 1]),
    // Half a turn behind, or it would come up mirrored.
    tails: side(['-180deg', '0deg'], [0, 0, 1, 1, 0, 0]),
  };
};

/**
 * A coin that turns over when tapped. It always turns the same way, and a tap in
 * mid-air sends it on for another half turn. With "Remove animations" on it just
 * shows its other side.
 */
const CoinFlip = ({ size, heads, tails, accessibilityLabel, testID }) => {
  const turns = useRef(new Animated.Value(0)).current;
  const targetRef = useRef(0);
  const styleOf = useMemo(() => sideStyles(turns), [turns]);

  const flip = useCallback(() => {
    haptics.selection();
    targetRef.current += 1;
    if (isReduceMotionEnabled()) {
      turns.setValue(targetRef.current);
      return;
    }
    Animated.spring(turns, { toValue: targetRef.current, ...SPRING, useNativeDriver: true }).start();
  }, [turns]);

  return (
    <Tappable
      onPress={flip}
      android_ripple={NO_RIPPLE}
      style={[styles.coin, { width: size, height: size }]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <Animated.View style={[styles.side, styleOf.tails]} testID={`${testID}-tails`}>{tails}</Animated.View>
      <Animated.View style={[styles.side, styleOf.heads]} testID={`${testID}-heads`}>{heads}</Animated.View>
    </Tappable>
  );
};

CoinFlip.propTypes = {
  size: PropTypes.number.isRequired,
  heads: PropTypes.node.isRequired,
  tails: PropTypes.node.isRequired,
  accessibilityLabel: PropTypes.string.isRequired,
  testID: PropTypes.string.isRequired,
};

const styles = StyleSheet.create({
  // Tappable clips to its own box, and the coin rises out of it.
  coin: {
    overflow: 'visible',
  },
  side: {
    ...StyleSheet.absoluteFill,
  },
});

export default CoinFlip;
