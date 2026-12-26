import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';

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
const NotificationBolt = ({ kind, color, size = 14 }) => (
  <Icon
    name={GLYPHS[kind]}
    // A little larger when hollow, or the hollow closes up.
    size={kind === 'confirmed' ? size + 2 : size}
    color={color}
    style={styles.bolt}
    testID="op-from-notification"
  />
);

NotificationBolt.propTypes = {
  kind: PropTypes.oneOf(Object.keys(GLYPHS)).isRequired,
  color: PropTypes.string,
  size: PropTypes.number,
};

const styles = StyleSheet.create({
  // The glyph is narrow: this takes back some of the empty box on either side of it.
  bolt: {
    marginHorizontal: -2,
  },
});

export default memo(NotificationBolt);
