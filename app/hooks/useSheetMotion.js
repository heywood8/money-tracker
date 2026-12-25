import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Keyboard } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PennyKeyboard from '../../modules/penny-keyboard';
import { useBackShrink } from './useBackShrink';
import { BORDER_RADIUS } from '../styles/designTokens';
import { SPRING_SETTLE, rubberband } from '../utils/motion';

// How far the sheet may be lifted above its resting place, in px. The card is
// glued to the bottom of the screen, so every pixel of lift opens a gap beneath
// it — the give here is token by design: enough that an upward drag registers as
// a boundary rather than a dead touch, not enough to show a visible strip of
// background. (Downward has no such limit; that direction is the dismiss.)
const UPWARD_GIVE = 32;

// Extra travel past the bottom edge before the exit is considered done, so it
// never ends on the frame where the card's last row of pixels is still visible.
const EXIT_CLEARANCE = 8;

// A release past either of these takes the sheet away.
const DISMISS_DISTANCE = 80;
const DISMISS_VELOCITY = 300; // px/s

const KEYBOARD_SHOW_MS = 220;
const KEYBOARD_HIDE_MS = 180;

/**
 * The tallest the card may be: a share of the screen, and never more than what is
 * left between the status bar and the keyboard. A taller card has nowhere to go
 * but off the top of the screen, title and first field with it, and its buttons
 * end up behind the keyboard.
 */
export const sheetMaxHeight = ({ screenHeight, topInset, keyboardHeight, share }) => {
  'worklet';
  const room = screenHeight - topInset;
  return Math.max(0, Math.min(screenHeight * share, room, room - keyboardHeight));
};

/** Whether a sheet released `offset` px below its place at `velocity` px/s leaves. */
export const isDismissingRelease = (offset, velocity) => {
  'worklet';
  // Direction of travel outranks distance travelled: someone who has dragged the
  // sheet well past the threshold but is now pulling it back up has changed their
  // mind, and dismissing there fights the finger.
  if (velocity < -DISMISS_VELOCITY) return false;
  return offset > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY;
};

/**
 * useSheetMotion — how a bottom sheet arrives, follows the finger and leaves.
 *
 * Everything that moves lives in shared values and runs on the UI thread, so a
 * sheet keeps up with the finger while JS is busy filling the form in it. Used by
 * `BottomSheet`, which owns the markup; hosts render that.
 *
 * The sheet outlives `visible`. When the host closes it (a save, a pick from a
 * list) the sheet slides away first, and `isMounted` turns false after that. The
 * ways out that start here (backdrop, drag, back, Cancel) go the other way round:
 * the sheet leaves, then `onDismiss` tells the host.
 *
 * @param {object}   options
 * @param {boolean}  options.visible
 * @param {Function} options.onDismiss  Called once the sheet is out of sight.
 * @param {Function} [options.confirmDismiss]  Called with `leave` before the sheet
 *   closes any way but the host's own. Return true to hold it (to ask about
 *   unsaved input, say) and call `leave` if it should close after all.
 * @param {Function} [options.onBackIntercept]  First refusal on the system back:
 *   return true to keep it (an open subpanel closes instead of the sheet).
 * @param {number}   options.heightShare  The most of the screen the card takes.
 */
export default function useSheetMotion({
  visible, onDismiss, confirmDismiss, onBackIntercept, heightShare,
}) {
  const insets = useSafeAreaInsets();
  const screenHeight = Dimensions.get('window').height;
  const [isMounted, setIsMounted] = useState(visible);
  if (visible && !isMounted) setIsMounted(true);

  // Starts off screen, so the first frame shows nothing.
  const translateY = useSharedValue(screenHeight);
  const keyboardHeight = useSharedValue(0);
  const cardHeight = useSharedValue(0);
  const dragStart = useSharedValue(0);
  // The sheet is on its way out. A finger that catches it calls that off.
  const isLeaving = useSharedValue(false);
  // The host has closed it already, so there is nothing left to catch.
  const isClosed = useSharedValue(!visible);
  // The worklets' copies of what JS knows: read from there, a change of either
  // does not rebuild the gesture.
  const exitY = useSharedValue(screenHeight);
  const asksFirst = useSharedValue(Boolean(confirmDismiss));
  useEffect(() => { exitY.value = screenHeight; }, [exitY, screenHeight]);
  useEffect(() => { asksFirst.value = Boolean(confirmDismiss); }, [asksFirst, confirmDismiss]);

  const { animatedStyle: shrinkStyle, originStyle, reset: resetShrink, commit: commitShrink } =
    useBackShrink({ baseBorderRadius: BORDER_RADIUS.xl, borderRadius: BORDER_RADIUS.xl });

  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const confirmDismissRef = useRef(confirmDismiss);
  confirmDismissRef.current = confirmDismiss;

  // Whether any of the sheet can be seen.
  const isOnScreenRef = useRef(false);
  // What to do once it no longer can.
  const onGoneRef = useRef(null);
  const handleGone = useCallback(() => {
    isOnScreenRef.current = false;
    const onGone = onGoneRef.current;
    onGoneRef.current = null;
    onGone?.();
  }, []);

  const slideOut = useCallback((velocity) => {
    'worklet';
    isLeaving.value = true;
    translateY.value = withSpring(exitY.value, { ...SPRING_SETTLE, velocity }, (finished) => {
      'worklet';
      if (!finished || !isLeaving.value) return;
      isLeaving.value = false;
      runOnJS(handleGone)();
    });
  }, [translateY, isLeaving, exitY, handleGone]);

  // The exit ends when the card has cleared the bottom edge, not when the spring
  // comes to rest. The rest is travel nobody can see, and waiting for it left the
  // user looking at a blurred, empty screen for a quarter of a second.
  useAnimatedReaction(
    () => isLeaving.value && cardHeight.value > 0
      // The card sits above the keyboard while one is up, so it has that much
      // further to go.
      && translateY.value >= cardHeight.value + keyboardHeight.value + EXIT_CLEARANCE,
    (isGone, wasGone) => {
      if (!isGone || wasGone) return;
      isLeaving.value = false;
      runOnJS(handleGone)();
    },
  );

  const leave = useCallback((onGone, velocity = 0) => {
    onGoneRef.current = onGone;
    slideOut(velocity);
  }, [slideOut]);

  // Every way out that the user takes goes through here before the sheet moves.
  // Returns whether it is leaving now.
  const requestLeave = useCallback((go) => {
    if (confirmDismissRef.current?.(go)) return false;
    go();
    return true;
  }, []);

  const notifyDismissed = useCallback(() => onDismissRef.current?.(), []);

  /** Slide out, then call `callback` (by default the host's onDismiss). */
  const dismiss = useCallback((callback = notifyDismissed) => {
    requestLeave(() => leave(callback));
  }, [requestLeave, leave, notifyDismissed]);

  // A drag released past the threshold. With nothing to ask, the UI thread has
  // already sent the sheet off and JS only learns what to do when it is gone.
  const armDismiss = useCallback(() => { onGoneRef.current = notifyDismissed; }, [notifyDismissed]);
  const askToLeave = useCallback((releaseVelocity) => {
    // The throw carries over only if the sheet goes at once: `leave` may be
    // called much later, from the answer to a question.
    let velocity = releaseVelocity;
    const isLeavingNow = requestLeave(() => leave(notifyDismissed, velocity));
    velocity = 0;
    // Held for an answer: back in place under the question.
    if (!isLeavingNow) translateY.value = withSpring(0, SPRING_SETTLE);
  }, [requestLeave, leave, notifyDismissed, translateY]);

  // The system back plays the shrink rather than the slide.
  const handleBack = useCallback(() => {
    // Already on its way out: a second exit would tell the host twice.
    if (isClosed.value || isLeaving.value) return;
    if (onBackIntercept?.()) return;
    requestLeave(() => commitShrink(() => {
      isOnScreenRef.current = false;
      notifyDismissed();
    }));
  }, [isClosed, isLeaving, onBackIntercept, requestLeave, commitShrink, notifyDismissed]);

  useEffect(() => {
    if (visible) {
      isClosed.value = false;
      isLeaving.value = false;
      onGoneRef.current = null;
      // Opened again while still sliding away, it turns back from where it is.
      if (!isOnScreenRef.current) {
        translateY.value = screenHeight;
        resetShrink();
      }
      isOnScreenRef.current = true;
      translateY.value = withSpring(0, SPRING_SETTLE);
      return;
    }
    isClosed.value = true;
    if (isOnScreenRef.current) leave(() => setIsMounted(false));
    else setIsMounted(false);
  }, [visible]);

  // Keyboard avoidance. With edge-to-edge the Modal's window does not resize for
  // the keyboard, so the sheet is lifted here: the overlay's bottom padding is the
  // keyboard's height. Until it is out of sight, so that a keyboard put away by the
  // save lets the sheet down too, and no longer: the hosts stay mounted for the
  // whole session, and every closed sheet would animate on every keyboard in the app.
  useEffect(() => {
    if (!isMounted) return undefined;
    // A keyboard already up when the sheet opens has sent its event before anyone
    // here was listening.
    keyboardHeight.value = Keyboard.metrics?.()?.height ?? 0;
    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardHeight.value = withTiming(event?.endCoordinates?.height ?? 0, {
        duration: event?.duration || KEYBOARD_SHOW_MS,
      });
    });
    // One that grows or shrinks while it is up: from an amount to a text field, say.
    const resizeSub = PennyKeyboard?.addListener('onHeightChange', ({ height }) => {
      keyboardHeight.value = withTiming(height, { duration: KEYBOARD_SHOW_MS });
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', (event) => {
      keyboardHeight.value = withTiming(0, { duration: event?.duration || KEYBOARD_HIDE_MS });
    });
    return () => {
      showSub.remove();
      resizeSub?.remove();
      hideSub.remove();
    };
  }, [isMounted, keyboardHeight]);

  const handleCardLayout = useCallback((event) => {
    cardHeight.value = event?.nativeEvent?.layout?.height || 0;
  }, [cardHeight]);

  const gesture = useMemo(() => Gesture.Pan()
    .activeOffsetY([-8, 8])
    .failOffsetX([-24, 24])
    .onStart((event) => {
      'worklet';
      if (isClosed.value) return;
      // The sheet can be caught while it is still moving, so the drag goes on from
      // where the card is on the screen.
      cancelAnimation(translateY);
      isLeaving.value = false;
      dragStart.value = translateY.value - event.translationY;
    })
    .onUpdate((event) => {
      'worklet';
      if (isClosed.value) return;
      const next = dragStart.value + event.translationY;
      // Downward is free. Upward resists progressively instead of not moving at
      // all: a sheet that ignores the finger reads as frozen.
      translateY.value = next >= 0 ? next : rubberband(next, UPWARD_GIVE);
    })
    .onEnd((event, success) => {
      'worklet';
      if (isClosed.value) return;
      const offset = dragStart.value + event.translationY;
      if (!success || !isDismissingRelease(offset, event.velocityY)) {
        translateY.value = withSpring(0, { ...SPRING_SETTLE, velocity: success ? event.velocityY : 0 });
      } else if (asksFirst.value) {
        runOnJS(askToLeave)(event.velocityY);
      } else {
        runOnJS(armDismiss)();
        slideOut(event.velocityY);
      }
    }), [translateY, dragStart, isClosed, isLeaving, asksFirst, askToLeave, armDismiss, slideOut]);

  const topInset = insets.top;
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  const overlayStyle = useAnimatedStyle(() => ({ paddingBottom: keyboardHeight.value }));
  const cardStyle = useAnimatedStyle(() => ({
    maxHeight: sheetMaxHeight({
      screenHeight, topInset, keyboardHeight: keyboardHeight.value, share: heightShare,
    }),
  }));
  // Dims with the sheet's way up. Until the card is measured it has the whole
  // screen to travel.
  const scrimStyle = useAnimatedStyle(() => {
    const travel = cardHeight.value || screenHeight;
    return { opacity: Math.min(1, Math.max(0, 1 - translateY.value / travel)) };
  });

  return {
    isMounted,
    dismiss,
    gesture,
    handleBack,
    handleCardLayout,
    sheetStyle,
    shrinkStyle: [originStyle, shrinkStyle],
    overlayStyle,
    cardStyle,
    scrimStyle,
  };
}
