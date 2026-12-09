import React from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Ionicons from '@expo/vector-icons/Ionicons';
import PropTypes from 'prop-types';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../styles/designTokens';
import { BUTTON, BUTTON_TEXT } from '../styles/componentStyles';
import PennyFace from './PennyFace';

const ICON_SETS = {
  material: Icon,
  ionicons: Ionicons,
};

/**
 * EmptyState — the "there is nothing here yet" block.
 *
 * Every list, chart and panel that can come up empty renders this. Before it
 * was adopted app-wide there were eleven hand-rolled versions: message text at
 * 14px and 16px, one with a fixed 120px height, one with 80px of top padding,
 * some with `lineHeight: 20` and the rest without — all of them saying the same
 * thing in a slightly different voice.
 *
 * Two props exist so the hosts that differ for real reasons can use it rather
 * than fork it again:
 *
 *  - `iconSet` — the notification panels draw from Ionicons and everything else
 *    from MaterialCommunityIcons. That is a glyph choice, not a layout one, so
 *    it is a prop instead of a reason to keep a second component.
 *  - `fill` — an empty state that owns a whole list viewport centres itself in
 *    it (`flexGrow: 1`); one that sits inline in a scrolling panel, with other
 *    content above and below it, must take only the height it needs.
 *
 * Three more are for the one place where "nothing here" is the user's first
 * minute with a screen rather than a dead end, and all three are off by default
 * so every other host renders exactly as before:
 *
 *  - `mascot` — Penny's face in place of the icon.
 *  - `title` — a line above the message, in the text colour (the message is the
 *    muted one).
 *  - `action` — `{ label, onPress, testID }`, a filled pill under the message.
 */
const EmptyState = ({
  icon,
  iconSet = 'material',
  iconSize = 48,
  mascot = false,
  mascotSize = 120,
  title,
  message,
  action,
  fill = true,
  style,
  testID,
}) => {
  const { colors } = useThemeColors();
  const IconComponent = ICON_SETS[iconSet];

  let figure = null;
  if (mascot) {
    figure = <PennyFace size={mascotSize} testID={testID ? `${testID}-mascot` : 'empty-state-mascot'} />;
  } else if (icon) {
    figure = <IconComponent name={icon} size={iconSize} color={colors.mutedText} />;
  }

  return (
    <View testID={testID} style={[styles.container, fill && styles.fill, style]}>
      {figure}
      {title ? (
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      ) : null}
      <Text style={[styles.message, { color: colors.mutedText }]}>{message}</Text>
      {action ? (
        <Pressable
          testID={action.testID}
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: colors.primaryFill },
            pressed && styles.actionPressed,
          ]}
        >
          <Text style={[styles.actionText, { color: colors.onPrimaryFill }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

EmptyState.propTypes = {
  icon: PropTypes.string,
  iconSet: PropTypes.oneOf(['material', 'ionicons']),
  iconSize: PropTypes.number,
  mascot: PropTypes.bool,
  mascotSize: PropTypes.number,
  title: PropTypes.node,
  message: PropTypes.node.isRequired,
  action: PropTypes.shape({
    label: PropTypes.string.isRequired,
    onPress: PropTypes.func.isRequired,
    testID: PropTypes.string,
  }),
  fill: PropTypes.bool,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  testID: PropTypes.string,
};

const styles = StyleSheet.create({
  action: {
    ...BUTTON,
    borderRadius: BORDER_RADIUS.pill,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xxl,
  },
  actionPressed: {
    opacity: 0.85,
  },
  actionText: {
    ...BUTTON_TEXT,
  },
  container: {
    alignItems: 'center',
    gap: SPACING.md,
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
  },
  fill: {
    flexGrow: 1,
  },
  message: {
    fontSize: FONT_SIZE.md,
    lineHeight: 20,
    textAlign: 'center',
  },
  title: {
    fontSize: FONT_SIZE.xl,
    fontWeight: FONT_WEIGHT.bold,
    textAlign: 'center',
  },
});

export default EmptyState;
