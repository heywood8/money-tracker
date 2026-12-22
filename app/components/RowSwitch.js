import React from 'react';
import PropTypes from 'prop-types';
import { View } from 'react-native';
import { Switch } from 'react-native-paper';
import { useThemeColors } from '../contexts/ThemeColorsContext';

/**
 * The switch at the end of a row that is itself the control. It only shows the
 * state: the row takes the tap and is what a screen reader announces, so the
 * row carries `accessibilityRole="switch"` and the checked state.
 */
const RowSwitch = ({ value = false }) => {
  const { colors } = useThemeColors();
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Switch value={!!value} color={colors.primary} />
    </View>
  );
};

RowSwitch.propTypes = {
  value: PropTypes.bool,
};

export default RowSwitch;
