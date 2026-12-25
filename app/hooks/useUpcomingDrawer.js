import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue, withTiming } from 'react-native-reanimated';
import * as haptics from '../services/haptics';
import { DURATION_ENTER, DURATION_EXIT, TIMING_ENTER, TIMING_EXIT } from '../utils/motion';

const OPEN_TIMING = { ...TIMING_ENTER, duration: DURATION_ENTER };
const CLOSE_TIMING = { ...TIMING_EXIT, duration: DURATION_EXIT };

/**
 * How far the finger goes before the pull takes the touch. Under Android's 8dp
 * touch slop on purpose: at 8 the ScrollView claims the drag for itself, and a
 * native view claiming a touch cancels every gesture still waiting to start.
 */
export const PULL_ACTIVATION = 7;
/** Sideways travel that hands the touch to the tab swipe, which starts at 10. */
const SIDEWAYS_LIMIT = 10;
/** The drawer opens a little slower than the finger moves, so it has some weight. */
export const PULL_FOLLOW = 0.8;
/** A long drawer still opens whole within this much finger travel. */
export const PULL_TRAVEL_MAX = 160;
/** Pulled this far past a whole-open drawer, the release refreshes as well. */
export const REFRESH_EXTRA = 72;
/** Let go with this much showing (or half of a shorter drawer), it stays open. */
export const STAY_OPEN_HEIGHT = 36;

/**
 * The height of the drawer with the upcoming operations.
 *
 * `expanded` is the host's; the drawer animates to it. The pull (useUpcomingPull)
 * moves the same height under the finger and settles it on the UI thread, then
 * tells the host, whose new `expanded` finds the drawer already on its way.
 *
 * @param {boolean} expanded
 * @returns {{ height: object, contentHeight: object, heading: object, onContentLayout: Function }}
 *   Shared values: the drawer's height now, the height of all it holds, and
 *   where it rests or is going (1 open, 0 closed).
 */
export function useUpcomingDrawer(expanded) {
  const height = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const heading = useSharedValue(0);

  useEffect(() => {
    const wanted = expanded ? 1 : 0;
    if (heading.value === wanted) return;
    heading.value = wanted;
    height.value = withTiming(expanded ? contentHeight.value : 0, expanded ? OPEN_TIMING : CLOSE_TIMING);
  }, [expanded, height, contentHeight, heading]);

  // The content is measured at its natural size (the drawer clips it, it does
  // not squeeze it), so the height is known before the first opening, and an
  // open drawer follows a row that comes or goes. Open by `heading`: the UI thread
  // closes the drawer (useUpcomingTuck) before `expanded` catches up.
  const onContentLayout = useCallback((event) => {
    const measured = Math.ceil(event.nativeEvent.layout.height);
    if (measured === contentHeight.value) return;
    contentHeight.value = measured;
    if (heading.value === 1) height.value = withTiming(measured, OPEN_TIMING);
  }, [height, contentHeight, heading]);

  return useMemo(
    () => ({ height, contentHeight, heading, onContentLayout }),
    [height, contentHeight, heading, onContentLayout],
  );
}

/**
 * The two-stage pull at the top of the list: the drawer first, the refresh second.
 *
 * React Native's RefreshControl reports a finished pull and nothing about one in
 * progress, so while the drawer is closed the host switches it off and this
 * gesture has the pull. With the drawer open the ordinary control is back.
 *
 * @param {object} drawer - What `useUpcomingDrawer` returned.
 * @param {object} options
 * @param {boolean} options.enabled - The list is at its top and the drawer closed.
 *   Anywhere else the gesture would take the scroll away from the list.
 * @param {() => void} options.onReveal - The pull left the drawer open.
 * @param {(() => void) | null} options.onRefresh - Null when a pull has nothing to refresh.
 * @returns {object} A pan gesture for the view around the list.
 */
export function useUpcomingPull(drawer, { enabled, onReveal, onRefresh }) {
  const { height, contentHeight, heading } = drawer;
  // Where the finger was when the pull took over, so the drawer starts from
  // nothing instead of jumping by the activation distance.
  const pulledFrom = useSharedValue(0);
  const refreshArmed = useSharedValue(false);

  // Through a ref: a new handler from the host must not rebuild the gesture.
  const handlersRef = useRef({ onReveal, onRefresh });
  handlersRef.current = { onReveal, onRefresh };
  const announceArmed = useCallback(() => {
    if (handlersRef.current.onRefresh) haptics.selection();
  }, []);
  const finish = useCallback((withRefresh) => {
    handlersRef.current.onReveal();
    if (withRefresh) handlersRef.current.onRefresh?.();
  }, []);

  return useMemo(() => Gesture.Pan()
    .enabled(enabled)
    .maxPointers(1)
    .activeOffsetY(PULL_ACTIVATION)
    .failOffsetY(-PULL_ACTIVATION)
    .failOffsetX([-SIDEWAYS_LIMIT, SIDEWAYS_LIMIT])
    .onStart((event) => {
      'worklet';
      pulledFrom.value = event.translationY;
      refreshArmed.value = false;
    })
    .onUpdate((event) => {
      'worklet';
      const full = contentHeight.value;
      if (full <= 0) return;
      const pulled = Math.max(0, event.translationY - pulledFrom.value);
      const travel = Math.min(full / PULL_FOLLOW, PULL_TRAVEL_MAX);
      height.value = full * Math.min(1, pulled / travel);
      const armed = pulled >= travel + REFRESH_EXTRA;
      if (armed !== refreshArmed.value) {
        refreshArmed.value = armed;
        if (armed) runOnJS(announceArmed)();
      }
    })
    // Also the end of a pull taken away midway (`success` false): it closes.
    .onEnd((_event, success) => {
      'worklet';
      const full = contentHeight.value;
      const stays = success && height.value > Math.min(STAY_OPEN_HEIGHT, full / 2);
      heading.value = stays ? 1 : 0;
      height.value = withTiming(stays ? full : 0, stays ? OPEN_TIMING : CLOSE_TIMING);
      if (stays) runOnJS(finish)(refreshArmed.value);
    }), [enabled, height, contentHeight, heading, pulledFrom, refreshArmed, announceArmed, finish]);
}
