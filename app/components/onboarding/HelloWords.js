import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import { FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { StoryHeadline, StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_MUTED, WHITE } from '../yearReview/palette';
import { BODY_LINES } from './tourLayout';

/** The first words, centred under her and standing on the button. */
const HelloWords = ({ hello, t }) => (
  <View style={[styles.words, hello.words]} pointerEvents="none">
    <StoryHeadline size={hello.title} color={WHITE} style={styles.center} accessibilityRole="header">
      {t('tour_hello_title')}
    </StoryHeadline>
    <StoryText
      color={NAVY_MUTED}
      style={[styles.center, styles.body, { fontSize: hello.body, lineHeight: hello.bodyLine }]}
      numberOfLines={BODY_LINES}
      adjustsFontSizeToFit
    >
      {t('tour_hello_body')}
    </StoryText>
    <StoryText color={GOLD} style={[styles.center, styles.promise]} numberOfLines={2} adjustsFontSizeToFit>
      {t('tour_hello_promise')}
    </StoryText>
  </View>
);

HelloWords.propTypes = {
  hello: PropTypes.shape({
    title: PropTypes.number.isRequired,
    body: PropTypes.number.isRequired,
    bodyLine: PropTypes.number.isRequired,
    words: PropTypes.object.isRequired,
  }).isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  body: {
    marginTop: SPACING.sm,
  },
  center: {
    textAlign: 'center',
  },
  promise: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
    lineHeight: 20,
    marginTop: SPACING.lg,
  },
  words: {
    justifyContent: 'flex-end',
    position: 'absolute',
  },
});

export default HelloWords;
