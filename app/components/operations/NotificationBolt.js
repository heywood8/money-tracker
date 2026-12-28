import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import useArrivalClock, { ARRIVALS } from '../../hooks/useArrivalClock';
import { arrivalShape } from './ArrivingRow';

// By how the operation came from its notification (`fromNotification`): filled when Penny
// booked it on its own, hollow when the user picked its category and name on a card.
const GLYPHS = { automatic: 'lightning-bolt', confirmed: 'lightning-bolt-outline' };

/** The bolt in words: the translation a row adds to its accessibility label. */
export const BOLT_LABEL_KEYS = { automatic: 'added_automatically', confirmed: 'from_bank_notification' };

/**
 * The bolt after the title of an operation made from a bank notification: in the accent
 * colour in the lists, in gold in the first-launch tour (BankStage), which has colours of
 * its own.
 *
 * It goes into the title's row, where a long title is cut before it. Lower than the
 * title, it leaves the row's height alone: OperationsList lays its rows out before they
 * render. Only a picture: the row says it in words (BOLT_LABEL_KEYS).
 */
const NotificationBolt = ({ kind, color, size = 14, arrival }) => {
  const bolt = (
    <Icon
      name={GLYPHS[kind]}
      // A little larger when hollow, or the hollow closes up.
      size={kind === 'confirmed' ? size + 2 : size}
      color={color}
      style={styles.bolt}
      testID="op-from-notification"
    />
  );
  return arrival ? <PoppingBolt arrival={arrival}>{bolt}</PoppingBolt> : bolt;
};

NotificationBolt.propTypes = {
  kind: PropTypes.oneOf(Object.keys(GLYPHS)).isRequired,
  color: PropTypes.string,
  size: PropTypes.number,
  // Of a row that is just coming into the list: the bolt pops in after it.
  arrival: arrivalShape,
};

// Grows a little past its size and settles back.
const PoppingBolt = ({ arrival, children }) => {
  const { bolt } = ARRIVALS[arrival.kind];
  const clock = useArrivalClock(arrival);
  const style = useAnimatedStyle(() => {
    const left = interpolate(clock.value, bolt, [1, 0], 'clamp');
    return { transform: [{ scale: 1 - 2.4 * left ** 3 + 1.4 * left ** 2 }] };
  });
  return <Animated.View style={style}>{children}</Animated.View>;
};

PoppingBolt.propTypes = {
  arrival: arrivalShape.isRequired,
  children: PropTypes.node.isRequired,
};

const styles = StyleSheet.create({
  // The glyph is narrow: this takes back some of the empty box on either side of it.
  bolt: {
    marginHorizontal: -2,
  },
});

export default memo(NotificationBolt);
