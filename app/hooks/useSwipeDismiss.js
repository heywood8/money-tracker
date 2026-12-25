import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  useSharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  withTiming,
  withSpring,
  runOnJS,
  runOnUI,
  Easing,
} from 'react-native-reanimated';
import { SPRING_SETTLE } from '../utils/motion';
import useAfterCommit from './useAfterCommit';

const ENTER_DURATION = 260;
const ENTER_EASING = Easing.out(Easing.cubic);
const ACTIVE_OFFSET_X = 16;

/**
 * useSwipeDismiss — Telegram-style interactive swipe-to-dismiss for a panel that
 * slides over another view.
 *
 * The panel's horizontal offset (`translateX`) is driven three ways:
 *   • open()    — slide in from the right edge (offset width → 0), once what the
 *                 host set in the same breath is mounted.
 *   • dismiss() — slide out to the right edge, then run `onDismiss` (used by the
 *                 back arrow / hardware-back).
 *   • gesture   — a rightward pan drags the panel with the finger; releasing past
 *                 the distance/velocity threshold completes the dismissal,
 *                 otherwise it springs back to rest.
 *
 * Only rightward movement is honoured (offset is clamped at 0) and vertical
 * movement yields to scrollables via `failOffsetY`, so lists inside the panel
 * keep scrolling normally. The translation is rebased at activation so the panel
 * tracks the finger from where it is instead of snapping by the `activeOffsetX`
 * slop: from 0 at rest, from anywhere when it is caught still sliding in.
 *
 * @param {object}   options
 * @param {Function} options.onDismiss  Called once the panel has slid fully away.
 * @param {Function} [options.onSwipedAway]  Called as the finger lets go of a panel
 *   that is leaving, before it has: `onDismiss` still follows. Keep it stable, the
 *   gesture is rebuilt with it.
 * @param {Function} [options.onStepBack]  Called instead of onDismiss when the panel
 *   has a parent step (canStepBack). Navigates one level up; the surface springs
 *   back to rest rather than sliding off, so the parent step's content takes over.
 * @param {boolean}  [options.canStepBack=false]  When true, a completed swipe steps
 *   one level up (onStepBack) instead of dismissing the whole panel.
 * @param {boolean}  [options.held=false]  When true, a completed swipe springs back
 *   and calls onHeld instead of dismissing: a form with unsaved input asks first.
 *   Read from a shared value, like `enabled`, so typing never rebuilds the gesture.
 * @param {Function} [options.onHeld]  See `held`. The host may call dismiss() later.
 * @param {boolean}  [options.enabled=true]  Gates the gesture (e.g. mid-operation).
 *   Read from a shared value inside the worklets so toggling it never rebuilds
 *   the native recognizer (which would jitter an in-flight gesture).
 * @param {number}   [options.width]  Distance the panel travels off-screen.
 *   Defaults to the live window width (updates on rotation / resize).
 * @param {number}   [options.edgeWidth=0]  When > 0, only swipes that BEGIN within
 *   this many px of the left edge dismiss. Use for panels that embed their own
 *   horizontal gestures (e.g. a drag-to-reorder list) so a body drag can't be
 *   stolen by the dismiss gesture. 0 = the whole surface is swipeable.
 * @param {boolean}  [options.startsAway=false]  The panel is off the right edge until
 *   the first open(). For one that opens itself as it mounts: at rest it would show
 *   for a frame before the slide.
 * @param {object}   [options.overGesture]  The gesture of a panel this one lies in,
 *   which then waits for this one instead of racing it.
 * @returns {{ gesture: object, animatedStyle: object, open: () => void, dismiss: () => void, reset: () => void, translateX: object }}
 *   `reset` puts the panel at rest with no animation, for a host that plays its
 *   own entry. `translateX` is 0 when the panel is open and `width` when it is gone,
 *   for a host that shows something along with it.
 */
export function useSwipeDismiss({
  onDismiss, onSwipedAway, onStepBack, canStepBack = false, held = false, onHeld, enabled = true,
  width: widthProp, edgeWidth = 0, startsAway = false, overGesture = null,
} = {}) {
  const { width: windowWidth } = useWindowDimensions();
  const width = widthProp ?? windowWidth;

  // 0 = panel fully open, `width` = panel fully off the right edge.
  const translateX = useSharedValue(startsAway ? width : 0);
  // Translation captured at activation; subtracted so the panel tracks the
  // finger from where it is rather than jumping by the activation slop
  // (activeOffsetX).
  const dragStart = useSharedValue(0);
  // Where the panel was when the finger took it.
  const grabbedAt = useSharedValue(0);
  // Whether the active gesture is a valid dismiss (enabled, not mid-dismiss, and
  // — when edgeWidth is set — started within the left edge region).
  const valid = useSharedValue(false);
  // Guards against overlapping dismiss animations / a double onDismiss.
  const dismissing = useSharedValue(false);
  // Read inside worklets so flipping `enabled` doesn't rebuild the recognizer.
  const enabledShared = useSharedValue(enabled);
  useEffect(() => {
    enabledShared.value = enabled;
  }, [enabled, enabledShared]);
  const heldShared = useSharedValue(held);
  useEffect(() => {
    heldShared.value = held;
  }, [held, heldShared]);
  // Called through a ref: the host's handler usually closes over the form's
  // values, and a new gesture per keystroke would be built for nothing.
  const onHeldRef = useRef(onHeld);
  onHeldRef.current = onHeld;
  const notifyHeld = useCallback(() => onHeldRef.current?.(), []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  // Which opening the panel is on. The end of a dismissal reaches JS late when JS
  // is busy, and by then the panel may be open again: that end is not its own.
  const openingRef = useRef(0);
  const opening = useSharedValue(0);

  const slideIn = useCallback((slidOpening) => {
    'worklet';
    // Told to leave, or opened again, before it got to move.
    if (dismissing.value || opening.value !== slidOpening) return;
    translateX.value = withTiming(0, { duration: ENTER_DURATION, easing: ENTER_EASING });
  }, [translateX, dismissing, opening]);
  const slideInAfterCommit = useAfterCommit(() => runOnUI(slideIn)(openingRef.current));

  const open = useCallback(() => {
    opening.value = ++openingRef.current;
    dismissing.value = false;
    translateX.value = width;
    slideInAfterCommit();
  }, [translateX, dismissing, opening, width, slideInAfterCommit]);

  const reset = useCallback(() => {
    opening.value = ++openingRef.current;
    dismissing.value = false;
    translateX.value = 0;
  }, [translateX, dismissing, opening]);

  const finishDismiss = useCallback((dismissedOpening) => {
    if (dismissedOpening !== openingRef.current) return;
    // Told twice, by the reaction below and by the end of the spring: once is enough.
    opening.value = ++openingRef.current;
    onDismiss?.();
  }, [onDismiss, opening]);

  // The panel is gone as soon as it is off the edge. The spring goes on for a while
  // with nothing left to see, and what is under the panel would take no taps.
  useAnimatedReaction(
    () => dismissing.value && translateX.value >= width - 1,
    (isGone, wasGone) => {
      if (isGone && !wasGone) runOnJS(finishDismiss)(opening.value);
    },
    [width, finishDismiss],
  );

  // A worklet so the swipe can call it straight from the gesture's onEnd (on the
  // UI thread, carrying the release velocity) while the back arrow / hardware
  // back still calls it from JS with no velocity. Both paths then share the
  // re-entrancy guard and the completion callback.
  const dismiss = useCallback((velocity = 0) => {
    'worklet';
    if (dismissing.value) return;
    dismissing.value = true;
    const dismissedOpening = opening.value;
    translateX.value = withSpring(
      width,
      { ...SPRING_SETTLE, velocity },
      (finished) => {
        if (finished) runOnJS(finishDismiss)(dismissedOpening);
      },
    );
  }, [translateX, dismissing, opening, width, finishDismiss]);

  const gesture = useMemo(() => {
    const DISTANCE_THRESHOLD = width * 0.32;
    const VELOCITY_THRESHOLD = 800;
    const pan = Gesture.Pan()
      // Only a rightward drag (>16px) activates; vertical drags fail so inner
      // scroll views / lists keep working.
      .activeOffsetX(ACTIVE_OFFSET_X)
      .failOffsetY([-18, 18])
      .onStart((event) => {
        'worklet';
        dragStart.value = event.translationX;
        // start x = current location − distance travelled since touch-down.
        const startX = event.x - event.translationX;
        valid.value =
          enabledShared.value &&
          !dismissing.value &&
          (edgeWidth <= 0 || startX <= edgeWidth);
        if (!valid.value || canStepBack) return;
        cancelAnimation(translateX);
        grabbedAt.value = translateX.value;
      })
      .onUpdate((event) => {
        'worklet';
        if (!valid.value) return;
        // For a step-back the parent lives INSIDE this panel (a nested step or an
        // embedded screen level), so dragging the whole overlay would wrongly
        // reveal the layer beneath it (the main settings list). Recognize the
        // swipe but leave the overlay in place; the inner level plays its own
        // transition when we trigger the step-back on release.
        if (canStepBack) return;
        translateX.value = Math.max(0, grabbedAt.value + event.translationX - dragStart.value);
      })
      .onEnd((event) => {
        'worklet';
        if (!valid.value) return;
        const dx = (canStepBack ? 0 : grabbedAt.value) + event.translationX - dragStart.value;
        // Direction of travel outranks distance travelled: a panel dragged past
        // the threshold but released while heading back left has been recalled,
        // and dismissing it there fights the finger.
        const pullingBack = event.velocityX < -VELOCITY_THRESHOLD;
        const past =
          !pullingBack && (dx > DISTANCE_THRESHOLD || event.velocityX > VELOCITY_THRESHOLD);
        if (past && canStepBack) {
          // Go one level up within the panel; the overlay never moved, so there is
          // nothing to spring back — the inner level animates itself.
          if (onStepBack) runOnJS(onStepBack)();
        } else if (past && !heldShared.value) {
          // Reuse dismiss() so the completion + re-entrancy guard live in one
          // place. It's a worklet, so it runs here on the UI thread and the
          // finger's speed carries straight into the slide-off — a panel flicked
          // away leaves fast, and one dragged 90% of the way no longer brakes to
          // spend a fixed 220ms on the last sliver.
          dismiss(event.velocityX);
          if (onSwipedAway) runOnJS(onSwipedAway)();
        } else {
          translateX.value = withSpring(0, { ...SPRING_SETTLE, velocity: event.velocityX });
          if (past) runOnJS(notifyHeld)();
        }
      });
    return overGesture ? pan.blocksExternalGesture(overGesture) : pan;
  }, [translateX, dragStart, grabbedAt, valid, dismissing, enabledShared, heldShared, notifyHeld, width, edgeWidth,
    dismiss, canStepBack, onStepBack, onSwipedAway, overGesture]);

  return { gesture, animatedStyle, open, dismiss, reset, translateX };
}

export default useSwipeDismiss;
