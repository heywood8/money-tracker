import { useCallback, useEffect, useState } from 'react';
import { getNumberPreference, setPreference, PREF_KEYS } from '../services/PreferencesDB';
import { getRecordedYears } from '../services/YearReviewDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { isWorthOffering, offeredYear } from '../utils/yearReview';
import useOnForeground from './useOnForeground';

const findOffer = async () => {
  const year = offeredYear();
  if (year === null) return null;
  if (await getNumberPreference(PREF_KEYS.YEAR_REVIEW_DISMISSED) === year) return null;
  return isWorthOffering(year, await getRecordedYears()) ? year : null;
};

/**
 * The year the Operations tab offers to look back on: from 26 December to 10
 * January, until the user hides it, unless there is too little to look back on
 * (`isWorthOffering`). Hiding is remembered per year, so the next December offers
 * again. Out of season it reads nothing from the database.
 *
 * @returns {{year: number|null, dismiss: function}}
 */
export default function useYearReviewOffer() {
  const [year, setYear] = useState(null);

  const refresh = useCallback(() => {
    findOffer()
      .then(setYear)
      .catch((error) => console.error('[useYearReviewOffer] Failed to look for a year to offer:', error));
  }, []);

  useEffect(() => {
    refresh();
    const unsubscribes = [EVENTS.RELOAD_ALL, EVENTS.DATABASE_RESET].map((event) => appEvents.on(event, refresh));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [refresh]);
  // The app may be opened on the 25th and come back on the 26th.
  useOnForeground(refresh);

  const dismiss = useCallback(() => {
    setYear(null);
    setPreference(PREF_KEYS.YEAR_REVIEW_DISMISSED, String(year)).catch(() => {});
  }, [year]);

  return { year, dismiss };
}
