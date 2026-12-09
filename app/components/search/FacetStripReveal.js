import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { HEIGHTS } from '../../styles/designTokens';
import { STRIP_PADDING } from './FacetStrip';
import { TIMING_ENTER, TIMING_EXIT, DURATION_ENTER, DURATION_EXIT } from '../../utils/motion';
import { isReduceMotionEnabled } from '../../utils/reducedMotion';

// What the strip measures before it has been laid out: a chip's touch box, the
// strip's vertical padding above and below (see FacetStrip). Only the
// target of the first opening animation; the real height replaces it on layout.
const FALLBACK_HEIGHT = HEIGHTS.buttonCompact + 2 * STRIP_PADDING;

const ENTER_TIMING = { ...TIMING_ENTER, duration: DURATION_ENTER };
const EXIT_TIMING = { ...TIMING_EXIT, duration: DURATION_EXIT };
// The exiting strip stays mounted a little past its animation, so a late frame
// never cuts it off.
const EXIT_LINGER = DURATION_EXIT + 40;

/**
 * Lets the facet strip arrive and leave instead of popping in under the field.
 *
 * It grows from nothing to the strip's own height while fading in, and does the
 * same backwards on the way out. `height` is a Reanimated shared value the HOST
 * owns and reads: it carries the strip's current height, so the host can hand the
 * very same number to the result list, which then slides down and back up with
 * the strip. The list cannot follow a measured `onLayout`: that would put a state
 * update on the JS thread in every frame of the tween.
 *
 * The strip is mounted while it is open and until its exit has played, and is
 * unmounted after (it holds a ScrollView and a handful of chips, not worth
 * keeping while search is closed).
 *
 * With the OS "remove animations" setting the strip appears and disappears on the
 * spot.
 */
const FacetStripReveal = ({ open, height, children }) => {
  const natural = useSharedValue(FALLBACK_HEIGHT);
  const openRef = useRef(open);
  openRef.current = open;

  // Kept mounted after `open` turns false until the exit has played. Detected
  // while rendering so the first closed frame still has the strip in it.
  const [lingering, setLingering] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    // Reopened mid-exit: nothing is leaving any more. Closed: leave unless the OS
    // asked for no motion, in which case the strip is simply gone.
    setLingering(!open && !isReduceMotionEnabled());
  }
  useEffect(() => {
    if (open || !lingering) return undefined;
    const timer = setTimeout(() => setLingering(false), EXIT_LINGER);
    return () => clearTimeout(timer);
  }, [open, lingering]);

  const mountedRef = useRef(false);
  // True once the strip has been through a tween of its own.
  const tweenedRef = useRef(false);
  useEffect(() => {
    const target = open ? natural.value : 0;
    // Mounted already open (or closed): sit at the end state without a tween.
    if (!mountedRef.current || isReduceMotionEnabled()) {
      mountedRef.current = true;
      height.value = target;
      return;
    }
    tweenedRef.current = true;
    height.value = withTiming(target, open ? ENTER_TIMING : EXIT_TIMING);
  }, [open, height, natural]);

  // The strip's own height, measured at its natural size (it is clipped by the
  // animating wrapper, not squeezed by it). A change while it is open, for
  // instance a larger system font, re-targets the open height.
  const handleLayout = useCallback((event) => {
    const measured = Math.round(event.nativeEvent.layout.height);
    if (measured <= 0 || measured === natural.value) return;
    natural.value = measured;
    if (openRef.current) {
      // A strip that was open from the start (never tweened) takes its measured
      // height at once; later changes of an open strip ease to it.
      const settled = !tweenedRef.current || isReduceMotionEnabled();
      height.value = settled ? measured : withTiming(measured, ENTER_TIMING);
    }
  }, [height, natural]);

  const revealStyle = useAnimatedStyle(() => ({
    height: height.value,
    opacity: natural.value > 0 ? Math.min(1, Math.max(0, height.value / natural.value)) : 0,
  }));

  if (!open && !lingering) return null;

  return (
    <Animated.View
      testID="facet-strip-reveal"
      style={[styles.reveal, revealStyle]}
      pointerEvents={open ? 'auto' : 'none'}
    >
      <View onLayout={handleLayout}>{children}</View>
    </Animated.View>
  );
};

FacetStripReveal.propTypes = {
  open: PropTypes.bool.isRequired,
  // A Reanimated shared value the host owns; holds the strip's current height.
  height: PropTypes.shape({ value: PropTypes.number }).isRequired,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  reveal: {
    overflow: 'hidden',
  },
});

export default FacetStripReveal;
