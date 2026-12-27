import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { getIncomeByCategoryAndCurrency } from '../services/OperationsDB';
import { formatDate } from '../services/BalanceHistoryDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';
import useLateSpinner from './useLateSpinner';
import * as Currency from '../services/currency';
import { seriesColorForSlot } from '../styles/chartPalette';
import { getCategoryColorSlot } from '../utils/categoryUtils';
import { foldSliceTail, separateSliceColors } from '../utils/chartSlices';

/**
 * Custom hook for loading and managing income data for GraphsScreen.
 * DB is queried once per period/currency change. Category switches
 * re-aggregate the cached raw data synchronously (no DB hit).
 */
const useIncomeData = (selectedYear, selectedMonth, selectedCurrency, selectedIncomeCategory, categories, colors, t, convertAllCurrencies = false) => {
  // The rows, with what they were loaded for: until another selection's rows land,
  // these stay on screen and must keep their own currency.
  const [loaded, setLoaded] = useState(null);
  const rawIncome = loaded?.rows ?? null;
  const [fetching, setFetching] = useState(false);
  const wantedKey = `${selectedYear}|${selectedMonth}|${selectedCurrency}|${convertAllCurrencies}`;
  const loadingIncome = useLateSpinner(fetching, loaded?.key ?? null, wantedKey);

  // Only the latest load may publish (see useExpenseData).
  const loadSeqRef = useRef(0);

  const loadIncomeData = useCallback(async () => {
    if (!selectedCurrency) return;
    const seq = ++loadSeqRef.current;

    try {
      setFetching(true);

      let startDate, endDate;
      if (selectedMonth === null) {
        startDate = new Date(selectedYear, 0, 1);
        endDate = new Date(selectedYear, 11, 31, 23, 59, 59);
      } else {
        startDate = new Date(selectedYear, selectedMonth, 1);
        endDate = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59);
      }

      const income = await getIncomeByCategoryAndCurrency(
        selectedCurrency,
        formatDate(startDate),
        formatDate(endDate),
        convertAllCurrencies,
      );

      if (seq === loadSeqRef.current) setLoaded({ rows: income, key: wantedKey, currency: selectedCurrency });
    } catch (error) {
      console.error('Failed to load income data:', error);
    } finally {
      if (seq === loadSeqRef.current) setFetching(false);
    }
  }, [selectedYear, selectedMonth, selectedCurrency, convertAllCurrencies, wantedKey]);

  // Aggregate cached raw income for the current category — no DB hit
  const incomeChartData = useMemo(() => {
    if (!rawIncome || !selectedCurrency) return [];

    const categoryMap = new Map();
    categories.forEach(cat => categoryMap.set(cat.id, cat));

    const getRootParent = (categoryId) => {
      let current = categoryMap.get(categoryId);
      if (!current) return null;
      while (current.parentId) {
        current = categoryMap.get(current.parentId);
        if (!current) return null;
      }
      return current;
    };

    const aggregatedIncome = {};

    if (selectedIncomeCategory === 'all') {
      rawIncome.forEach(item => {
        const rootParent = getRootParent(item.category_id);
        if (rootParent) {
          const rootId = rootParent.id;
          if (!aggregatedIncome[rootId]) {
            aggregatedIncome[rootId] = { category: rootParent, total: '0' };
          }
          aggregatedIncome[rootId].total = Currency.add(aggregatedIncome[rootId].total, item.total);
        }
      });
    } else {
      rawIncome.forEach(item => {
        const category = categoryMap.get(item.category_id);
        if (!category) return;

        // Income recorded directly on the selected category itself must not be
        // dropped — without its own bucket the drill-down total shrinks below the
        // parent's slice in the "all" view.
        if (category.id === selectedIncomeCategory) {
          if (!aggregatedIncome[category.id]) {
            aggregatedIncome[category.id] = { category, total: '0' };
          }
          aggregatedIncome[category.id].total = Currency.add(aggregatedIncome[category.id].total, item.total);
        } else if (category.parentId === selectedIncomeCategory) {
          if (!aggregatedIncome[category.id]) {
            aggregatedIncome[category.id] = { category, total: '0' };
          }
          aggregatedIncome[category.id].total = Currency.add(aggregatedIncome[category.id].total, item.total);
        } else {
          let current = category;
          while (current.parentId) {
            const parent = categoryMap.get(current.parentId);
            if (!parent) break;
            if (parent.id === selectedIncomeCategory) {
              if (!aggregatedIncome[current.id]) {
                aggregatedIncome[current.id] = { category: current, total: '0' };
              }
              aggregatedIncome[current.id].total = Currency.add(aggregatedIncome[current.id].total, item.total);
              break;
            }
            current = parent;
          }
        }
      });
    }

    // See useExpenseData: the slot belongs to the category, so switching months
    // never repaints a series the reader has already learned.
    const data = Object.values(aggregatedIncome).map((item) => {
      const hasChildren = categories.some(cat => cat.parentId === item.category.id);
      const slot = getCategoryColorSlot(item.category, categories);
      return {
        name: item.category.name,
        amount: parseFloat(item.total),
        color: seriesColorForSlot(slot, colors),
        order: slot,
        legendFontColor: colors.text,
        legendFontSize: 13,
        icon: item.category.icon || null,
        categoryId: item.category.id,
        hasChildren,
      };
    });

    data.sort((a, b) => b.amount - a.amount);

    return separateSliceColors(foldSliceTail(data, colors, t('other_categories')), colors);
  }, [rawIncome, selectedIncomeCategory, categories, colors, t, selectedCurrency]);

  const totalIncome = useMemo(
    () => parseFloat(incomeChartData.reduce((sum, item) => Currency.add(sum, item.amount), '0')),
    [incomeChartData],
  );

  // Only while the Graphs tab is on screen; deferred to the next visit otherwise.
  // RELOAD_ALL covers operations written past the form (see useExpenseData).
  useTabFocusedEvent('Graphs', [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], loadIncomeData);

  return {
    incomeChartData,
    loadingIncome,
    loadIncomeData,
    currency: loaded?.currency ?? selectedCurrency,
    totalIncome,
  };
};

export default useIncomeData;
