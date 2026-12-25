import { useEffect, useState } from 'react';
import { loadBudgetSuggestions } from '../services/BudgetSuggestions';

/**
 * The budgets worth adjusting for a month, or null: while loading, when there are
 * none, and when `targetMonth` is null (nothing to offer now).
 *
 * @param {?string} targetMonth - YYYY-MM
 * @param {Object} options
 * @param {string} options.currency - The currency the screen is read in
 * @param {boolean} options.convertAll
 * @param {*} options.refreshKey - Anything that changes when spending or budgets do
 * @returns {?Object} See loadBudgetSuggestions
 */
export default function useBudgetSuggestions(targetMonth, { currency, convertAll, refreshKey }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!targetMonth || !currency) {
      setData(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      let loaded = null;
      try {
        loaded = await loadBudgetSuggestions({ targetMonth, currency, convertAll });
      } catch (error) {
        // Advice is optional: without it the screen is what it was before.
        console.warn('Failed to load budget suggestions:', error);
      }
      if (!cancelled) setData(loaded?.suggestions.length > 0 ? loaded : null);
    })();
    return () => { cancelled = true; };
  }, [targetMonth, currency, convertAll, refreshKey]);

  // The answer for another month is not this month's answer.
  return data?.targetMonth === targetMonth ? data : null;
}
