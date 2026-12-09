import { normalizeDecimalComma } from './amountInput';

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
 * Parses what the user typed into an amount bound, with the comma convention the
 * rest of the app uses for amounts (`normalizeDecimalComma`): "12,50" and "1,5"
 * are decimals, "1,000" and "1,234,567" are grouped thousands, and when both
 * separators appear the later one is the decimal point. Empty, a lone sign or
 * point, anything unparsable and negatives are no bound (null).
 *
 * @param {string} text
 * @returns {number|null}
 */
export const parseAmountBound = (text) => {
  if (text === '' || text === '-' || text === '.' || text == null) return null;
  const typed = String(text);
  // A thousands group never follows a leading zero: "0,125" and "0,500" are
  // 0.125 and 0.5, where normalizeDecimalComma alone would read them as 125 and 500.
  const value = parseFloat(/^0\d*,\d+$/.test(typed) ? typed.replace(',', '.') : normalizeDecimalComma(typed));
  if (isNaN(value) || value < 0) return null;
  return value;
};

/**
 * Puts the smaller amount first. A minimum above the maximum matches nothing, so
 * once both are given in the wrong order they trade places; an open end is left
 * alone.
 *
 * @param {{ min: ?number, max: ?number }} amountRange
 * @returns {{ min: ?number, max: ?number }}
 */
export const orderAmountRange = (amountRange) => {
  const { min, max } = amountRange;
  return min != null && max != null && min > max ? { min: max, max: min } : amountRange;
};

/**
 * Sets one end of a date range. A From later than To (or a To earlier than From)
 * has no days in it and would match nothing, so the end the user did not touch is
 * cleared: the pick stands, and the range reads "from that day on" (or "until
 * that day"). Open-ended ranges are supported all the way down (the SQL filter,
 * the in-memory pass and the chip each take either end alone).
 *
 * @param {{ startDate: ?string, endDate: ?string }} dateRange
 * @param {'start'|'end'} side - the end being set
 * @param {string} date - local `YYYY-MM-DD`
 * @returns {{ startDate: ?string, endDate: ?string }}
 */
export const setDateBound = (dateRange, side, date) => {
  const next = { ...dateRange, [side === 'start' ? 'startDate' : 'endDate']: date };
  if (next.startDate && next.endDate && next.startDate > next.endDate) {
    // YYYY-MM-DD strings order the same as the days they name.
    return side === 'start' ? { ...next, endDate: null } : { ...next, startDate: null };
  }
  return next;
};
