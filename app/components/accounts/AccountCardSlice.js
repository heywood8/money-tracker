import React from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet } from 'react-native';
import Reanimated, { useAnimatedStyle } from 'react-native-reanimated';
import { useOnCellActiveAnimation } from 'react-native-draggable-flatlist';
import { CARD_SURFACE } from '../../styles/componentStyles';
import { SPACING } from '../../styles/designTokens';

/**
 * How a dragged row settles into its slot, and its neighbours out of the way. The
 * list's own spring lands about as fast but reports it half a second later, and
 * only then takes the drop: `energyThreshold` ends it once nothing visibly moves.
 */
export const DRAG_SPRING = {
  damping: 20,
  energyThreshold: 1e-6,
  mass: 0.2,
  stiffness: 300,
};

/**
 * The colour of the row being dragged. It leaves while the row settles, so nothing
 * is left to change colour in the frame the drop is taken.
 */
export const DragHighlight = ({ color }) => {
  const { onActiveAnim } = useOnCellActiveAnimation({ animationConfig: DRAG_SPRING });
  const animatedStyle = useAnimatedStyle(() => ({ opacity: onActiveAnim.value }));
  return (
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }, animatedStyle]} />
  );
};

DragHighlight.propTypes = {
  color: PropTypes.string.isRequired,
};

/**
 * One row's piece of the card a group of accounts sits in: the surface and the
 * side borders, with the rounded caps on the ends and a divider between rows.
 *
 * The ends change hands during a drag, so what tells them apart takes no space:
 * the outline and the divider lie over the row. A row that changed its height
 * would jump, and the list measures its rows by it. Every width and radius is
 * stated, 0 included: Android reads a border width that goes away as NaN, and
 * with it a rounded clip cuts off everything inside.
 */
const AccountCardSlice = ({ isFirst = false, isLast = false, colors, style, testID, children }) => {
  const top = isFirst ? CARD_SURFACE.borderRadius : 0;
  const bottom = isLast ? CARD_SURFACE.borderRadius : 0;
  const corners = {
    borderBottomLeftRadius: bottom,
    borderBottomRightRadius: bottom,
    borderTopLeftRadius: top,
    borderTopRightRadius: top,
  };
  const outline = {
    borderBottomWidth: isLast ? CARD_SURFACE.borderWidth : 0,
    borderColor: colors.border,
    borderTopWidth: isFirst ? CARD_SURFACE.borderWidth : 0,
  };
  return (
    <View testID={testID} style={[styles.slice, corners, { backgroundColor: colors.surface }, style]}>
      {children}
      {!isLast && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
      <View
        testID={testID && `${testID}-outline`}
        pointerEvents="none"
        style={[styles.outline, corners, outline]}
      />
    </View>
  );
};

AccountCardSlice.propTypes = {
  isFirst: PropTypes.bool,
  isLast: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  testID: PropTypes.string,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  divider: {
    bottom: 0,
    height: 1,
    left: SPACING.lg,
    position: 'absolute',
    right: SPACING.lg,
  },
  outline: {
    ...StyleSheet.absoluteFill,
    borderLeftWidth: CARD_SURFACE.borderWidth,
    borderRightWidth: CARD_SURFACE.borderWidth,
  },
  slice: {
    marginHorizontal: SPACING.lg,
    overflow: 'hidden',
  },
});

export default AccountCardSlice;
