import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { runOnJS, runOnUI, scrollTo, useAnimatedRef, useScrollOffset } from 'react-native-reanimated';

/** Offsets closer than this are the same place: measured sizes are fractions of a dp. */
const ROUNDING = 1;

/**
 * Closes the open drawer of upcoming operations once the user has scrolled past
 * it, so a trip down the list and back ends at a closed strip.
 *
 * Out of sight, the drawer goes and the scroll position moves up by its height in
 * the same frame: a scroll command runs before the layout change queued with it,
 * so the rows on screen stay where they are. That waits for the list to rest,
 * because a scroll command stops a fling. (`maintainVisibleContentPosition` keeps
 * a fling alive, but switching it on and off changes which of the list's children
 * are real views, which is unsafe beside `removeClippedSubviews`.)
 *
 * A trip that never rested down there ends with the drawer still open: it folds
 * with the usual animation once the strip is back in view.
 *
 * Only a drag of the user's counts. The list also scrolls by itself, to a day
 * picked in the calendar or to an operation just added, and must not close what
 * it was opened for.
 *
 * @param {object} drawer - What `useUpcomingDrawer` returned.
 * @param {object} options
 * @param {boolean} options.expanded
 * @param {boolean} options.refreshable - The list has a refresh control. Gaining or
 *   losing one mounts a new ScrollView, which has to be found again.
 * @param {() => object | null | undefined} options.getScrollView - The native ScrollView.
 * @param {() => {shownUpTo: number, hiddenFrom: number}} options.getBounds - The scroll
 *   offsets up to which the strip shows whole, and from which no part of the drawer does.
 * @param {() => void} options.onTuck - The drawer is closed, or is to close.
 * @returns {{ onDragStart: Function, onScroll: Function, onRest: Function, forget: Function }}
 */
export function useUpcomingTuck(drawer, { expanded, refreshable, getScrollView, getBounds, onTuck }) {
  const { height, heading } = drawer;
  const scrollRef = useAnimatedRef();
  // Before the effect in useScrollOffset, which needs the view to listen to.
  useLayoutEffect(() => {
    const scrollView = expanded ? getScrollView() : null;
    if (scrollView) scrollRef(scrollView);
  }, [expanded, refreshable, getScrollView, scrollRef]);
  // Where the list is by the UI thread's account; followed only while it matters.
  const offsetOnUI = useScrollOffset(expanded ? scrollRef : null);

  const draggedRef = useRef(false);
  const passedRef = useRef(false);
  const forget = useCallback(() => {
    draggedRef.current = false;
    passedRef.current = false;
  }, []);
  useEffect(forget, [expanded, forget]);

  const onTuckRef = useRef(onTuck);
  onTuckRef.current = onTuck;
  const reportTuck = useCallback(() => onTuckRef.current(), []);

  const tuckOutOfSight = useCallback((restedAt) => {
    'worklet';
    // A busy JS thread hears of the rest late. If the finger has moved the list
    // since, leave it alone: the next rest will do.
    if (Math.abs(offsetOnUI.value - restedAt) > ROUNDING || height.value <= 0) return;
    scrollTo(scrollRef, 0, restedAt - height.value, false);
    heading.value = 0;
    height.value = 0;
    runOnJS(reportTuck)();
  }, [offsetOnUI, scrollRef, height, heading, reportTuck]);

  const onDragStart = useCallback(() => { draggedRef.current = true; }, []);

  const onScroll = useCallback((offset) => {
    if (expanded && draggedRef.current && offset >= getBounds().hiddenFrom) passedRef.current = true;
  }, [expanded, getBounds]);

  const onRest = useCallback((offset) => {
    // The drag ends here: a scroll the app starts next is not the user's.
    draggedRef.current = false;
    if (!expanded || !passedRef.current) return;
    const { shownUpTo, hiddenFrom } = getBounds();
    if (offset >= hiddenFrom) {
      runOnUI(tuckOutOfSight)(offset);
    // Measured on its own, a strip right under the search can come out a hair
    // above the top of the list, where no scroll ever gets.
    } else if (offset <= Math.max(0, shownUpTo) + ROUNDING) {
      reportTuck();
    }
  }, [expanded, getBounds, tuckOutOfSight, reportTuck]);

  return useMemo(
    () => ({ onDragStart, onScroll, onRest, forget }),
    [onDragStart, onScroll, onRest, forget],
  );
}
