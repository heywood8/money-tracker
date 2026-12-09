/**
 * The facets of the operations search: what each one is called, which field of
 * the search state it reads and what clearing it writes. The facet strip lays the
 * chips out from this, the facet sheet resets from it, and the screen clears one
 * facet from it.
 *
 * `label` is not one of the five facets the strip always shows: it exists only
 * while a label filter is active (labels are picked through "Find by"), so its
 * chip keeps that filter visible and removable.
 */

export const FACETS = [
  { key: 'period', field: 'dateRange', nameKey: 'facet_period' },
  { key: 'category', field: 'categoryIds', nameKey: 'category' },
  { key: 'type', field: 'types', nameKey: 'operation_type' },
  { key: 'account', field: 'accountIds', nameKey: 'account' },
  { key: 'amount', field: 'amountRange', nameKey: 'amount' },
];

export const LABEL_FACET = { key: 'label', field: 'labels', nameKey: 'label' };

// What clearing each facet writes into the search state.
export const FACET_CLEARS = {
  period: { dateRange: { startDate: null, endDate: null } },
  category: { categoryIds: [] },
  type: { types: [] },
  account: { accountIds: [] },
  amount: { amountRange: { min: null, max: null } },
  label: { labels: [] },
};

/** Whether the facet holds a value in `searchState`. */
export const isFacetActive = (searchState, key) => {
  if (!searchState) return false;
  switch (key) {
  case 'period':
    return Boolean(searchState.dateRange?.startDate || searchState.dateRange?.endDate);
  case 'category':
    return (searchState.categoryIds?.length ?? 0) > 0;
  case 'type':
    return (searchState.types?.length ?? 0) > 0;
  case 'account':
    return (searchState.accountIds?.length ?? 0) > 0;
  case 'amount':
    return searchState.amountRange?.min != null || searchState.amountRange?.max != null;
  case 'label':
    return (searchState.labels?.length ?? 0) > 0;
  default:
    return false;
  }
};

/**
 * Parses what the user typed into an amount bound. Locale-tolerant: "1,5" reads
 * as 1.5. Empty, a lone sign or point, anything unparsable and negatives are no
 * bound (null).
 *
 * @param {string} text
 * @returns {number|null}
 */
export const parseAmountBound = (text) => {
  if (text === '' || text === '-' || text === '.' || text == null) return null;
  const value = parseFloat(String(text).replace(',', '.'));
  if (isNaN(value) || value < 0) return null;
  return value;
};
