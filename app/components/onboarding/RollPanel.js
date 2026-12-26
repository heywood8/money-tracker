import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeOut } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { DURATION } from '../../styles/designTokens';
import { GOLD } from '../yearReview/palette';
import TourPanel from './TourPanel';
import { SMALL_MARK, coinRadius } from './tourLayout';

const CHEVRONS = [1, 0.6, 0.3];
const CHEVRON = 22;
const ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

/** Which way she can be rolled, until she has been. `spot` is hers, on the screen. */
const RollHint = ({ spot, box }) => (
  <Animated.View
    exiting={FadeOut.duration(DURATION.fast)}
    style={[styles.hint, {
      left: spot.x - box.left + coinRadius(SMALL_MARK) + 6,
      top: spot.y - box.top - CHEVRON / 2,
    }]}
    pointerEvents="none"
  >
    {CHEVRONS.map((opacity) => (
      <View key={opacity} style={[styles.chevron, { opacity }]}>
        <Icon name="chevron-right" size={CHEVRON} color={GOLD} />
      </View>
    ))}
  </Animated.View>
);

const pointShape = PropTypes.shape({ x: PropTypes.number.isRequired, y: PropTypes.number.isRequired });

RollHint.propTypes = {
  spot: pointShape.isRequired,
  box: PropTypes.shape({ left: PropTypes.number.isRequired, top: PropTypes.number.isRequired }).isRequired,
};

/**
 * A panel that rolls Penny when it is dragged (`usePennyRoll`). For a screen reader it is
 * one adjustable thing that says `value`.
 *
 * @param {number} stride How many steps one swipe of a screen reader is worth.
 */
const RollPanel = ({ box, spot, roll, stride, label, value, testID, children }) => (
  <GestureDetector gesture={roll.gesture}>
    <TourPanel
      box={box}
      style={styles.panel}
      collapsable={false}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: value }}
      accessibilityActions={ACTIONS}
      onAccessibilityAction={({ nativeEvent }) => (
        roll.moveTo(roll.step + (nativeEvent.actionName === 'increment' ? stride : -stride))
      )}
      testID={testID}
    >
      {children}
      {roll.isTouched ? null : <RollHint spot={spot} box={box} />}
    </TourPanel>
  </GestureDetector>
);

RollPanel.propTypes = {
  box: PropTypes.object.isRequired,
  spot: pointShape.isRequired,
  roll: PropTypes.shape({
    gesture: PropTypes.object.isRequired,
    step: PropTypes.number.isRequired,
    isTouched: PropTypes.bool.isRequired,
    moveTo: PropTypes.func.isRequired,
  }).isRequired,
  stride: PropTypes.number.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  testID: PropTypes.string.isRequired,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  chevron: {
    marginRight: -12,
  },
  hint: {
    flexDirection: 'row',
    position: 'absolute',
  },
  panel: {
    overflow: 'hidden',
  },
});

export default RollPanel;
