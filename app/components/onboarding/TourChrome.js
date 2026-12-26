import React, { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import IconButton from '../IconButton';
import Tappable from '../Tappable';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, GOLD_INK, NAVY, NAVY_LINE, NAVY_MUTED, WHITE } from '../yearReview/palette';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';

/**
 * What stays in place while the pages of the tour roll by: the bar with the way back, the
 * dots and the way out, and the button with the quiet links under it.
 */

const DOT = 7;
const LONG_DOT = 22;
// A gold ripple on the navy; the theme's would not be seen there.
const RIPPLE = { color: `${GOLD}33` };
const INK_RIPPLE = { color: `${GOLD_INK}33` };

const Dot = ({ index, progress }) => {
  const style = useAnimatedStyle(() => {
    const nearness = Math.max(0, 1 - Math.abs(progress.value - index));
    return {
      width: interpolate(nearness, [0, 1], [DOT, LONG_DOT]),
      backgroundColor: interpolateColor(nearness, [0, 1], [NAVY_LINE, GOLD]),
    };
  });
  return <Animated.View style={[styles.dot, style]} />;
};

const sharedValue = PropTypes.shape({ value: PropTypes.number });

Dot.propTypes = {
  index: PropTypes.number.isRequired,
  progress: sharedValue.isRequired,
};

/**
 * One dot per page after the first, which is not a step yet. They come in with the first
 * step, like the way back.
 */
export const TourDots = memo(function TourDots({ pageCount, page, progress }) {
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, progress.value)) }));
  const steps = Array.from({ length: pageCount - 1 }, (_, index) => index + 1);
  return (
    <Animated.View
      style={[styles.dots, style]}
      accessible={page > 0}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: steps.length, now: page }}
      importantForAccessibility={page > 0 ? 'yes' : 'no-hide-descendants'}
      testID="tour-dots"
    >
      {steps.map((index) => <Dot key={index} index={index} progress={progress} />)}
    </Animated.View>
  );
});

TourDots.propTypes = {
  pageCount: PropTypes.number.isRequired,
  page: PropTypes.number.isRequired,
  progress: sharedValue.isRequired,
};

/** The gold pill. `isQuiet` keeps it an outline until the page has had its say. */
export const TourButton = ({ label, onPress, isQuiet = false, disabled = false, testID }) => {
  const fill = useSharedValue(isQuiet ? 0 : 1);
  useEffect(() => {
    fill.value = withTiming(isQuiet ? 0 : 1, { duration: DURATION.normal });
  }, [isQuiet, fill]);
  const style = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fill.value, [0, 1], [NAVY, GOLD]),
  }));
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(fill.value, [0, 1], [GOLD, GOLD_INK]),
  }));
  return (
    <Animated.View style={[styles.button, style]}>
      <Tappable
        onPress={onPress}
        disabled={disabled}
        android_ripple={isQuiet ? RIPPLE : INK_RIPPLE}
        style={styles.buttonTouch}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        testID={testID}
      >
        <Animated.Text
          style={[styles.buttonText, textStyle]}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
        >
          {label}
        </Animated.Text>
      </Tappable>
    </Animated.View>
  );
};

TourButton.propTypes = {
  label: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  isQuiet: PropTypes.bool,
  disabled: PropTypes.bool,
  testID: PropTypes.string.isRequired,
};

/** A way to do the other thing, in words only. */
export const TourLink = ({ label, onPress, style, testID }) => (
  <Tappable
    onPress={onPress}
    android_ripple={RIPPLE}
    style={[styles.link, style]}
    accessibilityRole="button"
    accessibilityLabel={label}
    testID={testID}
  >
    <StoryText color={NAVY_MUTED} style={styles.linkText} numberOfLines={2} adjustsFontSizeToFit>{label}</StoryText>
  </Tappable>
);

TourLink.propTypes = {
  label: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  testID: PropTypes.string.isRequired,
};

/** The bar: a way back on every page but the first, the dots, and `end` at the right. */
export const TourBar = ({ layout, onBack, backLabel, dots, end }) => (
  <View style={[styles.bar, layout.bar]} pointerEvents="box-none">
    {/* The dots are in the middle of the screen, whatever is on either side of them. */}
    <View style={styles.barMiddle} pointerEvents="none">{dots}</View>
    {onBack
      ? <IconButton name="arrow-left" color={WHITE} label={backLabel} onPress={onBack} testID="tour-back" />
      : <View />}
    {end}
  </View>
);

TourBar.propTypes = {
  layout: PropTypes.shape({ bar: PropTypes.object.isRequired }).isRequired,
  onBack: PropTypes.func,
  backLabel: PropTypes.string.isRequired,
  dots: PropTypes.node,
  end: PropTypes.node,
};

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 0,
    paddingHorizontal: SPACING.md,
    position: 'absolute',
    right: 0,
  },
  barMiddle: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    borderColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1.5,
    height: 56,
    overflow: 'hidden',
  },
  buttonText: {
    fontSize: FONT_SIZE.lg,
    fontWeight: FONT_WEIGHT.bold,
    textAlign: 'center',
  },
  buttonTouch: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  dot: {
    borderRadius: BORDER_RADIUS.pill,
    height: DOT,
  },
  dots: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  link: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  linkText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
    textAlign: 'center',
  },
});
