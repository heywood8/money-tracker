import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { deletePreference, PREF_KEYS } from '../services/PreferencesDB';
import { normalizeSearchText } from '../services/searchNormalize';
import { matchesAllLabels } from '../utils/labelUtils';
import { expandCategoryIds } from '../utils/categoryUtils';
import { summarizeOperations } from '../utils/searchSummary';
import { useAccountsData } from './AccountsDataContext';
import { useCategories } from './CategoriesContext';
import { useLocalization } from './LocalizationContext';

/**
 * OperationsDataContext manages operations data state.
 * Split from OperationsContext to reduce unnecessary re-renders.
 *
 * This context contains frequently-changing data (operations array, loading states, filters).
 * For stable action functions, use OperationsActionsContext.
 */
// Operation types, in the same order as OperationsDB's own list. Used to resolve
// a search term against the localized type labels.
const OPERATION_TYPES = ['expense', 'income', 'transfer'];

const OperationsDataContext = createContext();

export const useOperationsData = () => {
  const context = useContext(OperationsDataContext);
  if (!context) {
    throw new Error('useOperationsData must be used within an OperationsDataProvider');
  }
  return context;
};

export const OperationsDataProvider = ({ children }) => {
  // Dependencies from other contexts
  const { accounts } = useAccountsData();
  const { categories, getCategoryPath } = useCategories();
  const { t } = useLocalization();

  // Core data state
  const [operations, setOperations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // Lazy-loading state - track the oldest and newest dates we've loaded so far
  const [oldestLoadedDate, setOldestLoadedDate] = useState(null);
  const [newestLoadedDate, setNewestLoadedDate] = useState(null);
  const [hasMoreOperations, setHasMoreOperations] = useState(true);
  const [hasNewerOperations, setHasNewerOperations] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingNewer, setLoadingNewer] = useState(false);

  // Search state (unified API - single source of truth)
  const [searchState, setSearchState] = useState({
    text: '',
    types: [],
    accountIds: [],
    categoryIds: [],
    labels: [],
    dateRange: { startDate: null, endDate: null },
    amountRange: { min: null, max: null },
  });

  // Legacy filter state tracking (for backwards compatibility)
  const [filtersActive, setFiltersActive] = useState(false);

  // The filter set `operations` was last loaded for (the `activeFilters` object
  // handed to loadInitialOperations). Changing a filter narrows the rows already
  // held in memory at once, then reloads; until the reload lands, the list is
  // the OLD result set seen through the new filter. Anything that sums the list
  // as "the answer" (the search card) compares this with `activeFilters` by
  // reference to know the answer is in.
  const [resultsFilters, setResultsFilters] = useState(null);

  // Operation types whose localized label matches the current query, so the SQL
  // search can return them. The label ("transfer", "перевод", ...) lives in the
  // translation files rather than in any column, so SQL cannot find it on its
  // own; the in-memory pass below matches it, but that pass can only narrow the
  // rows SQL returned, never add to them. Resolved here and handed to the query
  // as `searchTypes` at the call site. Deliberately NOT part of `activeFilters`:
  // that object is the user's own filter set, compared by reference to decide
  // when to reload, and a derived member would fire that reload on its own.
  const searchTypes = useMemo(() => {
    const trimmed = searchState.text ? searchState.text.trim() : '';
    if (!trimmed) return [];
    const needle = normalizeSearchText(trimmed);
    return OPERATION_TYPES.filter(type => normalizeSearchText(t(type)).includes(needle));
  }, [searchState.text, t]);

  // Categories whose own name, or the name of ANY ancestor, matches the query.
  // The SQL search joins the operation's category and its immediate parent, so
  // on its own it stops one level up: a query naming a grandparent folder would
  // miss everything filed under its grandchildren. Walking the tree here — the
  // same walk the in-memory pass below does — covers any depth, and the ids go
  // to the query alongside `searchTypes`.
  const searchCategoryIds = useMemo(() => {
    const trimmed = searchState.text ? searchState.text.trim() : '';
    if (!trimmed) return [];
    const needle = normalizeSearchText(trimmed);
    return categories
      .filter(category => getCategoryPath(category.id).some(ancestor => {
        const name = ancestor.nameKey ? t(ancestor.nameKey) : ancestor.name;
        return name && normalizeSearchText(name).includes(needle);
      }))
      .map(category => category.id);
  }, [searchState.text, categories, getCategoryPath, t]);

  // A category filter that names a folder means the folder and everything under
  // it. `searchState.categoryIds` keeps what the user picked (so a chip still
  // reads "Food", and a category added to the folder later is included without
  // touching the filter); the walk over the in-memory tree happens here, at query
  // time. The SQL call (see `withLocalMatches` in OperationsActionsContext) and
  // the in-memory pass below both use this expansion, so the second never drops
  // a row the first returned.
  const expandCategoryFilterIds = useCallback(
    (ids) => expandCategoryIds(ids, categories),
    [categories],
  );
  const expandedCategoryIds = useMemo(
    () => expandCategoryFilterIds(searchState.categoryIds),
    [expandCategoryFilterIds, searchState.categoryIds],
  );

  // activeFilters is now a computed property (alias) pointing to searchState
  // maintains backwards compatibility while having single source of truth
  const activeFilters = useMemo(() => ({
    types: searchState.types,
    accountIds: searchState.accountIds,
    categoryIds: searchState.categoryIds,
    labels: searchState.labels,
    searchText: searchState.text,
    dateRange: searchState.dateRange,
    amountRange: searchState.amountRange,
  }), [searchState]);

  // Helper to check if any filters are active
  const hasActiveFilters = useCallback((filters) => {
    return (
      filters.types.length > 0 ||
      filters.accountIds.length > 0 ||
      filters.categoryIds.length > 0 ||
      (filters.labels?.length ?? 0) > 0 ||
      filters.searchText.trim().length > 0 ||
      filters.dateRange.startDate !== null ||
      filters.dateRange.endDate !== null ||
      filters.amountRange.min !== null ||
      filters.amountRange.max !== null
    );
  }, []);

  // Search state action functions
  const setSearchText = useCallback((text) => {
    setSearchState(prev => {
      // Don't update if text hasn't changed (prevents infinite loop)
      if (prev.text === text) {
        return prev;
      }
      return { ...prev, text };
    });
  }, []);

  const updateSearchFilters = useCallback((partialFilters) => {
    setSearchState(prev => ({ ...prev, ...partialFilters }));
  }, []);

  const clearAllSearch = useCallback(() => {
    setSearchState({
      text: '',
      types: [],
      accountIds: [],
      categoryIds: [],
      labels: [],
      dateRange: { startDate: null, endDate: null },
      amountRange: { min: null, max: null },
    });
  }, []);

  // Computed property: check if any search is active
  const hasActiveSearch = useMemo(() => {
    return (
      searchState.text !== '' ||
      searchState.types.length > 0 ||
      searchState.accountIds.length > 0 ||
      searchState.categoryIds.length > 0 ||
      (searchState.labels?.length ?? 0) > 0 ||
      searchState.dateRange.startDate !== null ||
      searchState.dateRange.endDate !== null ||
      searchState.amountRange.min !== null ||
      searchState.amountRange.max !== null
    );
  }, [searchState]);

  // Stable account name lookup — only rebuilds when account IDs or names change,
  // not when balances change. Prevents filteredOperations from recomputing on every
  // operation add/edit (which triggers an account balance reload).
  const accountNamesKey = accounts.map(a => `${a.id}:${a.name}`).join('|');
  const accountNameById = useMemo(() => new Map(accounts.map(a => [a.id, a.name])), [accountNamesKey]);

  // Filtered operations based on search state
  const filteredOperations = useMemo(() => {
    let result = operations;

    // text search - match description, account name, category name, amount, type.
    // Both query and field values are run through normalizeSearchText so the match is
    // case-insensitive AND treats Russian ё/е as equivalent (a Russian keyboard's
    // autocomplete frequently swaps one for the other, so "Самолет" must find "Самолёт"
    // and vice versa). This is the same normalization SEARCH_NORM applies in SQL.
    const trimmedText = searchState.text ? searchState.text.trim() : '';
    if (trimmedText) {
      const searchLower = normalizeSearchText(trimmedText);
      result = result.filter(op => {
        // match description
        if (op.description && normalizeSearchText(op.description).includes(searchLower)) {
          return true;
        }

        // match type (localized)
        if (op.type) {
          const typeName = t(op.type);
          if (normalizeSearchText(typeName).includes(searchLower)) {
            return true;
          }
        }

        // match account name (source and transfer destination — SQL search matches
        // both a.name and to_a.name, so the in-memory pass must agree)
        const accountName = accountNameById.get(op.accountId);
        if (accountName && normalizeSearchText(accountName).includes(searchLower)) {
          return true;
        }
        const toAccountName = op.toAccountId ? accountNameById.get(op.toAccountId) : null;
        if (toAccountName && normalizeSearchText(toAccountName).includes(searchLower)) {
          return true;
        }

        // match category name (including parent categories in hierarchy)
        const categoryPath = getCategoryPath(op.categoryId);
        if (categoryPath.some(cat => {
          const name = cat.nameKey ? t(cat.nameKey) : cat.name;
          return name && normalizeSearchText(name).includes(searchLower);
        })) {
          return true;
        }

        // match amount (digits and dot only — normalization is a no-op but keeps the
        // path uniform).
        if (op.amount && String(op.amount).includes(searchLower)) {
          return true;
        }

        return false;
      });
    }

    // type filter
    if (searchState.types.length > 0) {
      result = result.filter(op => searchState.types.includes(op.type));
    }

    // account filter — a transfer belongs to both its source and destination
    // account (the SQL filters match account_id OR to_account_id; incoming
    // transfers must not disappear when filtering by the receiving account)
    if (searchState.accountIds.length > 0) {
      result = result.filter(op =>
        searchState.accountIds.includes(op.accountId) ||
        (op.toAccountId != null && searchState.accountIds.includes(op.toAccountId)),
      );
    }

    // category filter
    if (searchState.categoryIds.length > 0) {
      const wanted = new Set(expandedCategoryIds);
      result = result.filter(op => wanted.has(op.categoryId));
    }

    // label filter — operation must carry every selected label (AND semantics).
    // Labels live inside op.description as a delimited list (see labelUtils).
    if (searchState.labels && searchState.labels.length > 0) {
      result = result.filter(op => matchesAllLabels(op.description, searchState.labels));
    }

    // date range filter — string compare YYYY-MM-DD to avoid timezone issues from new Date(...)
    if (searchState.dateRange.startDate || searchState.dateRange.endDate) {
      // Extract just the date portion (in case op.date includes a time component)
      const dateOnly = (d) => (typeof d === 'string' ? d.slice(0, 10) : d);
      let { startDate, endDate } = searchState.dateRange;
      if (startDate && endDate && startDate > endDate) {
        [startDate, endDate] = [endDate, startDate];
      }
      result = result.filter(op => {
        const opDate = dateOnly(op.date);
        if (startDate && opDate < startDate) return false;
        if (endDate && opDate > endDate) return false;
        return true;
      });
    }

    // amount range filter
    if (searchState.amountRange.min !== null || searchState.amountRange.max !== null) {
      result = result.filter(op => {
        const amount = parseFloat(op.amount);
        if (isNaN(amount)) return false;

        if (searchState.amountRange.min !== null && amount < searchState.amountRange.min) {
          return false;
        }
        if (searchState.amountRange.max !== null && amount > searchState.amountRange.max) {
          return false;
        }
        return true;
      });
    }

    return result;
  }, [operations, searchState, expandedCategoryIds, accountNameById, getCategoryPath, t]);

  // Each account's currency, rebuilt only when an account's id or currency
  // changes (not on every balance edit), for the same reason as the name lookup.
  const accountCurrenciesKey = accounts.map(a => `${a.id}:${a.currency || ''}`).join('|');
  const currencyByAccountId = useMemo(
    () => new Map(accounts.map(a => [a.id, a.currency || 'USD'])),
    [accountCurrenciesKey],
  );

  // What the matching operations add up to; null when nothing is searched, and
  // null whenever the loaded rows are not the whole, current answer:
  //  - the rows must be the ones loaded FOR these filters: changing a filter
  //    first narrows the old rows in memory, and a total over those would be the
  //    old search's answer under the new search's name (`resultsFilters` is the
  //    set the rows were loaded for, compared by reference);
  //  - and all of them: a filtered load fetches every match at once
  //    (`hasMoreOperations` false), whereas whitespace-only text counts as a
  //    search here but loads only the current week.
  // Consumers that want to keep showing the last whole answer while a new one
  // loads (the search card does) hold on to the previous non-null value.
  const searchSummary = useMemo(() => {
    if (!hasActiveSearch || loading || hasMoreOperations || resultsFilters !== activeFilters) {
      return null;
    }
    return summarizeOperations(filteredOperations, currencyByAccountId);
  }, [hasActiveSearch, loading, hasMoreOperations, resultsFilters, activeFilters, filteredOperations, currencyByAccountId]);

  // Count active filter groups (excluding text search)
  const getSearchFilterCount = useCallback(() => {
    let count = 0;
    if (searchState.types.length > 0) count++;
    if (searchState.accountIds.length > 0) count++;
    if (searchState.categoryIds.length > 0) count++;
    if ((searchState.labels?.length ?? 0) > 0) count++;
    if (searchState.dateRange.startDate !== null || searchState.dateRange.endDate !== null) count++;
    if (searchState.amountRange.min !== null || searchState.amountRange.max !== null) count++;
    return count;
  }, [searchState]);

  // Filters are deliberately NOT restored on launch: a search is a question asked
  // now, and a list that opens days later still narrowed to "coffee" reads as
  // missing data. Builds before this change saved the last search under
  // OPERATIONS_FILTERS; drop that row once so it neither lingers in the
  // preferences table nor travels into backups. Best effort: a failure here
  // only leaves an unread row behind.
  useEffect(() => {
    (async () => {
      try {
        await deletePreference(PREF_KEYS.OPERATIONS_FILTERS);
      } catch {
        // Nothing reads the row any more; leaving it is harmless.
      }
    })();
  }, []);

  // Listen for DATABASE_RESET event to clear operations state
  useEffect(() => {
    const unsubscribe = appEvents.on(EVENTS.DATABASE_RESET, () => {
      console.log('OperationsDataContext: Database reset detected, clearing operations');
      setOperations([]);
      setDataLoaded(false);
      setOldestLoadedDate(null);
      setNewestLoadedDate(null);
      setHasMoreOperations(true);
      setHasNewerOperations(false);
      setSaveError(null);
    });

    return unsubscribe;
  }, []);

  const value = useMemo(() => ({
    // Public data
    operations: filteredOperations,
    loading,
    loadingMore,
    loadingNewer,
    hasMoreOperations,
    hasNewerOperations,
    activeFilters,
    filtersActive,
    resultsFilters,

    // New search state API
    searchState,
    searchTypes,
    searchCategoryIds,
    expandedCategoryIds,
    expandCategoryFilterIds,
    hasActiveSearch,
    searchSummary,
    getSearchFilterCount,

    // Internal setters for actions context (prefixed with _)
    _setOperations: setOperations,
    _setLoading: setLoading,
    _setDataLoaded: setDataLoaded,
    _setSaveError: setSaveError,
    _setOldestLoadedDate: setOldestLoadedDate,
    _setNewestLoadedDate: setNewestLoadedDate,
    _setHasMoreOperations: setHasMoreOperations,
    _setHasNewerOperations: setHasNewerOperations,
    _setLoadingMore: setLoadingMore,
    _setLoadingNewer: setLoadingNewer,
    _setFiltersActive: setFiltersActive,
    _setResultsFilters: setResultsFilters,
    _setSearchState: setSearchState,
    _setSearchText: setSearchText,
    _updateSearchFilters: updateSearchFilters,
    _clearAllSearch: clearAllSearch,
    _hasActiveFilters: hasActiveFilters,
    _oldestLoadedDate: oldestLoadedDate,
    _newestLoadedDate: newestLoadedDate,
    _dataLoaded: dataLoaded,
  }), [
    filteredOperations,
    loading,
    loadingMore,
    loadingNewer,
    hasMoreOperations,
    hasNewerOperations,
    filtersActive,
    resultsFilters,
    searchState,
    searchTypes,
    searchCategoryIds,
    expandedCategoryIds,
    expandCategoryFilterIds,
    hasActiveSearch,
    searchSummary,
    oldestLoadedDate,
    newestLoadedDate,
    dataLoaded,
    hasActiveFilters,
    getSearchFilterCount,
    setSearchText,
    updateSearchFilters,
    clearAllSearch,
    activeFilters,
  ]);

  return (
    <OperationsDataContext.Provider value={value}>
      {children}
    </OperationsDataContext.Provider>
  );
};

OperationsDataProvider.propTypes = {
  children: PropTypes.node,
};
