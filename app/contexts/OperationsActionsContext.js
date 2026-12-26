/* global __DEV__ */
import React, { createContext, useContext, useCallback, useMemo, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import * as OperationsDB from '../services/OperationsDB';
import * as Currency from '../services/currency';
import { useAccountsActions } from './AccountsActionsContext';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useDialog } from './DialogContext';
import { useLocalization } from './LocalizationContext';
import { useOperationsData } from './OperationsDataContext';
import { formatDate as formatLocalDate } from '../services/BalanceHistoryDB';

// Bounds for a date range that should reach every operation from its start on,
// future-dated ones included, or up to its end (dates are YYYY-MM-DD strings).
const EARLIEST_DATE = '0000-01-01';
const LATEST_DATE = '9999-12-31';

// How many rows of history a page brings. A hard fling covers a hundred a second, so
// a page of one week was gone before the next could be read.
const HISTORY_PAGE_ROWS = 150;

// How many of the newest rows a background reload leaves in a list that is at its
// top: well past the first screens, so that nothing on them moves.
const ROWS_KEPT_AT_TOP = 100;

// The first day of what `getOperationsByWeekOffset(0)` returns.
const currentWeekStart = () => {
  const day = new Date();
  day.setDate(day.getDate() - 6);
  return formatLocalDate(day);
};

/**
 * OperationsActionsContext provides stable action functions for operations.
 * Split from OperationsContext to reduce unnecessary re-renders.
 *
 * This context contains stable functions that never change between renders.
 * For data state, use OperationsDataContext.
 *
 * DEPENDENCY: This context depends on AccountsActionsContext and OperationsDataContext.
 * Provider nesting in App.js: AccountsActionsProvider > OperationsDataProvider > OperationsActionsProvider
 */
const OperationsActionsContext = createContext();

export const useOperationsActions = () => {
  const context = useContext(OperationsActionsContext);
  if (!context) {
    throw new Error('useOperationsActions must be used within an OperationsActionsProvider');
  }
  return context;
};

// Re-export the OperationsDataContext hook for testing convenience
export { useOperationsData } from './OperationsDataContext';

export const OperationsActionsProvider = ({ children }) => {
  const { showDialog } = useDialog();
  const { t } = useLocalization();
  const { reloadAccounts } = useAccountsActions();
  const {
    operations,
    activeFilters,
    searchState,
    _setOperations,
    _setLoading,
    _setDataLoaded,
    _setSaveError,
    _setOldestLoadedDate,
    _setNewestLoadedDate,
    _setHasMoreOperations,
    _setHasNewerOperations,
    _setLoadingMore,
    _setLoadingNewer,
    _setFiltersActive,
    _setResultsFilters,
    _setSearchState,
    _setSearchText,
    _updateSearchFilters,
    _clearAllSearch,
    _hasActiveFilters,
    _oldestLoadedDate,
    _newestLoadedDate,
    loadingMore,
    hasMoreOperations,
    loadingNewer,
    hasNewerOperations,
    searchTypes,
    searchCategoryIds,
    expandedCategoryIds,
    expandCategoryFilterIds,
  } = useOperationsData();

  // Request ID counter to handle race conditions in loadInitialOperations
  const loadRequestIdRef = useRef(0);

  // The newest of those requests that has finished, and the jump to a date still
  // under way, if any: { requestId, date, filters }.
  const settledRequestIdRef = useRef(0);
  const jumpRef = useRef(null);
  const jumpToDateRef = useRef(null);
  // How far back the list goes once history has been paged in or a date jumped to:
  // { filters, from }, null for the current week. A refresh reads all of it again;
  // the week alone would take the rows the user is looking at out from under them.
  const loadedWindowRef = useRef(null);
  const listAtTopRef = useRef(false);
  // Whose end the loading indicator waits for. A load that overtakes that one takes
  // it over, however quiet it is itself: the list is not ready until it lands.
  const loadingOwnerRef = useRef(null);
  const claimLoading = useCallback((requestId, showLoading) => {
    if (!showLoading && loadingOwnerRef.current === null) return;
    loadingOwnerRef.current = requestId;
    _setLoading(true);
  }, [_setLoading]);
  const releaseLoading = useCallback((requestId) => {
    if (loadingOwnerRef.current !== requestId) return;
    loadingOwnerRef.current = null;
    _setLoading(false);
  }, [_setLoading]);
  // Ref so loadInitialOperations can read latest filters without depending on them
  // (prevents the function from changing on every filter edit, which would re-trigger the
  // mount effect and show a loading spinner on every keystroke or filter tap)
  const activeFiltersRef = useRef(activeFilters);
  useEffect(() => {
    activeFiltersRef.current = activeFilters;
  }, [activeFilters]);

  // Matches the query can only be resolved for in JavaScript: operation types by
  // their localized label, and categories by an ancestor's name at any depth.
  // Both are computed in OperationsDataContext (it owns the search state, the
  // translations and the category tree) and merged into the filters only where
  // they are handed to SQL — see `withLocalMatches` below. Kept out of
  // `activeFilters` itself because that object is persisted verbatim.
  const searchTypesRef = useRef(searchTypes);
  const searchCategoryIdsRef = useRef(searchCategoryIds);
  const expandCategoryFilterIdsRef = useRef(expandCategoryFilterIds);
  useEffect(() => {
    searchTypesRef.current = searchTypes;
    searchCategoryIdsRef.current = searchCategoryIds;
    expandCategoryFilterIdsRef.current = expandCategoryFilterIds;
  }, [searchTypes, searchCategoryIds, expandCategoryFilterIds]);

  // Add those matches to a filter object on its way to the database. SQL cannot
  // fold a translated type label, and it reaches only one level up the category
  // tree; the in-memory pass in OperationsDataContext can narrow the rows SQL
  // returned but never add to them, so without this a search for "transfer" /
  // "перевод", or for a grandparent folder's name, would come back empty.
  //
  // The category FILTER gets the same treatment: a picked folder is sent as the
  // folder plus all its descendants. Only the copy handed to SQL is expanded;
  // the user's own `categoryIds` stay as picked.
  const withLocalMatches = useCallback((filters) => {
    const types = searchTypesRef.current;
    const categoryIds = searchCategoryIdsRef.current;
    const hasTypes = types && types.length > 0;
    const hasCategories = categoryIds && categoryIds.length > 0;
    const expanded = filters.categoryIds && filters.categoryIds.length > 0
      ? expandCategoryFilterIdsRef.current(filters.categoryIds)
      : null;
    if (!hasTypes && !hasCategories && !expanded) return filters;
    return {
      ...filters,
      ...(expanded ? { categoryIds: expanded } : {}),
      ...(hasTypes || hasCategories ? { searchTypes: types, searchCategoryIds: categoryIds } : {}),
    };
  }, []);

  // Refs mirroring the churning data/pagination state. Reading these inside the
  // callbacks (instead of closing over the values directly) lets the callbacks drop
  // those deps and stay referentially stable, so the context value object below does
  // not churn on every data/pagination change — the whole point of the data/actions
  // split. This no-deps effect runs after every commit, so ref.current always reflects
  // the latest committed state; callbacks read the fresh value at call time.
  const operationsRef = useRef(operations);
  const oldestLoadedDateRef = useRef(_oldestLoadedDate);
  const newestLoadedDateRef = useRef(_newestLoadedDate);
  const hasMoreOperationsRef = useRef(hasMoreOperations);
  const loadingMoreRef = useRef(loadingMore);
  const hasNewerOperationsRef = useRef(hasNewerOperations);
  const loadingNewerRef = useRef(loadingNewer);
  useEffect(() => {
    operationsRef.current = operations;
    oldestLoadedDateRef.current = _oldestLoadedDate;
    newestLoadedDateRef.current = _newestLoadedDate;
    hasMoreOperationsRef.current = hasMoreOperations;
    loadingMoreRef.current = loadingMore;
    hasNewerOperationsRef.current = hasNewerOperations;
    loadingNewerRef.current = loadingNewer;
  });

  // The date a refresh has to read from for the list to stay as it is on the screen,
  // null when the current week is enough. At the top only the first rows count: a
  // jump to a date years back would otherwise have every later reload read them all.
  const windowToKeep = useCallback((filters) => {
    const loaded = loadedWindowRef.current;
    if (loaded?.filters !== filters) return null;
    const lastKept = listAtTopRef.current ? operationsRef.current[ROWS_KEPT_AT_TOP - 1]?.date : null;
    const from = lastKept > loaded.from ? lastKept : loaded.from;
    return from < currentWeekStart() ? from : null;
  }, []);

  // Load initial week of operations, or with `keepWindow` everything the list already
  // reaches back to, provided it was loaded for the same filters.
  const runInitialLoad = useCallback(async (filters, showLoading = true, keepWindow = false) => {
    const effectiveFilters = filters ?? activeFiltersRef.current;
    if (__DEV__) console.debug('[OperationsActionsContext] loadInitialOperations called, requestId:', loadRequestIdRef.current + 1);
    // Increment request ID to track this specific call
    const requestId = ++loadRequestIdRef.current;

    try {
      claimLoading(requestId, showLoading);
      const isFiltered = _hasActiveFilters(effectiveFilters);
      const hasTextSearch = effectiveFilters.searchText && effectiveFilters.searchText.trim();

      let keptFrom = null;
      let operationsData;
      let allDatesLoaded = false;

      if (hasTextSearch || isFiltered) {
        // Text search and every other filter are answered in SQL, over the
        // whole ledger. This used to be served from an in-memory copy of the
        // entire operations table, pre-warmed at idle on every launch — memory
        // and GC proportional to ledger size, for a query SQLite already
        // answers with the same Cyrillic folding.
        operationsData = await OperationsDB.getFilteredOperationsAllDates(withLocalMatches(effectiveFilters));
        allDatesLoaded = true;
      } else {
        let isShort;
        do {
          keptFrom = keepWindow ? windowToKeep(effectiveFilters) : null;
          operationsData = keptFrom
            ? await OperationsDB.getOperationsByDateRange(keptFrom, LATEST_DATE)
            : await OperationsDB.getOperationsByWeekOffset(0);
          // The list may have left its top while this was read, and need more of it.
          const neededFrom = keepWindow && requestId === loadRequestIdRef.current
            ? windowToKeep(effectiveFilters)
            : null;
          isShort = neededFrom !== null && (keptFrom === null || neededFrom < keptFrom);
        } while (isShort);
        // An empty current week says nothing about the ledger: it may start a
        // fortnight back. Ask once whether anything older exists, so a ledger
        // that is empty is KNOWN to be (hasMoreOperations false) from the first
        // load, rather than once the list has happened to fire onEndReached
        // again — which it does not do on every reload of an empty list. The
        // first-run welcome on the Operations screen reads exactly that.
        if (operationsData.length === 0) {
          try {
            const older = await OperationsDB.getNextOldestOperation(formatLocalDate(new Date()));
            allDatesLoaded = !older;
          } catch (probeError) {
            // Not knowing is safe: the list pages back on its own as before.
            console.warn('Failed to probe for older operations:', probeError);
          }
        }
      }

      // Check if this request is still the latest (ignore stale results)
      if (requestId !== loadRequestIdRef.current) {
        if (__DEV__) console.debug(`[OperationsActionsContext] Ignoring stale request ${requestId}, current is ${loadRequestIdRef.current}`);
        return;
      }

      _setOperations(operationsData);
      // Same commit as the rows, so nothing renders them under the wrong set.
      _setResultsFilters(effectiveFilters);

      // A search answers with the whole ledger, and an emptied list has nothing to
      // keep: both leave the next refresh to start from the current week.
      const windowKept = operationsData.length > 0 && !allDatesLoaded ? keptFrom : null;
      loadedWindowRef.current = windowKept ? { filters: effectiveFilters, from: windowKept } : null;

      // Track the oldest and newest dates in the initial load (sorted DESC by date).
      // A kept window reaches as far back as before, even if its oldest row is gone.
      const oldestDate = windowKept ?? operationsData[operationsData.length - 1]?.date ?? null;
      _setNewestLoadedDate(operationsData[0]?.date ?? null);
      _setOldestLoadedDate(oldestDate);
      _setHasNewerOperations(false);
      // At once, for a page of history waiting to go on from here.
      oldestLoadedDateRef.current = oldestDate;
      hasMoreOperationsRef.current = !allDatesLoaded;

      // Text searches load all matching results at once — no further pagination needed.
      // Week-based pagination always starts with hasMore=true.
      _setHasMoreOperations(!allDatesLoaded);
      _setDataLoaded(true);
    } catch (error) {
      console.error('Failed to load initial operations:', error);
    } finally {
      settledRequestIdRef.current = Math.max(settledRequestIdRef.current, requestId);
      releaseLoading(requestId);
    }
  }, [
    _hasActiveFilters,
    claimLoading,
    releaseLoading,
    windowToKeep,
    _setOperations,
    _setNewestLoadedDate,
    _setOldestLoadedDate,
    _setHasNewerOperations,
    _setHasMoreOperations,
    _setDataLoaded,
    _setResultsFilters,
    withLocalMatches,
  ]);

  // The load that last replaced the list, for a page of history it overtook.
  const latestReplaceRef = useRef(Promise.resolve());
  const loadInitialOperations = useCallback((filters, showLoading, keepWindow) => {
    // The same filters mean a refresh, not a search the user has just changed. It
    // leaves the user where they are going: the jump under way is read again.
    if (jumpRef.current && (filters ?? activeFiltersRef.current) === jumpRef.current.filters) {
      return jumpToDateRef.current(jumpRef.current.date);
    }
    jumpRef.current = null;
    const load = runInitialLoad(filters, showLoading, keepWindow);
    latestReplaceRef.current = load;
    return load;
  }, [runInitialLoad]);

  // Read the list again because something in the ledger has changed. The user asked
  // for nothing, so it keeps its length and with it the place they have scrolled to.
  // An empty list has no place to keep: the database was reset or restored under it.
  const refreshLoadedOperations = useCallback((showLoading = false) => (
    loadInitialOperations(activeFiltersRef.current, showLoading, operationsRef.current.length > 0)
  ), [loadInitialOperations]);

  // Load more operations: the next page of history
  const loadMoreOperations = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreOperationsRef.current) return;

    // A reload, a search or a jump may replace the list while this page is read.
    // Appended to the new list, the page would leave a hole in the history above
    // it, or put rows into a search that does not match them. One already under way
    // is waited for, below, so that the page starts from the list it leaves.
    let requestId = null;
    const isOvertaken = () => requestId !== loadRequestIdRef.current;

    // Mirror the pagination/loading refs SYNCHRONOUSLY at each write below (not
    // only via the passive mirroring effect, which lags by one commit). These
    // values are read back within this same flow — the re-entrancy guard above
    // and the oldest-date boundary — so a re-fire in the commit→effect window
    // (e.g. onEndReached during initial layout when the first week is short)
    // must see the fresh value, or it re-scans the loaded week and regresses the
    // pointer. The passive effect stays as the backstop for external changes.
    loadingMoreRef.current = true;
    _setLoadingMore(true);
    try {
      let replacing = null;
      while (replacing !== latestReplaceRef.current) {
        replacing = latestReplaceRef.current;
        await replacing;
      }
      requestId = loadRequestIdRef.current;
      if (!hasMoreOperationsRef.current) return;

      const currentFilters = activeFiltersRef.current;
      const isFiltered = _hasActiveFilters(currentFilters);

      // Local date — operation dates are stored as local YYYY-MM-DD strings
      const before = oldestLoadedDateRef.current || formatLocalDate(new Date());
      // A search has every match at once. Only a jump to a date inside one leaves
      // some out, and the rest come at once too: in pages, a rare match would take
      // dozens of them to fill the screen.
      const moreOperations = isFiltered
        ? await OperationsDB.getFilteredOperationsByDateRange(EARLIEST_DATE, before, withLocalMatches(currentFilters))
        : await OperationsDB.getOperationsBefore(before, HISTORY_PAGE_ROWS);

      if (!isOvertaken() && (isFiltered || moreOperations.length === 0)) {
        hasMoreOperationsRef.current = false;
        _setHasMoreOperations(false);
      }
      // One that is overtaken is dropped, and asked for again below.
      if (!isOvertaken() && moreOperations.length > 0) {
        _setOperations(prevOps => {
          const existingIds = new Set(prevOps.map(op => op.id));
          const newOps = moreOperations.filter(op => !existingIds.has(op.id));
          return [...prevOps, ...newOps];
        });

        const oldestDate = moreOperations[moreOperations.length - 1].date;
        oldestLoadedDateRef.current = oldestDate;
        loadedWindowRef.current = { filters: currentFilters, from: oldestDate };
        _setOldestLoadedDate(oldestDate);
      }
    } catch (error) {
      console.error('Failed to load more operations:', error);
    } finally {
      loadingMoreRef.current = false;
      _setLoadingMore(false);
    }

    // The list reports its end once per length, and it did so while this page was
    // under way: without asking again here the history would stop where it is.
    if (isOvertaken()) await loadMoreRef.current();
  }, [
    _hasActiveFilters,
    _setLoadingMore,
    _setHasMoreOperations,
    _setOperations,
    _setOldestLoadedDate,
  ]);

  const loadMoreRef = useRef(loadMoreOperations);
  useEffect(() => { loadMoreRef.current = loadMoreOperations; });

  // Load newer operations (previous week with operations)
  const loadNewerOperations = useCallback(async () => {
    const newestLoadedDate = newestLoadedDateRef.current;
    if (loadingNewerRef.current || !hasNewerOperationsRef.current || !newestLoadedDate) return;

    try {
      // Mirror synchronously (see loadMoreOperations) so a re-fire in the
      // commit→passive-effect window sees the fresh loading/pagination state.
      loadingNewerRef.current = true;
      _setLoadingNewer(true);

      const currentFilters = activeFiltersRef.current;
      const isFiltered = _hasActiveFilters(currentFilters);

      // Find the next newest operation after our current newest date
      const nextOp = isFiltered
        ? await OperationsDB.getNextNewestFilteredOperation(newestLoadedDate, withLocalMatches(currentFilters))
        : await OperationsDB.getNextNewestOperation(newestLoadedDate);

      if (!nextOp) {
        // No more newer operations found
        hasNewerOperationsRef.current = false;
        _setHasNewerOperations(false);
      } else {
        // Load a week of operations ending at this operation's date
        const newerOperations = isFiltered
          ? await OperationsDB.getFilteredOperationsByWeekToDate(nextOp.date, withLocalMatches(currentFilters))
          : await OperationsDB.getOperationsByWeekToDate(nextOp.date);

        // Merge and deduplicate operations by ID
        _setOperations(prevOps => {
          const existingIds = new Set(prevOps.map(op => op.id));
          const newOps = newerOperations.filter(op => !existingIds.has(op.id));
          return [...newOps, ...prevOps];
        });

        // Update the newest loaded date (oldest stays the same)
        if (newerOperations.length > 0) {
          const newestOp = newerOperations[0]; // Operations are sorted DESC by date
          newestLoadedDateRef.current = newestOp.date;
          _setNewestLoadedDate(newestOp.date);
        }
      }
    } catch (error) {
      console.error('Failed to load newer operations:', error);
    } finally {
      loadingNewerRef.current = false;
      _setLoadingNewer(false);
    }
  }, [
    _hasActiveFilters,
    _setLoadingNewer,
    _setHasNewerOperations,
    _setOperations,
    _setNewestLoadedDate,
  ]);

  // Reload operations from database (loads all operations)
  const reloadOperations = useCallback(async () => {
    try {
      _setLoading(true);
      const operationsData = await OperationsDB.getAllOperations();
      _setOperations(operationsData);
      _setDataLoaded(true);
      // Reset lazy-loading state
      _setHasMoreOperations(false); // All loaded
    } catch (error) {
      console.error('Failed to reload operations:', error);
    } finally {
      _setLoading(false);
    }
  }, [_setLoading, _setOperations, _setDataLoaded, _setHasMoreOperations]);

  // Load operations on mount
  useEffect(() => {
    loadInitialOperations();
  }, [loadInitialOperations]);

  // Reload operations from DB when filters change. Text search also triggers a reload so
  // that results are fetched across all dates (not just the lazily-loaded window).
  const isFirstSearchEffectRef = useRef(true);
  const prevStructuralRef = useRef(null);
  // Compared by CONTENT, not by reference. These two are derived from the
  // language and the category tree, and a provider that hands down a fresh `t`
  // or `categories` on each render would otherwise make them new arrays every
  // render — and this effect reloads, which re-renders, which reloads.
  // The expanded category filter belongs here too: a category added to a picked
  // folder, or the tree finishing its load, changes what the filter reaches
  // without touching `activeFilters`.
  const localMatchesKey = `${searchTypes.join('|')}\u0000${searchCategoryIds.join('|')}\u0000${expandedCategoryIds.join('|')}`;
  const prevLocalMatchesKeyRef = useRef(localMatchesKey);
  useEffect(() => {
    if (isFirstSearchEffectRef.current) {
      isFirstSearchEffectRef.current = false;
      prevStructuralRef.current = activeFilters;
      prevLocalMatchesKeyRef.current = localMatchesKey;
      return;
    }

    const prev = prevStructuralRef.current;
    prevStructuralRef.current = activeFilters;

    // The locally-resolved matches depend on the language and the category tree,
    // both loaded asynchronously. A query like "Перевод" typed while they load
    // can therefore be sent to SQL before the translations arrive, matching
    // nothing; when they land, `searchTypes` changes and the query has to be
    // reissued. Tracked separately from `activeFilters` because these are
    // derived, not the user's own filters.
    const localMatchesChanged = prevLocalMatchesKeyRef.current !== localMatchesKey;
    prevLocalMatchesKeyRef.current = localMatchesKey;

    // Compare all filter fields by reference — React never mutates arrays in place,
    // so reference equality is sufficient to detect changes.
    const filtersChanged = !prev
      || prev.types !== activeFilters.types
      || prev.accountIds !== activeFilters.accountIds
      || prev.categoryIds !== activeFilters.categoryIds
      || prev.labels !== activeFilters.labels
      || prev.dateRange !== activeFilters.dateRange
      || prev.amountRange !== activeFilters.amountRange
      || prev.searchText !== activeFilters.searchText;

    if (filtersChanged || localMatchesChanged) {
      loadInitialOperations(activeFilters, false, !filtersChanged);
    }
  }, [activeFilters, localMatchesKey, loadInitialOperations]);

  // Listen for reload events
  useEffect(() => {
    const unsubscribe = appEvents.on(EVENTS.RELOAD_ALL, () => {
      // RELOAD_ALL is usually a background refresh (a balance edit, the
      // bank-notification pipeline on every foreground, a category change) over
      // a list that already holds valid rows: raising `loading` there swaps them
      // for the skeleton and throws away the scroll position. With nothing on
      // screen yet — the first launch, where seeding the categories and the
      // default operations emits RELOAD_ALL — the skeleton is the right answer
      // and the empty state would be a lie.
      refreshLoadedOperations(operationsRef.current.length === 0);
    });

    return unsubscribe;
  }, [refreshLoadedOperations]);

  // Note: Default operations are now created directly in AccountsDataContext
  // after default accounts are created, then RELOAD_ALL is emitted to refresh everything.

  // Place a freshly created operation in the loaded list, in the order the list
  // is kept in (date DESC, then created_at DESC — the same ORDER BY every query
  // uses). Saving used to re-query the whole week instead, for a row the write
  // had just handed back.
  const insertInOrder = useCallback((list, operation) => {
    const index = list.findIndex(existing => (
      existing.date < operation.date
      || (existing.date === operation.date
        && String(existing.createdAt ?? '') < String(operation.createdAt ?? ''))
    ));
    if (index === -1) return [...list, operation];
    return [...list.slice(0, index), operation, ...list.slice(index)];
  }, []);

  // Read the balances again without making the caller wait: it held the form open
  // behind its spinner, and an error in it was shown as a failed save of an
  // operation that had been written.
  const refreshBalances = useCallback(() => {
    Promise.resolve(reloadAccounts()).catch((error) => {
      console.error('Failed to reload accounts:', error);
    });
  }, [reloadAccounts]);

  // Tell the rest of the app that a write has landed. The screens hear of it before
  // the save resolves, so none is left showing the old row as if it were current.
  const publishChange = useCallback(() => {
    refreshBalances();
    appEvents.emit(EVENTS.OPERATION_CHANGED);
  }, [refreshBalances]);

  const addOperation = useCallback(async (operation) => {
    const tempId = `_temp_${Date.now()}`;
    const optimisticOp = { ...operation, id: tempId };
    _setOperations(prev => [optimisticOp, ...prev]);

    try {
      // Create operation in DB (ID will be auto-generated, handles balance updates automatically)
      const createdOperation = await OperationsDB.createOperation(operation);

      // The write returned the row, so the list can be brought up to date
      // without asking the database for it again. Only a back-dated entry — one
      // older than the window currently loaded — still needs the re-query,
      // because placing it locally would show a row hanging below the window
      // with nothing between it and the rest.
      //
      // createOperation hands back the row as it was WRITTEN — snake_case
      // columns — so it has to be mapped before it can be rendered: the list row
      // and the in-memory filters read accountId / categoryId / toAccountId /
      // createdAt, and an unmapped row would show no account, no category and no
      // transfer target, and would be hidden by an account or category filter it
      // actually matches.
      const insertedOperation = createdOperation
        ? OperationsDB.mapCreatedOperation(createdOperation)
        : null;
      const oldestLoaded = oldestLoadedDateRef.current;
      const outsideLoadedWindow = !insertedOperation
        || (oldestLoaded && insertedOperation.date < oldestLoaded);

      if (outsideLoadedWindow) {
        await refreshLoadedOperations();
      } else {
        // A reload that ran since the write has brought the row already.
        _setOperations(prev => insertInOrder(
          prev.filter(op => op.id !== tempId && op.id !== insertedOperation.id),
          insertedOperation,
        ));
        const newestLoaded = newestLoadedDateRef.current;
        if (!newestLoaded || insertedOperation.date > newestLoaded) {
          newestLoadedDateRef.current = insertedOperation.date;
          _setNewestLoadedDate(insertedOperation.date);
        }
      }

      _setSaveError(null);
      publishChange();

      return createdOperation;
    } catch (error) {
      _setOperations(prev => prev.filter(op => op.id !== tempId));
      console.error('Failed to add operation:', error);
      _setSaveError(error.message);
      // Balances read while the write was under way may hold what it took back.
      refreshBalances();
      showDialog(
        t('error'),
        t('failed_to_create_operation'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [t, publishChange, refreshBalances, showDialog, refreshLoadedOperations, _setSaveError, _setOperations, insertInOrder, _setNewestLoadedDate]);

  // Insert a placeholder operation into the list immediately, before its DB write
  // completes. Used by the notification-suggestion flow so the binding card can
  // advance to the next suggestion without waiting on the (up-to-several-second)
  // write: the row carries `_pending` so it renders an in-flight spinner. A
  // RELOAD_ALL — emitted by the resolver when the write lands — wholesale-replaces
  // the list, swapping this placeholder for the persisted row and dropping the
  // spinner. No-ops if a row with the same id is already present.
  const addOptimisticOperation = useCallback((operation) => {
    _setOperations(prev => (
      prev.some(op => op.id === operation.id)
        ? prev
        : [{ ...operation, _pending: true }, ...prev]
    ));
  }, [_setOperations]);

  // Roll back a placeholder operation whose background write failed, so a booking
  // that never persisted doesn't linger in the list.
  const removeOptimisticOperation = useCallback((id) => {
    _setOperations(prev => prev.filter(op => op.id !== id));
  }, [_setOperations]);

  // Replace a placeholder with the persisted row the write returned, in place.
  // Deterministic cleanup for the optimistic path: it doesn't depend on the
  // RELOAD_ALL reload landing (which silently no-ops if its read fails, otherwise
  // stranding a permanent spinner). A no-op if the placeholder is already gone —
  // e.g. a RELOAD_ALL reload beat us to it. The write returns the row in the
  // database's own columns, hence the mapping (see addOperation).
  const replaceOptimisticOperation = useCallback((tempId, createdOperation) => {
    const operation = OperationsDB.mapCreatedOperation(createdOperation);
    if (!operation) return;
    _setOperations(prev => {
      const idx = prev.findIndex(op => op.id === tempId);
      if (idx === -1) return prev;
      const next = [...prev];
      next[idx] = operation;
      return next;
    });
  }, [_setOperations]);

  const splitOperation = useCallback(async (id, updates, newOperationData) => {
    try {
      await OperationsDB.splitOperation(id, updates, newOperationData);

      // Waited for, unlike the balances: until it lands the list holds the row with
      // the amount it had before the split, and that row can be opened and saved.
      await refreshLoadedOperations();

      _setSaveError(null);
      publishChange();
    } catch (error) {
      console.error('Failed to split operation:', error);
      _setSaveError(error.message);
      // Balances read while the write was under way may hold what it took back.
      refreshBalances();
      showDialog(
        t('error'),
        t('failed_to_split_operation'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [t, publishChange, refreshBalances, showDialog, refreshLoadedOperations, _setSaveError]);

  const updateOperation = useCallback(async (id, updates) => {
    try {
      // Update operation in DB (handles balance updates automatically)
      await OperationsDB.updateOperation(id, updates);

      // Refetch the persisted form so local state matches what the DB stored
      // (DB may normalize/format fields, e.g. dates, amounts, types).
      // The write is done by now, so failing to read it back is no failed save.
      let persisted = null;
      try {
        persisted = await OperationsDB.getOperationById(id);
      } catch (error) {
        console.error('Failed to read back an updated operation:', error);
      }

      _setOperations(ops => {
        return ops.map(op => {
          if (op.id === id) {
            return persisted ?? { ...op, ...updates };
          }
          return op;
        });
      });

      _setSaveError(null);
      publishChange();
    } catch (error) {
      console.error('Failed to update operation:', error);
      _setSaveError(error.message);
      // Balances read while the write was under way may hold what it took back.
      refreshBalances();
      showDialog(
        t('error'),
        t('failed_to_update_operation'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [t, publishChange, refreshBalances, showDialog, _setOperations, _setSaveError]);

  const deleteOperation = useCallback(async (id) => {
    try {
      // Delete operation from DB (handles balance updates automatically)
      await OperationsDB.deleteOperation(id);

      _setOperations(ops => ops.filter(op => op.id !== id));

      _setSaveError(null);
      publishChange();
    } catch (error) {
      console.error('Failed to delete operation:', error);
      _setSaveError(error.message);
      // Balances read while the write was under way may hold what it took back.
      refreshBalances();
      showDialog(
        t('error'),
        t('failed_to_delete_operation'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [t, publishChange, refreshBalances, showDialog, _setOperations, _setSaveError]);

  // Update filters and reload operations
  const updateFilters = useCallback(async (newFilters) => {
    try {
      // convert legacy activeFilters format to searchState format
      _setSearchState({
        text: newFilters.searchText || '',
        types: newFilters.types || [],
        accountIds: newFilters.accountIds || [],
        categoryIds: newFilters.categoryIds || [],
        labels: newFilters.labels || [],
        dateRange: newFilters.dateRange || { startDate: null, endDate: null },
        amountRange: newFilters.amountRange || { min: null, max: null },
      });

      const isActive = _hasActiveFilters(newFilters);
      _setFiltersActive(isActive);

      // Filters live for the session only (see OperationsDataContext), so
      // nothing is written here.

      // Reset to first week when filters change
      await loadInitialOperations(newFilters);
    } catch (error) {
      console.error('Failed to update filters:', error);
    }
  }, [_hasActiveFilters, loadInitialOperations, _setSearchState, _setFiltersActive]);

  // Clear all filters
  const clearFilters = useCallback(async () => {
    const emptyFilters = {
      types: [],
      accountIds: [],
      categoryIds: [],
      labels: [],
      searchText: '',
      dateRange: { startDate: null, endDate: null },
      amountRange: { min: null, max: null },
    };
    await updateFilters(emptyFilters);
  }, [updateFilters]);

  // Jump to a specific date (loads every operation from the selected date on,
  // future-dated ones included — see getOperationsByWeekOffset)
  const runJump = useCallback(async (date) => {
    // One of the loads that replace the list: the last one started wins.
    const cancelsLoad = settledRequestIdRef.current !== loadRequestIdRef.current;
    const requestId = ++loadRequestIdRef.current;
    const currentFilters = activeFiltersRef.current;
    jumpRef.current = { requestId, date, filters: currentFilters };
    let owedReload = null;
    try {
      claimLoading(requestId, true);
      const isFiltered = _hasActiveFilters(currentFilters);

      // Today's date on the LOCAL calendar day (toISOString would give yesterday
      // in UTC+ timezones), used as the newest date when nothing matched.
      const todayStr = formatLocalDate(new Date());

      // Load all operations from the selected date on. Capping the range at
      // today left out anything dated ahead, and hasNewerOperations is set false
      // below, so it could never be paged back in.
      const operationsData = isFiltered
        ? await OperationsDB.getFilteredOperationsByDateRange(date, LATEST_DATE, withLocalMatches(currentFilters))
        : await OperationsDB.getOperationsByDateRange(date, LATEST_DATE);

      if (requestId !== loadRequestIdRef.current) return;

      _setOperations(operationsData);
      _setResultsFilters(currentFilters);

      // Track the oldest and newest dates in the loaded data
      if (operationsData.length > 0) {
        const newestOp = operationsData[0]; // Operations are sorted DESC by date
        const oldestOp = operationsData[operationsData.length - 1];
        _setNewestLoadedDate(newestOp.date);
        _setOldestLoadedDate(oldestOp.date);

        // No newer operations: everything from the date on is loaded
        _setHasNewerOperations(false);
      } else {
        // Never older than the jump target itself, or a jump to a future date
        // with nothing on it would leave newest < oldest.
        _setNewestLoadedDate(date > todayStr ? date : todayStr);
        _setOldestLoadedDate(date);
        // No newer operations: nothing exists from the date on
        _setHasNewerOperations(false);
      }
      oldestLoadedDateRef.current = operationsData[operationsData.length - 1]?.date ?? date;
      loadedWindowRef.current = { filters: currentFilters, from: date };
      // The list scrolls to the date next.
      listAtTopRef.current = false;
      hasMoreOperationsRef.current = true;

      // Assume there might be more older operations
      _setHasMoreOperations(true);
      _setDataLoaded(true);
    } catch (error) {
      console.error('Failed to jump to date:', error);
      // The list stays as it was, unless the jump cancelled a load that was to replace it.
      // Started before the indicator is released below, so as to take it over.
      if (cancelsLoad && requestId === loadRequestIdRef.current) owedReload = runInitialLoad(undefined, false, true);
    } finally {
      settledRequestIdRef.current = Math.max(settledRequestIdRef.current, requestId);
      if (jumpRef.current?.requestId === requestId) jumpRef.current = null;
      releaseLoading(requestId);
    }
    await owedReload;
  }, [
    _hasActiveFilters,
    runInitialLoad,
    claimLoading,
    releaseLoading,
    withLocalMatches,
    _setOperations,
    _setResultsFilters,
    _setNewestLoadedDate,
    _setOldestLoadedDate,
    _setHasNewerOperations,
    _setHasMoreOperations,
    _setDataLoaded,
  ]);

  const jumpToDate = useCallback((date) => {
    const jump = runJump(date);
    latestReplaceRef.current = jump;
    return jump;
  }, [runJump]);
  useEffect(() => { jumpToDateRef.current = jumpToDate; });

  // Told by the list on every scroll, and before one it starts itself. A ref, since
  // nothing on the screen depends on it.
  const reportListAtTop = useCallback((atTop) => { listAtTopRef.current = atTop; }, []);

  const validateOperation = useCallback((operation, t = (key) => key) => {
    if (!operation.type) {
      return t('operation_type_required') || 'Operation type is required';
    }
    if (!Currency.isPositiveAmount(operation.amount)) {
      return t('valid_amount_required') || 'Valid amount is required';
    }
    if (!operation.accountId) {
      return t('account_required') || 'Account is required';
    }
    if (operation.type === 'transfer') {
      if (!operation.toAccountId) {
        return t('destination_account_required') || 'Destination account is required for transfers';
      }
      if (operation.accountId === operation.toAccountId) {
        return t('accounts_must_be_different') || 'Source and destination accounts must be different';
      }
    } else {
      if (!operation.categoryId) {
        return t('category_required') || 'Category is required';
      }
    }
    if (!operation.date) {
      return t('date_required') || 'Date is required';
    }
    return null;
  }, []);

  // Get operations filtered by various criteria
  const getOperationsByAccount = useCallback((accountId) => {
    return operationsRef.current.filter(op => op.accountId === accountId);
  }, []);

  const getOperationsByCategory = useCallback((categoryId) => {
    return operationsRef.current.filter(op => op.categoryId === categoryId);
  }, []);

  const getOperationsByDateRange = useCallback((startDate, endDate) => {
    return operationsRef.current.filter(op => {
      const opDate = new Date(op.date);
      return opDate >= startDate && opDate <= endDate;
    });
  }, []);

  // Count active filter groups
  const getActiveFilterCount = useCallback(() => {
    const f = activeFiltersRef.current;
    let count = 0;
    if (f.types.length > 0) count++;
    if (f.accountIds.length > 0) count++;
    if (f.categoryIds.length > 0) count++;
    if ((f.labels?.length ?? 0) > 0) count++;
    if (f.searchText.trim().length > 0) count++;
    if (f.dateRange.startDate || f.dateRange.endDate) count++;
    if (f.amountRange.min !== null || f.amountRange.max !== null) count++;
    return count;
  }, []);

  const value = useMemo(() => ({
    addOperation,
    addOptimisticOperation,
    removeOptimisticOperation,
    replaceOptimisticOperation,
    splitOperation,
    updateOperation,
    deleteOperation,
    validateOperation,
    getOperationsByAccount,
    getOperationsByCategory,
    getOperationsByDateRange,
    reloadOperations,
    loadMoreOperations,
    loadNewerOperations,
    loadInitialOperations,
    jumpToDate,
    reportListAtTop,
    updateFilters,
    clearFilters,
    getActiveFilterCount,
    // New search API
    setSearchText: _setSearchText,
    updateSearchFilters: _updateSearchFilters,
    clearAllSearch: _clearAllSearch,
  }), [
    addOperation,
    addOptimisticOperation,
    removeOptimisticOperation,
    replaceOptimisticOperation,
    splitOperation,
    updateOperation,
    deleteOperation,
    validateOperation,
    getOperationsByAccount,
    getOperationsByCategory,
    getOperationsByDateRange,
    reloadOperations,
    loadMoreOperations,
    loadNewerOperations,
    loadInitialOperations,
    jumpToDate,
    reportListAtTop,
    updateFilters,
    clearFilters,
    getActiveFilterCount,
    _setSearchText,
    _updateSearchFilters,
    _clearAllSearch,
  ]);

  return (
    <OperationsActionsContext.Provider value={value}>
      {children}
    </OperationsActionsContext.Provider>
  );
};

OperationsActionsProvider.propTypes = {
  children: PropTypes.node,
};
