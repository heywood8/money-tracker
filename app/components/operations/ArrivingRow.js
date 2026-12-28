import React from 'react';
import { StyleSheet } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import useArrivalClock, { ARRIVALS, moved } from '../../hooks/useArrivalClock';
import { HEIGHTS } from '../../styles/designTokens';

// The accent's tint, as elsewhere for a thing pointed out.
const TINT = '1F';

export const arrivalShape = PropTypes.shape({
  kind: PropTypes.oneOf(Object.keys(ARRIVALS)).isRequired,
  rowKey: PropTypes.string,
  time: PropTypes.object.isRequired,
  startedAt: PropTypes.number,
  rowRef: PropTypes.object.isRequired,
});

/**
 * A row on its way into the operations list: the rows below make way for it, it comes
 * into place and glows for a moment.
 *
 * It has its full height from the start, for the card that folds into it, and takes the
 * room for it by a margin that starts as minus that height.
 */
const ArrivingRow = ({ arrival, color, children }) => {
  const { room, content, drop, glow } = ARRIVALS[arrival.kind];
  const time = useArrivalClock(arrival);
  const height = useSharedValue(HEIGHTS.listItem);
  const roomStyle = useAnimatedStyle(() => ({ marginBottom: -height.value * (1 - moved(time.value, room)) }));
  const contentStyle = useAnimatedStyle(() => {
    // Slows down on its way, as an ease-out cubic.
    const left = interpolate(time.value, content, [1, 0], 'clamp') ** 3;
    return { opacity: 1 - left, transform: [{ translateY: -left * drop }] };
  });
  const glowStyle = useAnimatedStyle(() => ({ opacity: interpolate(time.value, glow, [0, 1, 1, 0], 'clamp') }));

  return (
    <Animated.View
      ref={arrival.rowRef}
      style={roomStyle}
      onLayout={(event) => { height.value = event.nativeEvent.layout.height; }}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: `${color}${TINT}` }, glowStyle]}
        pointerEvents="none"
      />
      <Animated.View style={contentStyle}>{children}</Animated.View>
    </Animated.View>
  );
};

ArrivingRow.propTypes = {
  arrival: arrivalShape.isRequired,
  color: PropTypes.string.isRequired,
  children: PropTypes.node.isRequired,
};

export default ArrivingRow;
