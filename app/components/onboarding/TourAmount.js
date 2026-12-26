import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { BORDER_RADIUS } from '../../styles/designTokens';
import { groupAmountText } from '../../utils/groupedAmount';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_FAINT, WHITE } from '../yearReview/palette';

const BLINK_MS = 90;
const REST_MS = 480;

const Caret = ({ height }) => {
  const reduced = useReducedMotion();
  const visible = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    visible.value = withRepeat(withSequence(
      withDelay(REST_MS, withTiming(0, { duration: BLINK_MS })),
      withDelay(REST_MS, withTiming(1, { duration: BLINK_MS })),
    ), -1, false);
  }, [reduced, visible]);
  const style = useAnimatedStyle(() => ({ opacity: visible.value }));
  return <Animated.View style={[styles.caret, { height }, style]} />;
};

Caret.propTypes = { height: PropTypes.number.isRequired };

/** An amount being typed on the keypad, with a caret while the keys go into it. */
const TourAmount = ({ amount, language, size, isActive, testID }) => (
  <View style={styles.line}>
    <StoryText
      color={amount ? WHITE : NAVY_FAINT}
      style={[styles.amount, { fontSize: size, lineHeight: Math.round(size * 1.2) }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      testID={testID}
    >
      {amount ? groupAmountText(amount, language) : '0'}
    </StoryText>
    {isActive ? <Caret height={Math.round(size * 0.85)} /> : null}
  </View>
);

TourAmount.propTypes = {
  amount: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  size: PropTypes.number.isRequired,
  isActive: PropTypes.bool.isRequired,
  testID: PropTypes.string,
};

const styles = StyleSheet.create({
  amount: {
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  caret: {
    backgroundColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    marginLeft: 3,
    width: 3,
  },
  line: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
  },
});

export default TourAmount;
