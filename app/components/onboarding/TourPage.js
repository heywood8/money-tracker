import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { FadeIn, useAnimatedStyle } from 'react-native-reanimated';
import { DURATION, SPACING } from '../../styles/designTokens';
import { DESTRUCTIVE } from '../../styles/semanticColors';
import { StoryText } from '../yearReview/StoryText';
import { NAVY_MUTED, WHITE } from '../yearReview/palette';
import { BODY_LINES, SMALL_MARK, coinRadius } from './tourLayout';

// The stage travels a little further than the words, which puts it nearer.
const PARALLAX = 40;

/** One page of the tour, moved by the `progress` of all of them. */
const TourPage = ({ index, progress, layout, isCurrent, words, children }) => {
  const { width, height } = layout;
  const pageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (index - progress.value) * width }],
  }));
  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (index - progress.value) * PARALLAX }],
  }));
  return (
    <Animated.View
      style={[styles.page, { width, height }, pageStyle]}
      pointerEvents={isCurrent ? 'box-none' : 'none'}
      importantForAccessibility={isCurrent ? 'auto' : 'no-hide-descendants'}
    >
      {words}
      <Animated.View style={[styles.page, { width, height }, stageStyle]} pointerEvents="box-none">
        {children}
      </Animated.View>
    </Animated.View>
  );
};

const sharedValue = PropTypes.shape({ value: PropTypes.number });

TourPage.propTypes = {
  index: PropTypes.number.isRequired,
  progress: sharedValue.isRequired,
  layout: PropTypes.shape({ width: PropTypes.number.isRequired, height: PropTypes.number.isRequired }).isRequired,
  isCurrent: PropTypes.bool.isRequired,
  words: PropTypes.node,
  children: PropTypes.node,
};

/**
 * What a page says. The words may change once the user has done what they ask for; the
 * block keeps its size, and the new ones fade in.
 *
 * `isPerched` keeps the last lines clear of Penny, sitting on the panel under them.
 * `error` is said in place of the body.
 */
export const TourWords = ({ layout, title, body, error, isPerched = false }) => {
  const { type, text } = layout;
  return (
    <View style={[styles.words, text]} pointerEvents="none" accessibilityLiveRegion="polite">
      <Animated.View key={`${title}${error ?? body}`} entering={FadeIn.duration(DURATION.normal)}>
        <StoryText
          color={WHITE}
          style={[styles.title, { fontSize: type.title, lineHeight: type.titleLine }]}
          numberOfLines={type.titleLines}
          adjustsFontSizeToFit
          accessibilityRole="header"
        >
          {title}
        </StoryText>
        <StoryText
          color={error ? DESTRUCTIVE.dark : NAVY_MUTED}
          style={[styles.body, { fontSize: type.body, lineHeight: type.bodyLine }, isPerched && styles.perched]}
          numberOfLines={BODY_LINES}
          adjustsFontSizeToFit
        >
          {error ?? body}
        </StoryText>
      </Animated.View>
    </View>
  );
};

TourWords.propTypes = {
  layout: PropTypes.shape({ type: PropTypes.object.isRequired, text: PropTypes.object.isRequired }).isRequired,
  title: PropTypes.string.isRequired,
  body: PropTypes.string.isRequired,
  error: PropTypes.string,
  isPerched: PropTypes.bool,
};

const styles = StyleSheet.create({
  body: {
    marginTop: SPACING.sm,
  },
  page: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
  perched: {
    paddingRight: 2 * coinRadius(SMALL_MARK) + SPACING.xl,
  },
  title: {
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  words: {
    position: 'absolute',
  },
});

export default TourPage;
