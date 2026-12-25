import { useEffect, useState } from 'react';

/**
 * How long a load may run before a spinner takes the place of what is on screen.
 * Local reads finish well inside it, so in practice only a load waiting on an
 * exchange rate from the network gets one.
 */
export const SPINNER_DELAY = 300;

/**
 * Whether a load should show a spinner, given what is already on screen.
 *
 * Swapping a chart for a spinner and back costs two layouts and a chart rebuilt
 * from nothing, for a wait of a few frames. So:
 * - nothing on screen yet: a spinner at once;
 * - a refresh of what is on screen: never one, the new figures replace the old;
 * - another selection (month, currency, account): what was there stays, and a
 *   spinner takes over only when the wait is long enough to mislead.
 *
 * @param {boolean} loading - a load is in flight
 * @param {string|null} shownKey - what the figures on screen were loaded for,
 *   null when there are none
 * @param {string} wantedKey - what the running load is for
 */
const useLateSpinner = (loading, shownKey, wantedKey) => {
  const waiting = loading && shownKey !== wantedKey;
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setLate(true), SPINNER_DELAY);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [waiting]);

  return waiting && (late || shownKey === null);
};

export default useLateSpinner;
