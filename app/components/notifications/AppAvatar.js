import React from 'react';
import PropTypes from 'prop-types';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { appInitial } from '../../services/notifications/appLabels';
import { withAlpha } from '../../utils/colorUtils';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT } from '../../styles/designTokens';

/**
 * The leading tile of a notification row: the app's initial on a tint.
 *
 * Penny cannot read other apps' launcher icons, so the tile tells apps apart by
 * letter and hue instead. The hue is picked from the package name, so an app
 * keeps its colour from row to row and from day to day; an app Penny does not
 * read as a bank (`muted`) gets the neutral tint, so the bank rows are the ones
 * that stand out in a mixed feed.
 *
 * Decorative: the row it leads names the app in text, so the tile is hidden
 * from accessibility.
 */

// Theme roles rather than hexes, so the tint follows light and dark.
const HUE_ROLES = ['primary', 'warning', 'success', 'transfer'];

const hashString = (value) => {
  let hash = 0;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
};

export const avatarHue = (packageName, colors) => {
  const role = HUE_ROLES[hashString(packageName) % HUE_ROLES.length];
  return colors[role] || colors.primary;
};

export default function AppAvatar({ packageName, colors, muted = false, size = 40 }) {
  const hue = muted ? colors.mutedText : avatarHue(packageName, colors);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        { backgroundColor: withAlpha(hue, muted ? 0.16 : 0.22), height: size, width: size },
      ]}
    >
      <Text style={[styles.letter, { color: muted ? colors.mutedText : colors.text }]}>
        {appInitial(packageName)}
      </Text>
    </View>
  );
}

AppAvatar.propTypes = {
  packageName: PropTypes.string,
  colors: PropTypes.object.isRequired,
  muted: PropTypes.bool,
  size: PropTypes.number,
};

const styles = StyleSheet.create({
  letter: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.bold,
  },
  tile: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    justifyContent: 'center',
  },
});
