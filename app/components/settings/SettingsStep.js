import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { Keyboard, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSettingsStepHost } from '../../contexts/SettingsStepContext';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import useDiscardDialog from '../../hooks/useDiscardDialog';
import useSwipeDismiss from '../../hooks/useSwipeDismiss';
import { Z_INDEX } from '../../styles/designTokens';

/**
 * What a step slides over. It stays mounted, so it is there to be seen as the step
 * is pulled away, and keeps its scroll position. Covered, it takes no taps and is
 * hidden from a screen reader.
 */
export function SettingsStepParent({ isCovered, children }) {
  return (
    <View
      style={styles.fill}
      pointerEvents={isCovered ? 'none' : 'auto'}
      importantForAccessibility={isCovered ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

SettingsStepParent.propTypes = {
  isCovered: PropTypes.bool.isRequired,
  children: PropTypes.node,
};

/**
 * A nested step of a Settings panel: a layer that slides in over the step before
 * it and leaves the way it came, by the header arrow, Android back or the finger.
 *
 * Mounting it opens it. It is closed through the screen, which knows which step is
 * on top (`SettingsStepContext`), and the stack is popped once it is out of sight.
 */
export default function SettingsStep({ isCovered = false, isDirty = false, onLeaving, onClosed, testID, children }) {
  const { colors } = useThemeColors();
  const { hostGesture, isLocked, registerStep, onStepLeaving, onStepClosed, onUnsavedChange } = useSettingsStepHost();
  const askToDiscard = useDiscardDialog();

  // Through refs, so that a panel can pass plain functions: the gesture is rebuilt
  // with the callbacks it is given.
  const onLeavingRef = useRef(onLeaving);
  onLeavingRef.current = onLeaving;
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  const [isLeaving, setIsLeaving] = useState(false);
  const isLeavingRef = useRef(false);
  const handleLeaving = useCallback(() => {
    if (isLeavingRef.current) return;
    isLeavingRef.current = true;
    setIsLeaving(true);
    Keyboard.dismiss();
    onStepLeaving();
    onLeavingRef.current?.();
  }, [onStepLeaving]);

  // The whole panel may go while the step is still sliding: the end of the slide
  // must not pop a stack that is no longer this step's.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);
  const handleDismissed = useCallback(() => {
    if (!isMountedRef.current) return;
    onStepClosed();
    onClosedRef.current?.();
  }, [onStepClosed]);

  const requestCloseRef = useRef(null);
  const { gesture, animatedStyle, open, dismiss } = useSwipeDismiss({
    startsAway: true,
    overGesture: hostGesture,
    enabled: !isLocked,
    held: isDirty,
    onHeld: () => requestCloseRef.current(),
    onSwipedAway: handleLeaving,
    onDismiss: handleDismissed,
  });

  // On mount only: a new `open` (the window was resized) must not replay the entry.
  const openRef = useRef(open);
  useLayoutEffect(() => { openRef.current(); }, []);

  const closeRef = useRef(null);
  closeRef.current = () => {
    if (isLeavingRef.current) return;
    handleLeaving();
    dismiss();
  };
  requestCloseRef.current = () => {
    if (isLeavingRef.current) return;
    if (isDirty) askToDiscard(() => closeRef.current());
    else closeRef.current();
  };
  useEffect(() => registerStep({
    // Closes without asking: the input is saved, or there is none.
    close: () => closeRef.current(),
    // Asks first if there is something to lose.
    requestClose: () => requestCloseRef.current(),
  }), [registerStep]);

  const hasUnsavedInput = isDirty && !isLeaving;
  useEffect(() => {
    onUnsavedChange(hasUnsavedInput);
    return () => onUnsavedChange(false);
  }, [hasUnsavedInput, onUnsavedChange]);

  return (
    // The position is on a plain view: a stretched, transformed Animated.View
    // collapses (see the panel itself in SettingsScreen).
    <View
      style={styles.layer}
      pointerEvents={isCovered || isLeaving ? 'none' : 'box-none'}
      importantForAccessibility={isCovered ? 'no-hide-descendants' : 'auto'}
    >
      <GestureDetector gesture={gesture}>
        <Animated.View testID={testID} style={[styles.fill, { backgroundColor: colors.background }, animatedStyle]}>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

SettingsStep.propTypes = {
  // Another step lies on top of this one.
  isCovered: PropTypes.bool,
  // It holds unsaved input: going back asks before dropping it.
  isDirty: PropTypes.bool,
  // It has started to slide away. The content is still on screen.
  onLeaving: PropTypes.func,
  // It is out of sight, and what it showed can be dropped.
  onClosed: PropTypes.func,
  testID: PropTypes.string,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  layer: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: Z_INDEX.dropdown,
  },
});
