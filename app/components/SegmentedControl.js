import React from 'react';
import PropTypes from 'prop-types';
import { StyleSheet, Text, View } from 'react-native';
import Tappable from './Tappable';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, SPACING } from '../styles/designTokens';

/**
 * The one "pick one of a few" control: a recessed track with the selected option
 * raised out of it, marked by the accent rather than filled with it. For short,
 * fixed sets; anything longer is a picker.
 *
 * `role` is what a screen reader calls an option: 'radio' for a setting, 'tab'
 * where the choice switches what is shown.
 */
const SegmentedControl = ({ colors, options, value, onChange, role = 'radio', style, testID }) => (
  <View
    style={[styles.track, { backgroundColor: colors.background, borderColor: colors.border }, style]}
    accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'}
    testID={testID}
  >
    {options.map((option) => {
      const active = option.key === value;
      return (
        <Tappable
          key={option.key}
          style={[
            styles.segment,
            active && { backgroundColor: colors.card || colors.surface, borderColor: colors.border },
          ]}
          onPress={() => onChange(option.key)}
          accessibilityRole={role}
          accessibilityState={role === 'radio' ? { selected: active, checked: active } : { selected: active }}
          accessibilityLabel={option.label}
          testID={option.testID}
        >
          <Text
            style={[styles.label, options.length > 4 && styles.labelCompact, { color: active ? (colors.primaryStrong || colors.primary) : colors.mutedText }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            {option.label}
          </Text>
        </Tappable>
      );
    })}
  </View>
);

SegmentedControl.propTypes = {
  colors: PropTypes.object.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    testID: PropTypes.string,
  })).isRequired,
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
  role: PropTypes.oneOf(['radio', 'tab']),
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  testID: PropTypes.string,
};

const styles = StyleSheet.create({
  label: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  // Five options share a phone-width row only at the smaller size.
  labelCompact: {
    fontSize: FONT_SIZE.sm,
  },
  segment: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: HEIGHTS.buttonCompact - SPACING.xs * 2,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  track: {
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.xs,
    padding: SPACING.xs,
  },
});

export default SegmentedControl;
