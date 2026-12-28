import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getPreference, setPreference, PREF_KEYS } from '../services/PreferencesDB';
import { isColdStartShowing } from '../components/startup/ColdStartScreen';
import { isReduceMotionEnabled } from '../utils/reducedMotion';
import { createArrival } from './useArrivalClock';

/** How long the list stands as it was before the first new row comes, and between two. */
export const FIRST_ROW_DELAY = 600;
export const NEXT_ROW_DELAY = 180;
/** More new rows than this come together. */
export const MAX_ONE_BY_ONE = 3;

const NOTHING = new Set();

/**
 * Lets the operations Penny has booked on its own come into the list before the user's
 * eyes, one by one, instead of being there all of a sudden.
 *
 * It holds the new rows back for a moment and then gives them to the list, oldest first.
 * New is what was booked after the last one shown, which is kept between launches: most
 * are booked in the background, while the app is closed. Each comes once. With `holds`
 * off (a search, a list scrolled away, a form over it) and with reduced motion they are
 * simply there, and count as shown.
 *
 * @param {Object[]} operations - The rows of the list
 * @param {Object} options
 * @param {boolean} options.holds - Whether the user would see the rows come
 * @param {boolean} options.canPlay - Whether they are looking at the list right now
 * @param {boolean} options.searching - A search shows everything and settles nothing:
 *   what it does not match has not been shown
 * @param {(entries: Array<[string, Object]>) => void} options.onArrive - Takes the
 *   arrivals of the rows that are about to come, by operation id
 * @returns {Object[]} The rows to show now; `operations` itself when none is held back
 */
export default function useAutoBookedArrivals(operations, { holds, canPlay, searching, onArrive }) {
  // When the newest operation already shown was booked; null until it is read.
  const [shownUpTo, setShownUpTo] = useState(null);
  // Given to the list since then.
  const [given, setGiven] = useState(NOTHING);
  const lastGivenAtRef = useRef(0);

  const settle = useCallback((bookedAt) => {
    setShownUpTo(bookedAt);
    setGiven(NOTHING);
    setPreference(PREF_KEYS.LAST_SHOWN_AUTO_BOOKING, bookedAt).catch((error) => {
      console.warn('[useAutoBookedArrivals] Failed to remember the last operation shown:', error);
    });
  }, []);

  useEffect(() => {
    let isMounted = true;
    getPreference(PREF_KEYS.LAST_SHOWN_AUTO_BOOKING).then((value) => {
      if (!isMounted) return;
      // The first launch that keeps it: whatever is in the list is not news.
      if (value) setShownUpTo(value);
      else settle(new Date().toISOString());
    });
    return () => { isMounted = false; };
  }, [settle]);

  const fresh = useMemo(() => (
    shownUpTo === null || searching
      ? []
      : operations
        .filter(({ fromNotification, createdAt }) => fromNotification === 'automatic' && createdAt > shownUpTo)
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
  ), [operations, shownUpTo, searching]);

  const held = useMemo(() => {
    // A list of nothing but new rows is not held back: it would say it is empty.
    if (!holds || fresh.length === operations.length || isReduceMotionEnabled()) return [];
    return fresh.filter(({ id }) => !given.has(id));
  }, [holds, fresh, given, operations]);

  useEffect(() => {
    if (fresh.length > 0 && held.length === 0) settle(fresh[fresh.length - 1].createdAt);
  }, [fresh, held, settle]);

  useEffect(() => {
    if (held.length === 0 || !canPlay) return undefined;
    let timer;
    const give = () => {
      // The launch screen is still over the list, or the whole app is out of sight.
      if (isColdStartShowing() || AppState.currentState === 'background') {
        timer = setTimeout(give, FIRST_ROW_DELAY);
        return;
      }
      const isNext = given.size > 0;
      const rows = !isNext && held.length > MAX_ONE_BY_ONE ? held : held.slice(0, 1);
      lastGivenAtRef.current = Date.now();
      onArrive(rows.map(({ id }) => [String(id), createArrival('slide')]));
      setGiven(new Set([...given, ...rows.map(({ id }) => id)]));
    };
    const wait = given.size > 0
      ? Math.max(0, lastGivenAtRef.current + NEXT_ROW_DELAY - Date.now())
      : FIRST_ROW_DELAY;
    timer = setTimeout(give, wait);
    return () => clearTimeout(timer);
  }, [held, given, canPlay, onArrive]);

  return useMemo(() => {
    if (held.length === 0) return operations;
    const heldIds = new Set(held.map(({ id }) => id));
    return operations.filter(({ id }) => !heldIds.has(id));
  }, [operations, held]);
}
