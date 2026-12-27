import { useEffect, useRef, useState } from 'react';
import { loadUsualSpending } from '../services/BudgetSuggestions';

/**
 * What the target of a budget being edited usually costs in a month.
 *
 * While another target or currency is loading, the previous figures stay with
 * `isLoading`, so that the form can keep their place without showing them.
 *
 * @param {Object} params
 * @param {boolean} params.enabled - Off for a line that tracks no spending
 * @param {Array<string>} params.categoryIds
 * @param {Array<string|number>} params.sourceAccountIds
 * @param {string} params.currency - The budget's
 * @param {?string} params.month - YYYY-MM the budget is for
 * @param {boolean} params.convertAll - The screen's multi-currency toggle
 * @returns {{ usual: ?Object, isLoading: boolean }} `usual` as in usualSpending
 */
const useUsualSpending = ({ enabled, categoryIds, sourceAccountIds, currency, month, convertAll }) => {
  const [loaded, setLoaded] = useState({ key: null, usual: null });
  const tracksSomething = categoryIds.length > 0 || sourceAccountIds.length > 0;
  const key = enabled && tracksSomething && currency && month
    ? JSON.stringify([categoryIds, sourceAccountIds, currency, month, convertAll])
    : null;

  // Read by the effect, which runs on the key they are made of.
  const paramsRef = useRef(null);
  paramsRef.current = { categoryIds, sourceAccountIds, currency, month, convertAll };

  useEffect(() => {
    if (key === null) {
      setLoaded({ key: null, usual: null });
      return undefined;
    }
    let cancelled = false;
    loadUsualSpending(paramsRef.current)
      .catch((error) => {
        // The form does without it.
        console.error('Failed to load the usual spending:', error);
        return null;
      })
      .then((usual) => { if (!cancelled) setLoaded({ key, usual }); });
    return () => { cancelled = true; };
  }, [key]);

  return { usual: key === null ? null : loaded.usual, isLoading: loaded.key !== key };
};

export default useUsualSpending;
