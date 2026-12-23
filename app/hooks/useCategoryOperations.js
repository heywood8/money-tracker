import { useState, useCallback, useEffect, useRef } from 'react';
import { getOperationsByCategoryAndCurrency } from '../services/OperationsDB';
import { formatDate } from '../services/BalanceHistoryDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';

/**
 * Load the individual operations of a single (leaf) category for the Graphs
 * pie-chart drill-down. When `categoryId` is null (no leaf selected) the hook
 * stays idle and returns an empty list without querying the DB. Reloads on
 * period / currency / category change and on OPERATION_CHANGED.
 *
 * @param {number} selectedYear
 * @param {number|null} selectedMonth - null means full-year
 * @param {string} selectedCurrency
 * @param {string|null} categoryId - leaf category id, or null when inactive
 * @param {string} [type] - 'expense' | 'income'
 * @param {boolean} [convertAllCurrencies] - include foreign-currency operations,
 *   converted to selectedCurrency (each op carries accountCurrency + convertedAmount)
 */
const useCategoryOperations = (selectedYear, selectedMonth, selectedCurrency, categoryId, type, convertAllCurrencies = false) => {
  const [operations, setOperations] = useState([]);
  const [loadingOperations, setLoadingOperations] = useState(false);

  // Only the latest load may publish (see useExpenseData).
  const loadSeqRef = useRef(0);

  const loadOperations = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (!selectedCurrency || !categoryId) {
      setOperations([]);
      setLoadingOperations(false);
      return;
    }

    try {
      setLoadingOperations(true);

      let startDate, endDate;
      if (selectedMonth === null) {
        startDate = new Date(selectedYear, 0, 1);
        endDate = new Date(selectedYear, 11, 31, 23, 59, 59);
      } else {
        startDate = new Date(selectedYear, selectedMonth, 1);
        endDate = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59);
      }

      const ops = await getOperationsByCategoryAndCurrency(
        categoryId,
        selectedCurrency,
        formatDate(startDate),
        formatDate(endDate),
        type,
        convertAllCurrencies,
      );

      if (seq === loadSeqRef.current) setOperations(ops);
    } catch (error) {
      console.error('Failed to load category operations:', error);
      if (seq === loadSeqRef.current) setOperations([]);
    } finally {
      if (seq === loadSeqRef.current) setLoadingOperations(false);
    }
  }, [selectedYear, selectedMonth, selectedCurrency, categoryId, type, convertAllCurrencies]);

  useEffect(() => {
    loadOperations();
  }, [loadOperations]);

  // Only while the Graphs tab is on screen. GraphsScreen mounts two of these
  // (the expense and income drill-downs), so a save paid for both.
  // RELOAD_ALL covers operations written past the form (see useExpenseData).
  useTabFocusedEvent('Graphs', [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], loadOperations);

  return {
    operations,
    loadingOperations,
  };
};

export default useCategoryOperations;
