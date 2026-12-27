import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { getSpendingByCategoryAndCurrency } from '../services/OperationsDB';
import { formatDate } from '../services/BalanceHistoryDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';
import useLateSpinner from './useLateSpinner';
import * as Currency from '../services/currency';
import { adjustmentSliceColor, seriesColorForSlot } from '../styles/chartPalette';
import { getCategoryColorSlot } from '../utils/categoryUtils';
import { ADJUSTMENTS_ORDER, foldSliceTail, separateSliceColors } from '../utils/chartSlices';

/**
 * Custom hook for loading and managing expense data for GraphsScreen.
 * DB is queried once per period/currency/account change. Category switches
 * re-aggregate the cached raw data synchronously (no DB hit).
 */
const useExpenseData = (selectedYear, selectedMonth, selectedCurrency, selectedCategory, categories, colors, t, convertAllCurrencies = false) => {
  // The rows, with what they were loaded for: until another selection's rows land,
  // these stay on screen and must keep their own currency.
  const [loaded, setLoaded] = useState(null);
  const rawSpending = loaded?.rows ?? null;
  const [fetching, setFetching] = useState(false);
  const wantedKey = `${selectedYear}|${selectedMonth}|${selectedCurrency}|${convertAllCurrencies}`;
  const loading = useLateSpinner(fetching, loaded?.key ?? null, wantedKey);
  // Only the latest load may publish: reloads can overlap, and an older read that
  // finishes last would put stale figures back.
  const loadSeqRef = useRef(0);

  const loadExpenseData = useCallback(async () => {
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

      const spending = await getSpendingByCategoryAndCurrency(
        selectedCurrency,
        formatDate(startDate),
        formatDate(endDate),
        null,
        convertAllCurrencies,
      );

      if (seq === loadSeqRef.current) setLoaded({ rows: spending, key: wantedKey, currency: selectedCurrency });
    } catch (error) {
      console.error('Failed to load expense data:', error);
    } finally {
      if (seq === loadSeqRef.current) setFetching(false);
    }
  }, [selectedYear, selectedMonth, selectedCurrency, convertAllCurrencies, wantedKey]);

  // Aggregate cached raw spending for the current category — no DB hit
  const chartData = useMemo(() => {
    if (!rawSpending || !selectedCurrency) return [];

    const categoryMap = new Map();
    categories.forEach(cat => categoryMap.set(cat.id, cat));

    const shadowCategoryIds = new Set(
      categories.filter(cat => cat.isShadow).map(cat => cat.id),
    );

    const getRootParent = (categoryId) => {
      let current = categoryMap.get(categoryId);
      if (!current) return null;
      while (current.parentId) {
        current = categoryMap.get(current.parentId);
        if (!current) return null;
      }
      return current;
    };

    const regularSpending = [];
    let shadowCategoryTotal = '0';

    rawSpending.forEach(item => {
      if (shadowCategoryIds.has(item.category_id)) {
        shadowCategoryTotal = Currency.add(shadowCategoryTotal, item.total);
      } else {
        regularSpending.push(item);
      }
    });

    const aggregatedSpending = {};

    if (selectedCategory === 'all') {
      regularSpending.forEach(item => {
        const rootParent = getRootParent(item.category_id);
        if (rootParent) {
          const rootId = rootParent.id;
          if (!aggregatedSpending[rootId]) {
            aggregatedSpending[rootId] = { category: rootParent, total: '0' };
          }
          aggregatedSpending[rootId].total = Currency.add(aggregatedSpending[rootId].total, item.total);
        }
      });
    } else {
      regularSpending.forEach(item => {
        const category = categoryMap.get(item.category_id);
        if (!category) return;

        // Spending recorded directly on the selected category itself must not be
        // dropped — without its own bucket the drill-down total shrinks below the
        // parent's slice in the "all" view.
        if (category.id === selectedCategory) {
          if (!aggregatedSpending[category.id]) {
            aggregatedSpending[category.id] = { category, total: '0' };
          }
          aggregatedSpending[category.id].total = Currency.add(aggregatedSpending[category.id].total, item.total);
        } else if (category.parentId === selectedCategory) {
          if (!aggregatedSpending[category.id]) {
            aggregatedSpending[category.id] = { category, total: '0' };
          }
          aggregatedSpending[category.id].total = Currency.add(aggregatedSpending[category.id].total, item.total);
        } else {
          let current = category;
          while (current.parentId) {
            const parent = categoryMap.get(current.parentId);
            if (!parent) break;
            if (parent.id === selectedCategory) {
              if (!aggregatedSpending[current.id]) {
                aggregatedSpending[current.id] = { category: current, total: '0' };
              }
              aggregatedSpending[current.id].total = Currency.add(aggregatedSpending[current.id].total, item.total);
              break;
            }
            current = parent;
          }
        }
      });
    }

    // Colour comes from the category's own palette slot, never from its position
    // in this result set: the set changes with the period, so an index-based
    // colour would repaint every category whenever the month changed.
    const data = Object.values(aggregatedSpending).map((item) => {
      const hasChildren = categories.some(cat => cat.parentId === item.category.id);
      const slot = getCategoryColorSlot(item.category, categories);
      return {
        name: item.category.name,
        amount: parseFloat(item.total),
        color: seriesColorForSlot(slot, colors),
        // Its place on the ring, the same in every month (see DonutChart).
        order: slot,
        legendFontColor: colors.text,
        legendFontSize: 13,
        icon: item.category.icon || null,
        categoryId: item.category.id,
        hasChildren,
      };
    });

    if (parseFloat(shadowCategoryTotal) > 0 && selectedCategory === 'all') {
      data.push({
        name: t('balance_adjustments'),
        amount: parseFloat(shadowCategoryTotal),
        // Neutral, not a categorical slot: adjustments are bookkeeping, not one
        // more spending category competing for identity.
        color: adjustmentSliceColor(colors),
        order: ADJUSTMENTS_ORDER,
        legendFontColor: colors.text,
        legendFontSize: 13,
        icon: null,
      });
    }

    data.sort((a, b) => b.amount - a.amount);

    return separateSliceColors(foldSliceTail(data, colors, t('other_categories')), colors);
  }, [rawSpending, selectedCategory, categories, colors, t, selectedCurrency]);

  const totalExpenses = useMemo(
    () => parseFloat(chartData.reduce((sum, item) => Currency.add(sum, item.amount), '0')),
    [chartData],
  );

  // Only while the Graphs tab is on screen; deferred to the next visit otherwise.
  // RELOAD_ALL is how operations written past the form arrive: the demo data of a
  // first launch, an import, a bank notification booked on its own.
  useTabFocusedEvent('Graphs', [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], loadExpenseData);

  return {
    chartData,
    loading,
    loadExpenseData,
    currency: loaded?.currency ?? selectedCurrency,
    totalExpenses,
  };
};

export default useExpenseData;
