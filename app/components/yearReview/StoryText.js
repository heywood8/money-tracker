import React from 'react';
import { StyleSheet, Text } from 'react-native';
import PropTypes from 'prop-types';
import { FONT_SIZE, FONT_WEIGHT } from '../../styles/designTokens';

// A card is one screen that does not scroll, so its type grows only so far with
// the system font size.
const MAX_FONT_SCALE = 1.2;

/** Text of a story card, in the card's own ink. */
export const StoryText = ({ style, color, children, ...props }) => (
  <Text maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} style={[styles.body, { color }, style]}>
    {children}
  </Text>
);

StoryText.propTypes = {
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  color: PropTypes.string.isRequired,
  children: PropTypes.node,
};

/**
 * The one thing a card is about: a figure or a name in the heaviest type, shrunk
 * to its line. Names are the user's own and can be any length.
 */
export const StoryHeadline = ({ size, lines = 1, style, ...props }) => (
  <StoryText
    numberOfLines={lines}
    adjustsFontSizeToFit
    minimumFontScale={0.3}
    {...props}
    style={[styles.headline, { fontSize: size, lineHeight: Math.round(size * 1.15) }, style]}
  />
);

StoryHeadline.propTypes = {
  size: PropTypes.number.isRequired,
  lines: PropTypes.number,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
};

const styles = StyleSheet.create({
  body: {
    fontSize: FONT_SIZE.base,
  },
  headline: {
    fontWeight: '900',
    letterSpacing: -1,
  },
});

/** The recurring text styles of the cards, for a host's own style array. */
export const STORY_TEXT = {
  eyebrow: {
    fontSize: FONT_SIZE.lg,
    fontWeight: FONT_WEIGHT.medium,
  },
  lead: {
    fontSize: FONT_SIZE.xl,
    fontWeight: FONT_WEIGHT.medium,
    lineHeight: 28,
  },
  strong: {
    fontWeight: FONT_WEIGHT.bold,
  },
};
