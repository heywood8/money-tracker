import React, { useLayoutEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import PropTypes from 'prop-types';
import { SPRING_PUSH_NATIVE } from '../../utils/motion';
import { isReduceMotionEnabled } from '../../utils/reducedMotion';

const pushFrom = (last, side, width) => {
  const progress = new Animated.Value(0);
  return {
    from: last,
    progress,
    toValue: 1,
    leaving: { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -side * width] }) }] },
    entering: { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [side * width, 0] }) }] },
  };
};

// Back to the level that has not left yet: the same two views turn round where they are.
const turnRound = (last, { progress, toValue, leaving, entering }) => ({
  from: last,
  progress,
  toValue: 1 - toValue,
  leaving: entering,
  entering: leaving,
  isUnderWay: true,
});

/**
 * One level of a drill-down pushing the other off the panel: deeper comes in from
 * the right, back from the left.
 *
 * On React Native's `Animated`, not on Reanimated. On Android Reanimated commits the
 * whole app's shadow tree, all tabs of it, for every frame of an animated style, and
 * its entering and exiting animations send every frame through the mounting layer.
 * The native driver moves the two views themselves and nothing else.
 *
 * The level that leaves is the very one that was on screen, as it was drawn last: it is
 * not mounted anew and does not follow the props of the one that takes its place.
 */
const DrillSlide = ({ level, direction = 'none', onSettled, testID, children }) => {
  const { width } = useWindowDimensions();
  const last = useRef({ level, children });
  const [push, setPush] = useState({ level, from: null });

  // Set while rendering, so that the first frame of a new level already has the old
  // one beside it.
  let current = push;
  if (push.level !== level) {
    if (direction === 'none' || isReduceMotionEnabled()) {
      current = { level, from: null };
    } else if (push.from?.level === level) {
      current = { level, ...turnRound(last.current, push) };
    } else {
      current = { level, ...pushFrom(last.current, direction === 'back' ? -1 : 1, width) };
    }
    setPush(current);
  }

  useLayoutEffect(() => {
    last.current = { level, children };
  });

  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  useLayoutEffect(() => {
    if (!push.from) {
      onSettledRef.current?.();
      return undefined;
    }
    let animation = null;
    const start = () => {
      animation = Animated.spring(push.progress, { ...SPRING_PUSH_NATIVE, toValue: push.toValue });
      animation.start(({ finished }) => {
        if (finished) setPush({ level: push.level, from: null });
      });
    };
    // Both levels are mounted, and standing still halfway would show.
    if (push.isUnderWay) {
      start();
      return () => animation.stop();
    }
    // Two frames later, not now: mounting the new level, its canvas above all, takes
    // the UI thread longer than a frame. Off the screen and before anything moves,
    // nobody sees that.
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(start); });
    return () => {
      cancelAnimationFrame(frame);
      animation?.stop();
    };
  }, [push]);

  // `collapsable`: a level that came to rest must stay the same native view, or its
  // canvas would be created again.
  return (
    <View>
      {current.from ? (
        <Animated.View
          key={current.from.level}
          testID={testID && `${testID}-leaving`}
          collapsable={false}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.leaving, current.leaving]}
        >
          {current.from.children}
        </Animated.View>
      ) : null}
      <Animated.View key={level} testID={testID} collapsable={false} style={current.entering}>
        {children}
      </Animated.View>
    </View>
  );
};

DrillSlide.propTypes = {
  // What is shown, by id: another one starts the slide.
  level: PropTypes.string.isRequired,
  // Which way the change to this level goes; 'none' swaps the two with no motion.
  direction: PropTypes.oneOf(['in', 'back', 'none']),
  // Called when the level is in place, a slide or not.
  onSettled: PropTypes.func,
  testID: PropTypes.string,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  // Out of the flow: the panel takes the height of the level that comes.
  leaving: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
});

export default DrillSlide;
