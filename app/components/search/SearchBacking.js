import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { SPACING } from '../../styles/designTokens';
import { withAlpha } from '../../utils/colorUtils';

// The soft lower edge, and how many bands draw it. Stepped views rather than a
// gradient, as the tab bar and PeriodHeader do it: the app carries no gradient
// dependency, and 8 bands over 16dp is 2dp each, which no screen resolves as
// banding. Short on purpose: it only has to keep a row from being cut by a hard
// line, not veil the next one.
export const SEARCH_BACKING_FADE_HEIGHT = SPACING.lg;
const FADE_STEPS = 8;

// Background-at-the-top → transparent, on PeriodHeader's cubic: strong where it
// meets the band and gone within a few pixels.
const buildFadeSteps = (backgroundHex) =>
  Array.from({ length: FADE_STEPS }, (_, i) => {
    const u = 1 - i / (FADE_STEPS - 1);
    return withAlpha(backgroundHex, u * u * u);
  });

/**
 * The band behind the floating search pill (and the facet strip under it).
 *
 * The list scrolls up under the search area, and the pill is translucent, so
 * without a backing the rows read through it. The band is the screen's own
 * background colour, opaque: at the top of the list it sits over the list's
 * empty top inset and cannot be seen; once rows go under it, it hides them. It
 * fills the host it is placed in, so it grows and shrinks with the facet strip's
 * reveal. Light and dark alike, since it is the theme's background.
 *
 * Below it a short fade lets rows dissolve into the band instead of being cut.
 * It is shown only while something is scrolled under the band (`scrolledUnder`,
 * 0..1, driven on the UI thread): at rest it would dim the top of the first card.
 *
 * The band takes touches, so a tap on it cannot land on a row hidden behind it;
 * the fade lets them through to the rows it only veils.
 */
const SearchBacking = ({ color, scrolledUnder }) => {
  const fadeSteps = useMemo(() => buildFadeSteps(color), [color]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: scrolledUnder.value }));

  return (
    <>
      <View testID="search-backing" style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />
      <Animated.View testID="search-backing-fade" pointerEvents="none" style={[styles.fade, fadeStyle]}>
        {fadeSteps.map((stepColor, i) => (
          <View key={i} style={[styles.fadeStep, { backgroundColor: stepColor }]} />
        ))}
      </Animated.View>
    </>
  );
};

SearchBacking.propTypes = {
  // The screen's background colour, a #rrggbb hex from the theme.
  color: PropTypes.string.isRequired,
  // A Reanimated shared value the host owns: 1 while content is under the band.
  scrolledUnder: PropTypes.shape({ value: PropTypes.number }).isRequired,
};

const styles = StyleSheet.create({
  fade: {
    height: SEARCH_BACKING_FADE_HEIGHT,
    left: 0,
    position: 'absolute',
    right: 0,
    top: '100%',
  },
  // Even bands over the fade's height, so the ramp needs no arithmetic against
  // SEARCH_BACKING_FADE_HEIGHT.
  fadeStep: {
    flex: 1,
  },
});

export default SearchBacking;
