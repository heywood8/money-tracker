import { useLayoutEffect } from 'react';
import { Easing, interpolate, makeMutable, withTiming } from 'react-native-reanimated';

/** How long the card takes to fold, and the list under it to close up. */
export const FOLD_DURATION = 440;

/**
 * How a row arrives in the operations list, in milliseconds from the start.
 *
 * `slide`: Penny booked it on its own, and it drops into its place.
 * `fold`: the user saved its review card, which folds into it (see CardFold). The row
 * keeps its content back until the card is there.
 *
 * `room` is the time the rows below take to make way for it.
 */
export const ARRIVALS = {
  slide: { room: 240, content: [60, 300], drop: 14, bolt: [300, 600], glow: [0, 200, 700, 1400] },
  fold: { room: FOLD_DURATION, content: [340, 440], drop: 0, bolt: [440, 760], glow: [340, 440, 900, 1700] },
};

const ARRIVAL_END = 1700;

/** How far a move of `duration` has got, slow at both ends (an ease-in-out cubic). */
export const moved = (time, duration) => {
  'worklet';
  const passed = interpolate(time, [0, duration], [0, 1], 'clamp');
  return passed < 0.5 ? 4 * passed ** 3 : 1 - ((2 - 2 * passed) ** 3) / 2;
};

/**
 * An arrival for the list's `arrivals`, by operation id.
 *
 * It carries its own clock (`time`, a shared value), so whatever draws a part of it keeps
 * the same time: the card and its row, and a row that mounts again after a scroll.
 *
 * @param {'slide'|'fold'} kind
 * @param {string} [rowKey] - The key the row keeps in the list, whatever its id becomes
 */
export const createArrival = (kind, rowKey) => ({
  kind, rowKey, time: makeMutable(0), startedAt: null, rowRef: { current: null },
});

/** Set an arrival going, once. `from` skips what comes before it. */
export const startArrival = (arrival, from = 0) => {
  if (arrival.startedAt !== null) return;
  arrival.startedAt = Date.now() - from;
  arrival.time.value = from;
  arrival.time.value = withTiming(ARRIVAL_END, { duration: ARRIVAL_END - from, easing: Easing.linear });
};

/** Whether the arrival is still moving its row into place. */
export const isArriving = (arrival) => arrival !== undefined
  && (arrival.startedAt === null || Date.now() - arrival.startedAt < FOLD_DURATION);

/**
 * The clock of a row's arrival. A row that slides in starts it as it mounts; one that a
 * card folds into waits for the card.
 */
export default function useArrivalClock(arrival) {
  useLayoutEffect(() => {
    if (arrival.kind === 'slide') startArrival(arrival);
  }, [arrival]);
  return arrival.time;
}
