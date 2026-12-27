import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getIncomeByCategoryAndCurrency, getSpendingByCategoryAndCurrency } from '../services/OperationsDB';
import { EVENTS } from '../services/eventEmitter';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';
import { changeText, comparedPeriodLabel, comparisonRanges, totalForCategory } from '../utils/periodComparison';
import { todayLocalDate } from '../utils/dateUtils';

const rowsFor = (type, currency, { start, end }, convertAll) => (
  type === 'income'
    ? getIncomeByCategoryAndCurrency(currency, start, end, convertAll)
    : getSpendingByCategoryAndCurrency(currency, start, end, null, convertAll)
);

/**
 * How the period on the Graphs screen compares with the one before it, for the
 * middle of the donut.
 *
 * It has figures of its own rather than the chart's: a running month is compared
 * up to today, while the chart also counts the operations dated later.
 *
 * @param {Object} options
 * @param {'expense'|'income'} options.type
 * @param {number} options.year
 * @param {number|null} options.month - 0-based, null for the whole year
 * @param {string} options.currency
 * @param {string} options.categoryId - The drilled-into category, or 'all'
 * @param {Array} options.categories
 * @param {boolean} options.convertAll
 * @param {boolean} options.enabled - Whether the donut is open: nothing is read before
 * @param {string} [options.language]
 * @returns {{ change: string, period: string }|null}
 */
const usePeriodComparison = ({
  type, year, month, currency, categoryId, categories, convertAll, enabled, language,
}) => {
  const [loaded, setLoaded] = useState(null);
  const today = todayLocalDate();
  const wantedKey = `${year}|${month}|${currency}|${convertAll}|${today}`;
  // Only the latest load may publish (see useExpenseData).
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (!enabled || !currency) return;
    const ranges = comparisonRanges(year, month, new Date(`${today}T00:00:00`));
    if (!ranges) {
      setLoaded(null);
      return;
    }
    try {
      const [current, previous] = await Promise.all([
        rowsFor(type, currency, ranges.current, convertAll),
        rowsFor(type, currency, ranges.previous, convertAll),
      ]);
      if (seq === loadSeqRef.current) setLoaded({ key: wantedKey, ranges, current, previous });
    } catch (error) {
      // The donut does without it.
      console.error('Failed to load the previous period:', error);
      if (seq === loadSeqRef.current) setLoaded(null);
    }
  }, [type, year, month, currency, convertAll, enabled, today, wantedKey]);

  useEffect(() => { load(); }, [load]);
  useTabFocusedEvent('Graphs', [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], load);

  return useMemo(() => {
    if (!loaded || loaded.key !== wantedKey) return null;
    const change = changeText(
      totalForCategory(loaded.current ?? [], categoryId, categories),
      totalForCategory(loaded.previous ?? [], categoryId, categories),
    );
    if (change === null) return null;
    return { change, period: comparedPeriodLabel(loaded.ranges, month === null, language) };
  }, [loaded, wantedKey, categoryId, categories, month, language]);
};

export default usePeriodComparison;
