import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { StoryText } from '../yearReview/StoryText';
import { NAVY_LINE, NAVY_MUTED, NAVY_PANEL } from '../yearReview/palette';

/** The surface a page's work is done on. `box` is where it is, as `tourLayout` gives it. */
const TourPanel = ({ box, style, children, ...props }) => (
  <View {...props} style={[styles.panel, box, style]}>{children}</View>
);

TourPanel.propTypes = {
  box: PropTypes.shape({
    left: PropTypes.number.isRequired,
    top: PropTypes.number.isRequired,
    width: PropTypes.number.isRequired,
    height: PropTypes.number.isRequired,
  }).isRequired,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  children: PropTypes.node,
};

/** Says that the figures beside it are made up. */
export const ExampleTag = ({ t, style }) => (
  <View style={[styles.tag, style]}>
    <StoryText color={NAVY_MUTED} style={styles.tagText}>{t('tour_example')}</StoryText>
  </View>
);

ExampleTag.propTypes = {
  t: PropTypes.func.isRequired,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
};

const styles = StyleSheet.create({
  panel: {
    backgroundColor: NAVY_PANEL,
    borderColor: NAVY_LINE,
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    position: 'absolute',
  },
  tag: {
    borderColor: NAVY_LINE,
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 3,
  },
  tagText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
  },
});

export default TourPanel;
