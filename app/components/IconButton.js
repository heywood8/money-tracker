import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Ionicons from '@expo/vector-icons/Ionicons';
import PropTypes from 'prop-types';
import Tappable from './Tappable';
import { BORDER_RADIUS, HEIGHTS } from '../styles/designTokens';

// The smallest thing a finger hits reliably (Material: 48dp).
const TOUCH_TARGET = HEIGHTS.input;

/**
 * A button that is only an icon. `label` is required: it is the one thing a
 * screen reader can say about it.
 *
 * `box` is the size the button takes in the layout and the ripple fills. When it
 * is under 48dp the touch area is extended to 48dp around it, so a small button
 * in a tight row costs no layout. Two small buttons side by side should pass
 * their own `hitSlop`, no wider than half the gap between them, or the areas
 * overlap and the later one takes its neighbour's taps.
 */
const IconButton = ({
  name,
  label,
  color,
  onPress,
  iconSet = 'material',
  size = 22,
  box = TOUCH_TARGET,
  iconTestID,
  accessibilityState,
  disabled = false,
  hitSlop,
  style,
  ...props
}) => {
  const Glyph = iconSet === 'ionicons' ? Ionicons : MaterialCommunityIcons;
  const composedStyle = useMemo(
    () => [styles.button, { width: box, height: box }, style],
    [box, style],
  );

  return (
    <Tappable
      accessibilityRole="button"
      {...props}
      accessibilityLabel={label}
      accessibilityState={disabled ? { ...accessibilityState, disabled } : accessibilityState}
      disabled={disabled}
      hitSlop={hitSlop ?? Math.max(0, (TOUCH_TARGET - box) / 2)}
      onPress={onPress}
      style={composedStyle}
    >
      <Glyph name={name} size={size} color={color} testID={iconTestID} />
    </Tappable>
  );
};

IconButton.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  color: PropTypes.string,
  onPress: PropTypes.func,
  iconSet: PropTypes.oneOf(['material', 'ionicons']),
  size: PropTypes.number,
  box: PropTypes.number,
  iconTestID: PropTypes.string,
  accessibilityState: PropTypes.object,
  disabled: PropTypes.bool,
  hitSlop: PropTypes.oneOfType([PropTypes.number, PropTypes.object]),
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array, PropTypes.number]),
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    justifyContent: 'center',
  },
});

export default IconButton;
