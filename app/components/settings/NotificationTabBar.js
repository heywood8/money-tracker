import React, { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { ScrollView, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Tappable from '../Tappable';
import {
  FONT_SIZE,
  FONT_WEIGHT,
  HEIGHTS,
  SPACING,
} from '../../styles/designTokens';
import { withAlpha } from '../../utils/colorUtils';

const INDICATOR_HEIGHT = 3;
// Equal to the tab's horizontal padding, so the indicator lines up with the
// label's own edges.
const INDICATOR_INSET = SPACING.lg;

// Material 3 primary-tab strip naming the notification-processing pages: the
// labels sit on the panel's own background, the active one in the accent, with
// a short rounded indicator under it and a hairline under the whole strip.
//
// The indicator is a single bar that interpolates between the measured label
// rectangles off the pager's `progress`, rather than a per-tab underline
// toggled by the active index: a swipe moves the pages continuously, and an
// indicator that jumped at the halfway point would be the one part of the
// gesture not following the finger. It spans the label's text rather than the
// whole tab, as M3 draws it, so a long translation stretches it and a short one
// keeps it from reading as a divider.

const TabChip = React.memo(function TabChip({ color, index, label, onLayout, onSelect, selected, testID }) {
  const handleLayout = useCallback((event) => onLayout(index, event), [index, onLayout]);
  const handlePress = useCallback(() => onSelect(index), [index, onSelect]);

  return (
    <Tappable
      accessibilityLabel={label}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onLayout={handleLayout}
      onPress={handlePress}
      style={styles.chip}
      testID={testID}
    >
      <Text
        numberOfLines={1}
        style={[styles.chipText, selected && styles.chipTextSelected, { color }]}
      >
        {label}
      </Text>
    </Tappable>
  );
});

TabChip.propTypes = {
  color: PropTypes.string.isRequired,
  index: PropTypes.number.isRequired,
  label: PropTypes.string.isRequired,
  onLayout: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  selected: PropTypes.bool,
  testID: PropTypes.string,
};

export default function NotificationTabBar({ colors, index, onSelect, progress, tabs }) {
  const scrollRef = useRef(null);
  // Chip rectangles, kept twice on purpose: the shared copy drives the pill on
  // the UI thread, the JS copy answers "where do I scroll to?" when the active
  // chip sits off-screen.
  const layouts = useSharedValue([]);
  const layoutsRef = useRef([]);
  // Both measurements are state rather than refs so the scroll-into-view effect
  // below re-runs when the strip is laid out again (rotation, split screen) and
  // not only when the tab changes. `measured` counts real changes, so the chips'
  // initial layout pass settles in one render instead of four.
  const [measured, setMeasured] = useState(0);
  const [viewport, setViewport] = useState(0);

  const handleChipLayout = useCallback((i, event) => {
    const { width, x } = event.nativeEvent.layout;
    const previous = layoutsRef.current[i];
    if (previous && previous.width === width && previous.x === x) return;
    const next = layoutsRef.current.slice();
    next[i] = { width, x };
    layoutsRef.current = next;
    layouts.value = next;
    setMeasured((count) => count + 1);
  }, [layouts]);

  const handleViewportLayout = useCallback((event) => {
    const { width } = event.nativeEvent.layout;
    setViewport((prev) => (width === prev ? prev : width));
  }, []);

  // Keep the active chip in view — with four chips the last one can sit past the
  // right edge on a narrow screen, and a highlight you cannot see is not one.
  useEffect(() => {
    const layout = layoutsRef.current[index];
    if (!layout || !viewport) return;
    const target = layout.x + layout.width / 2 - viewport / 2;
    scrollRef.current?.scrollTo({ animated: true, x: Math.max(0, target) });
  }, [index, measured, viewport]);

  const indicatorStyle = useAnimatedStyle(() => {
    const rects = layouts.value;
    if (!rects.length) return { opacity: 0 };
    const clamped = Math.min(Math.max(progress.value, 0), rects.length - 1);
    const lower = rects[Math.floor(clamped)];
    const upper = rects[Math.ceil(clamped)];
    if (!lower || !upper) return { opacity: 0 };
    const fraction = clamped - Math.floor(clamped);
    // The tab's box includes its side padding; the indicator spans the label.
    const x = lower.x + (upper.x - lower.x) * fraction + INDICATOR_INSET;
    const width = lower.width + (upper.width - lower.width) * fraction - INDICATOR_INSET * 2;
    return {
      opacity: 1,
      transform: [{ translateX: x }],
      width: Math.max(width, 0),
    };
  });

  return (
    <ScrollView
      contentContainerStyle={styles.row}
      horizontal
      onLayout={handleViewportLayout}
      ref={scrollRef}
      showsHorizontalScrollIndicator={false}
      style={[styles.strip, { borderBottomColor: colors.border || withAlpha(colors.mutedText, 0.3) }]}
      testID="notification-tab-bar"
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.indicator, { backgroundColor: colors.primary }, indicatorStyle]}
      />
      {tabs.map((tab, i) => (
        <TabChip
          color={i === index ? colors.primary : colors.mutedText}
          index={i}
          key={tab.key}
          label={tab.label}
          onLayout={handleChipLayout}
          onSelect={onSelect}
          selected={i === index}
          testID={`notification-tab-${tab.key}`}
        />
      ))}
    </ScrollView>
  );
}

NotificationTabBar.propTypes = {
  colors: PropTypes.shape({
    border: PropTypes.string,
    mutedText: PropTypes.string,
    primary: PropTypes.string,
  }).isRequired,
  // Index of the settled tab — drives the chip colouring and the auto-scroll.
  index: PropTypes.number.isRequired,
  onSelect: PropTypes.func.isRequired,
  // Reanimated shared value holding the pager's fractional position.
  progress: PropTypes.object.isRequired,
  tabs: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
};

const styles = StyleSheet.create({
  // The touch target is the whole tab (48dp tall, M3's tab height); the
  // indicator below is inset to the label by INDICATOR_INSET.
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: HEIGHTS.input,
    paddingHorizontal: SPACING.lg,
  },
  chipText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  chipTextSelected: {
    fontWeight: FONT_WEIGHT.bold,
  },
  // M3's primary-tab indicator: 3dp, rounded on top only, flush with the
  // strip's bottom edge.
  indicator: {
    borderTopLeftRadius: INDICATOR_HEIGHT,
    borderTopRightRadius: INDICATOR_HEIGHT,
    bottom: 0,
    height: INDICATOR_HEIGHT,
    left: 0,
    position: 'absolute',
  },
  row: {
    alignItems: 'stretch',
    paddingHorizontal: SPACING.sm,
  },
  strip: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexGrow: 0,
  },
});
