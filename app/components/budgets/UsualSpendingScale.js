import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { compareWithUsual, formatUsualRange, scalePosition } from '../../utils/usualSpending';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';

const TRACK_HEIGHT = 6;
const BAND_HEIGHT = 12;
const DOT = 6;
const MARKER_WIDTH = 3;
const MARKER_HEIGHT = 26;
const MARKER_DURATION = 180;
// How near an edge the middle of the range's label may come, in percent: the longest
// one takes about half of the width.
const LABEL_INSET = 25;
// The accent's tint, as elsewhere in the budget editor.
const TINT = '1F';

const COMPARISON_KEYS = {
  usual: 'budget_usual_about',
  more: 'budget_usual_more',
  less: 'budget_usual_less',
};

const percentOf = (amount, scaleMax) => scalePosition(amount, scaleMax) * 100;

/**
 * The scale under a budget's amount: a dot for each of the last months, a band over
 * the usual ones and a marker at the amount being typed.
 *
 * It only informs, so it has no red: a budget below the usual spending is a decision.
 */
export default function UsualSpendingScale({ usual, amount, currency, language, isLoading = false, colors, t }) {
  const { low, high, scaleMax, amounts } = usual;
  const comparison = compareWithUsual(amount, usual.usual);
  const position = comparison ? percentOf(parseFloat(amount), scaleMax) : 0;

  // It moves from one amount to the next, and with the first one it is simply there.
  const hasMarker = comparison !== null;
  const hadMarkerRef = useRef(hasMarker);
  const marker = useSharedValue(position);
  useLayoutEffect(() => {
    marker.value = hadMarkerRef.current ? withTiming(position, { duration: MARKER_DURATION }) : position;
    hadMarkerRef.current = hasMarker;
  }, [position, hasMarker, marker]);
  const markerStyle = useAnimatedStyle(() => ({ left: `${marker.value}%` }));

  const range = useMemo(
    () => t('budget_usual_range').replace('{range}', formatUsualRange({ low, high }, currency, language)),
    [t, low, high, currency, language],
  );
  const said = comparison
    ? t(COMPARISON_KEYS[comparison.direction]).replace('{percent}', comparison.percent)
    : '';
  const from = percentOf(low, scaleMax);
  const to = percentOf(high, scaleMax);
  const labelCenter = Math.min(Math.max((from + to) / 2, LABEL_INSET), 100 - LABEL_INSET);

  return (
    <View
      style={[styles.container, isLoading && styles.hidden]}
      accessible={!isLoading}
      importantForAccessibility={isLoading ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={said ? `${range}, ${said}` : range}
      testID="usual-spending"
    >
      <View style={styles.scale}>
        <View style={[styles.track, { backgroundColor: colors.border }]} />
        <View
          style={[
            styles.band,
            { left: `${from}%`, right: `${100 - to}%`, backgroundColor: colors.primary + TINT, borderColor: colors.primary },
          ]}
        />
        {amounts.map((value, index) => (
          <View
            // The months are a fixed row: a dot has nothing but its place in it.
            key={index}
            style={[styles.dot, { left: `${percentOf(value, scaleMax)}%`, backgroundColor: colors.primary }]}
            testID="usual-spending-month"
          />
        ))}
        {hasMarker && (
          <Animated.View
            style={[styles.marker, { backgroundColor: colors.text }, markerStyle]}
            testID="usual-spending-marker"
          />
        )}
      </View>
      <Text
        style={[styles.text, styles.range, { left: `${labelCenter}%`, color: colors.mutedText }]}
        numberOfLines={1}
      >
        {range}
      </Text>
      <Text style={[styles.text, styles.said, { color: colors.mutedText }]} numberOfLines={1}>{said}</Text>
    </View>
  );
}

UsualSpendingScale.propTypes = {
  usual: PropTypes.shape({
    usual: PropTypes.number.isRequired,
    low: PropTypes.number.isRequired,
    high: PropTypes.number.isRequired,
    scaleMax: PropTypes.number.isRequired,
    amounts: PropTypes.arrayOf(PropTypes.number).isRequired,
  }).isRequired,
  amount: PropTypes.string.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string,
  isLoading: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  band: {
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1,
    height: BAND_HEIGHT,
    // Holds the dots at its ends whole, and stays a circle around months that all
    // cost the same.
    marginHorizontal: -BAND_HEIGHT / 2,
    position: 'absolute',
    top: (MARKER_HEIGHT - BAND_HEIGHT) / 2,
  },
  container: {
    marginTop: SPACING.sm,
  },
  dot: {
    borderRadius: BORDER_RADIUS.pill,
    height: DOT,
    marginLeft: -DOT / 2,
    opacity: 0.6,
    position: 'absolute',
    top: (MARKER_HEIGHT - DOT) / 2,
    width: DOT,
  },
  hidden: {
    opacity: 0,
  },
  marker: {
    borderRadius: BORDER_RADIUS.pill,
    height: MARKER_HEIGHT,
    marginLeft: -MARKER_WIDTH / 2,
    position: 'absolute',
    top: 0,
    width: MARKER_WIDTH,
  },
  // Centred under the band.
  range: {
    alignSelf: 'flex-start',
    transform: [{ translateX: '-50%' }],
  },
  said: {
    marginTop: SPACING.xs,
  },
  scale: {
    height: MARKER_HEIGHT,
  },
  text: {
    fontSize: FONT_SIZE.sm,
  },
  track: {
    borderRadius: BORDER_RADIUS.pill,
    height: TRACK_HEIGHT,
    marginTop: (MARKER_HEIGHT - TRACK_HEIGHT) / 2,
  },
});
