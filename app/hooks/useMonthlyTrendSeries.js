import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { getEarliestTrendMonth, getMonthlyTotalsHistoryByCategories } from '../services/OperationsDB';
import * as Currency from '../services/currency';
import { getAllDescendants } from '../services/CategoriesDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';
import useLateSpinner from './useLateSpinner';

/**
 * Sentinel category id meaning "every category on this side of the ledger", not
 * a single category. Kept distinct from `null` (which means "no series at all",
 * used by the comparison series when it has been cleared).
 */
export const ALL_CATEGORIES = 'all';

// The window never gets shorter than a year, however new the ledger is: a
// three-bar chart says less about a spending habit than three bars and nine
// blanks do.
const MIN_MONTHS = 12;
// A guard against a nonsense date (a typo'd year, a bad import) turning into a
// chart with thousands of columns.
const MAX_MONTHS = 240;

const NOTHING = { monthlyData: [], key: null, series: null, currency: null };

/**
 * Every month from `startYearMonth` (or 12 months back, whichever is earlier)
 * through the current one.
 *
 * Computed per call (not memoized at mount) so the window follows a month
 * rollover during a long-lived session — the DB query recomputes its end from
 * "now" too, and the two must agree or the newest month's total maps to
 * nothing.
 */
export const buildMonthWindow = (startYearMonth, now = new Date()) => {
  const currentIndex = now.getFullYear() * 12 + now.getMonth();
  let startIndex = currentIndex - (MIN_MONTHS - 1);

  if (startYearMonth) {
    const [year, month] = startYearMonth.split('-').map(Number);
    if (Number.isFinite(year) && Number.isFinite(month)) {
      startIndex = Math.min(startIndex, year * 12 + (month - 1));
    }
  }
  startIndex = Math.max(startIndex, currentIndex - (MAX_MONTHS - 1));

  const months = [];
  for (let index = startIndex; index <= currentIndex; index++) {
    const year = Math.floor(index / 12);
    const month = index % 12; // 0-11
    months.push({
      yearMonth: `${year}-${String(month + 1).padStart(2, '0')}`,
      year,
      month,
    });
  }
  return months;
};

/**
 * Monthly totals for one trend series — one side of the ledger, optionally
 * narrowed to a category and everything under it.
 *
 * The month window is the ledger's whole history (at least a year) and is
 * deliberately the same for every series, so two of these hooks running side by
 * side produce arrays that line up index for index and can be compared month
 * against month.
 *
 * @param {string} selectedCurrency - Currency code
 * @param {string|null} selectedCategoryId - Category ID to total, or
 *   ALL_CATEGORIES for every category of `operationType`, or null for no series
 * @param {boolean} [convertAllCurrencies=false] - Convert other currencies into
 *   `selectedCurrency` instead of showing only same-currency operations
 * @param {'expense'|'income'} [operationType='expense'] - Side of the ledger
 */
const useMonthlyTrendSeries = (
  selectedCurrency,
  selectedCategoryId,
  convertAllCurrencies = false,
  operationType = 'expense',
) => {
  // The totals, with what they were loaded for (see useExpenseData).
  const [loaded, setLoaded] = useState(NOTHING);
  const { monthlyData } = loaded;
  const [fetching, setFetching] = useState(false);
  const wantedKey = `${selectedCurrency}|${selectedCategoryId}|${convertAllCurrencies}|${operationType}`;
  // Another category's bars never stand in for this one's: the card already names
  // the new series over them.
  const series = `${operationType}|${selectedCategoryId}`;
  const loading = useLateSpinner(fetching, loaded.series === series ? loaded.key : null, wantedKey);

  // Only the latest load may publish (see useExpenseData).
  const loadSeqRef = useRef(0);

  // Load monthly data for the series
  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    if (!selectedCurrency || !selectedCategoryId) {
      setLoaded(NOTHING);
      setFetching(false);
      return;
    }

    try {
      setFetching(true);

      // Get all descendant category IDs including the selected category itself.
      // `null` tells the DB layer to skip the category filter entirely, which
      // also picks up operations left uncategorised.
      let categoryIds = null;
      if (selectedCategoryId !== ALL_CATEGORIES) {
        const descendants = await getAllDescendants(selectedCategoryId);
        categoryIds = [selectedCategoryId, ...descendants.map(d => d.id)];
      }

      // The window is the ledger's own history, so the chart can be scrolled
      // back to the first operation instead of stopping a year ago.
      const earliestMonth = await getEarliestTrendMonth();
      const monthWindow = buildMonthWindow(earliestMonth);

      const totals = await getMonthlyTotalsHistoryByCategories(
        selectedCurrency,
        categoryIds,
        convertAllCurrencies,
        monthWindow[0].yearMonth,
        operationType,
      );

      // Create a map of yearMonth to total for easy lookup
      const totalsMap = new Map();
      totals.forEach(item => {
        totalsMap.set(item.yearMonth, item.total);
      });

      // Fill 0 for months with nothing on this side of the ledger.
      // totals arrive as Decimal-safe strings from the DB layer; convert to float here
      // since chart components need numeric values for bar height arithmetic.
      const windowData = monthWindow.map(monthInfo => ({
        yearMonth: monthInfo.yearMonth,
        year: monthInfo.year,
        month: monthInfo.month,
        total: parseFloat(totalsMap.get(monthInfo.yearMonth) || '0') || 0,
      }));

      if (seq === loadSeqRef.current) setLoaded({ monthlyData: windowData, key: wantedKey, series, currency: selectedCurrency });
    } catch (error) {
      console.error('Failed to load monthly trend series:', error);
      if (seq === loadSeqRef.current) setLoaded(NOTHING);
    } finally {
      if (seq === loadSeqRef.current) setFetching(false);
    }
  }, [selectedCurrency, selectedCategoryId, convertAllCurrencies, operationType, wantedKey, series]);

  // Total across the whole loaded window using Decimal-safe addition before the final float conversion
  const totalForWindow = useMemo(() => {
    const total = monthlyData.reduce(
      (sum, item) => Currency.add(sum, String(item.total || '0')),
      '0',
    );
    return parseFloat(total) || 0;
  }, [monthlyData]);

  // Reload on an operation change, but only while the Graphs tab is on screen.
  // TrendsCard mounts two of these, each doing a descendant walk and a totals
  // pass over the whole history.
  // RELOAD_ALL covers operations written past the form (see useExpenseData).
  useTabFocusedEvent('Graphs', [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], loadData);

  // Load data when dependencies change
  useEffect(() => {
    loadData();
  }, [loadData]);

  return {
    monthlyData,
    loading,
    currency: loaded.currency ?? selectedCurrency,
    totalForWindow,
    loadData,
  };
};

export default useMonthlyTrendSeries;
