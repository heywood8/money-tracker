import { useCallback, useState } from 'react';
import { Keyboard } from 'react-native';
import { useAnimatedStyle } from 'react-native-reanimated';
import { useSwipeDismiss } from './useSwipeDismiss';

/**
 * The motion of a subpanel over a form in a bottom sheet (see "Modal
 * Sub-Navigation" in CLAUDE.md): it slides in from the right over the whole card,
 * and leaves the same way, by `close()` or by the finger. The form lies still
 * underneath: a half-faded one shows the shadows of its keys as grey boxes, and a
 * drag can hold it there.
 *
 * The host decides what the panel shows and mounts it: set that and call `open()`
 * in the same breath, and clear it in `onClosed`. A panel opened while the last
 * one is still leaving takes over, and `onClosed` is not called for the old one.
 *
 * @param {Object} options
 * @param {boolean} options.isMounted whether the host is showing a panel
 * @param {() => void} options.onClosed the panel is out of sight
 * @param {boolean} [options.canStepBack] the panel has a step of its own open, and
 *   a swipe calls `onStepBack` instead of taking the panel away
 * @param {() => void} [options.onStepBack]
 * @returns {{open: () => void, close: () => void, formStyle: Object, panelProps: Object}}
 *   `formStyle` goes on the form, `panelProps` on `SheetSubPanel`
 */
export default function useSheetSubPanel({ isMounted, onClosed, canStepBack = false, onStepBack }) {
  const [isClosing, setIsClosing] = useState(false);
  const handleSwipedAway = useCallback(() => {
    Keyboard.dismiss();
    setIsClosing(true);
  }, []);
  const {
    gesture, animatedStyle, translateX, open: slideIn, dismiss,
  } = useSwipeDismiss({ onDismiss: onClosed, onSwipedAway: handleSwipedAway, canStepBack, onStepBack });

  const open = useCallback(() => {
    setIsClosing(false);
    slideIn();
  }, [slideIn]);

  const close = useCallback(() => {
    setIsClosing(true);
    dismiss();
  }, [dismiss]);

  // A form that is covered is transparent, so a screen reader does not walk into it.
  const formStyle = useAnimatedStyle(() => ({
    opacity: isMounted && translateX.value === 0 ? 0 : 1,
  }));

  return { open, close, formStyle, panelProps: { gesture, slideStyle: animatedStyle, isClosing } };
}
