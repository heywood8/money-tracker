import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { BORDER_RADIUS } from '../../styles/designTokens';
import { GOLD, GOLD_INK } from '../yearReview/palette';

/** The square a row keeps for its icon; the bolt lies over its lower right corner. */
export const ICON_SLOT = 32;

/**
 * The gold bolt on the icon of an operation made from a bank notification
 * (`fromNotification`), the same one the first-launch tour shows (BankStage).
 *
 * It takes no room in the row: OperationsList lays its rows out before they
 * render. The ring has the colour of the surface under the row and parts the
 * disc from the icon. Only a picture: the row names it in its own
 * accessibility label (`from_bank_notification`).
 */
const NotificationBolt = ({ surface }) => (
  <View style={[styles.ring, { backgroundColor: surface }]} testID="op-from-notification">
    <View style={styles.disc}>
      <Icon name="lightning-bolt" size={10} color={GOLD_INK} />
    </View>
  </View>
);

NotificationBolt.propTypes = {
  surface: PropTypes.string,
};

const styles = StyleSheet.create({
  disc: {
    alignItems: 'center',
    backgroundColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    height: 14,
    justifyContent: 'center',
    width: 14,
  },
  ring: {
    borderRadius: BORDER_RADIUS.pill,
    bottom: -0.5,
    padding: 1.5,
    position: 'absolute',
    right: -1.5,
  },
});

export default memo(NotificationBolt);
