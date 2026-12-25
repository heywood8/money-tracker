import { useCallback, useEffect, useRef, useState } from 'react';
import { useCategories } from '../contexts/CategoriesContext';
import { getRecordedYears, loadYearReviews } from '../services/YearReviewDB';

const EMPTY = { scope: null, status: 'loading', reviews: new Map() };

/**
 * The reviews of one year, or of every year with records.
 *
 * @param {Object} options
 * @param {number|null} options.year - null for all of them
 * @param {string} options.currency - what the sums are counted in
 * @returns {{status: 'loading'|'ready'|'failed', reviews: Map<number, Object>,
 *   unconverted: string[], reload: function}} the last figures stay while newer
 *   ones are read
 */
export default function useYearReviews({ year, currency }) {
  const { categories } = useCategories();
  const [result, setResult] = useState(EMPTY);
  // What was asked for. An answer to another question is not "ready" for this one:
  // one year's figures must not pass for the album of all of them.
  const scope = `${year ?? 'all'}:${currency}`;
  // Only the latest read may publish: stepping through the years starts several.
  const readRef = useRef(0);

  const reload = useCallback(async () => {
    readRef.current += 1;
    const read = readRef.current;
    if (!currency) return;
    setResult((current) => (current.status === 'failed' ? { ...current, status: 'loading' } : current));
    try {
      const years = year === null ? (await getRecordedYears()).map((entry) => entry.year) : [year];
      const reviews = await loadYearReviews(years, currency, categories);
      if (read === readRef.current) setResult({ scope, status: 'ready', reviews });
    } catch (error) {
      console.error('[useYearReviews] Failed to read the year in review:', error);
      if (read === readRef.current) setResult((current) => ({ ...current, scope, status: 'failed' }));
    }
  }, [scope, year, currency, categories]);

  useEffect(() => {
    reload();
    return () => { readRef.current += 1; };
  }, [reload]);

  return { ...result, status: result.scope === scope ? result.status : 'loading', reload };
}
