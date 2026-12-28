import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { arrivalShape } from './ArrivingRow';
import { FOLD_DURATION, moved, startArrival } from '../../hooks/useArrivalClock';
import { BORDER_RADIUS } from '../../styles/designTokens';

// The card's own content goes first, so that what shrinks is an empty sheet.
const CONTENT_GONE = 170;
// The sheet lies on the row for a moment while the row's content shows up under it.
const LIES_ON_ROW = [FOLD_DURATION - 60, FOLD_DURATION + 40];
const FOLD_END = LIES_ON_ROW[1];

/**
 * The frame of the review card. Once the card is saved it carries the card into the row
 * the operation has got in the list: the content fades, the sheet shrinks and travels.
 *
 * It wraps the card all the time, so a card that folds is the very one that was tapped,
 * with everything the user had open on it.
 */
const CardFold = ({ from = null, to = null, arrival = null, colors, onFolded, children }) => {
  const still = useSharedValue(0);
  const time = arrival ? arrival.time : still;
  useEffect(() => {
    if (!to) return undefined;
    startArrival(arrival);
    const timer = setTimeout(onFolded, FOLD_END);
    return () => clearTimeout(timer);
  }, [to, arrival, onFolded]);

  const sheetStyle = useAnimatedStyle(() => {
    if (!from) return {};
    const end = to ?? from;
    const progress = moved(time.value, FOLD_DURATION);
    return {
      width: from.width + (end.width - from.width) * progress,
      height: from.height + (end.height - from.height) * progress,
      opacity: interpolate(time.value, LIES_ON_ROW, [1, 0], 'clamp'),
      transform: [
        { translateX: (end.x - from.x) * progress },
        { translateY: (end.y - from.y) * progress },
      ],
    };
  }, [from, to, time]);
  const contentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(time.value, [0, CONTENT_GONE], [1, 0], 'clamp'),
  }), [time]);

  return (
    <Animated.View style={from ? [styles.sheet, { backgroundColor: colors.surface }, sheetStyle] : null}>
      <Animated.View style={from ? [{ width: from.width, height: from.height }, contentStyle] : null}>
        {children}
      </Animated.View>
    </Animated.View>
  );
};

/**
 * What the card leaves of its place: it closes up as the card folds, so the list comes
 * along with the card. Negative when what comes in its place is taller.
 */
export const FoldGap = ({ arrival, height }) => {
  const { time } = arrival;
  const style = useAnimatedStyle(
    () => ({ marginTop: height * (1 - moved(time.value, FOLD_DURATION)) }),
    [height, time],
  );
  return <Animated.View testID="fold-gap" style={style} />;
};

FoldGap.propTypes = {
  arrival: arrivalShape.isRequired,
  height: PropTypes.number.isRequired,
};

const rectShape = PropTypes.shape({
  x: PropTypes.number.isRequired,
  y: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  height: PropTypes.number.isRequired,
});

CardFold.propTypes = {
  // Where the card stood, once it is saved.
  from: rectShape,
  // Where its row is, in the same coordinates: the fold starts when this is known.
  to: rectShape,
  // The row's arrival, whose clock both keep.
  arrival: arrivalShape,
  colors: PropTypes.object.isRequired,
  onFolded: PropTypes.func,
  children: PropTypes.node.isRequired,
};

const styles = StyleSheet.create({
  sheet: {
    borderRadius: BORDER_RADIUS.md,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
  },
});

export default CardFold;
