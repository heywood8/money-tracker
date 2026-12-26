import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import { FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { StoryHeadline, StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_MUTED, WHITE } from '../yearReview/palette';
import { ExampleTag } from './TourPanel';

/** The figure that changes as Penny is rolled, and what it is. */
const RollHeader = ({ box, isCompact, title, amount, note, t, testID }) => (
  <View style={[styles.header, box]}>
    <View style={styles.words}>
      <StoryText color={GOLD} style={styles.title} numberOfLines={1}>{title}</StoryText>
      <StoryHeadline size={isCompact ? 30 : 42} color={WHITE} style={styles.amount} testID={testID}>{amount}</StoryHeadline>
      {note ? <StoryText color={NAVY_MUTED} style={styles.note} numberOfLines={1}>{note}</StoryText> : null}
    </View>
    <ExampleTag t={t} />
  </View>
);

RollHeader.propTypes = {
  box: PropTypes.shape({ top: PropTypes.number.isRequired, height: PropTypes.number.isRequired }).isRequired,
  isCompact: PropTypes.bool.isRequired,
  title: PropTypes.string.isRequired,
  amount: PropTypes.string.isRequired,
  note: PropTypes.string,
  t: PropTypes.func.isRequired,
  testID: PropTypes.string.isRequired,
};

const styles = StyleSheet.create({
  amount: {
    fontVariant: ['tabular-nums'],
  },
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: SPACING.sm,
    left: SPACING.xl,
    position: 'absolute',
    right: SPACING.lg,
  },
  note: {
    fontSize: FONT_SIZE.md,
  },
  title: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.bold,
  },
  words: {
    flex: 1,
  },
});

export default RollHeader;
