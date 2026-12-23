import { formatLocalDate } from './dateUtils';
import { monthIndexOf, yearOf } from './monthUtils';

/**
 * The operations search that shows what a budget line's actual is made of, in
 * the month it is being read in: the filters `calculateLineActual`
 * (BudgetPlansDB) sums by, worded as the search state's own fields.
 *
 * Two places where the search is wider than the sum, for want of a facet that
 * says it: an account facet matches both ends of a transfer, so a transfer
 * line also lists what left its account; and balance adjustments, which no
 * budget counts, show up under a line that filters by account alone.
 *
 * @param {Object|null} line - Saved plan line (camelCase, see mapLineFields)
 * @param {Object} params
 * @param {string} params.month - YYYY-MM
 * @param {Array<{id: *, currency: string}>} [params.accounts]
 * @param {string|null} [params.onlyCurrency] - Set when the budget counts only
 *   accounts of this currency (the multi-currency toggle is off)
 * @returns {Object|null} Partial search state, or null when the line tracks no
 *   operations (an income line with no filter, a line whose links are all gone,
 *   one with no account in the counted currency)
 */
export const budgetLineSearch = (line, { month, accounts = [], onlyCurrency = null }) => {
  if (!line || !month) return null;

  const categoryIds = line.categoryIds ?? (line.categoryId != null ? [line.categoryId] : []);
  const year = yearOf(month);
  const monthIndex = monthIndexOf(month);
  const dateRange = {
    startDate: formatLocalDate(new Date(year, monthIndex, 1)),
    // Day 0 of the next month is the last day of this one.
    endDate: formatLocalDate(new Date(year, monthIndex + 1, 0)),
  };

  // Adds the accounts the line counts: its own, narrowed to the counted currency.
  // With none left there is nothing to list, and an empty facet would mean "any".
  const onAccounts = (ids, filters) => {
    if (!onlyCurrency) return { ...filters, accountIds: ids, dateRange };
    const wanted = new Set(ids.map(String));
    const accountIds = accounts
      .filter(a => a.currency === onlyCurrency && (ids.length === 0 || wanted.has(String(a.id))))
      .map(a => a.id);
    return accountIds.length > 0 ? { ...filters, accountIds, dateRange } : null;
  };

  if (line.kind === 'income') {
    const labels = line.trackedLabels ?? [];
    if (categoryIds.length === 0 && labels.length === 0) return null;
    return onAccounts([], { types: ['income'], categoryIds, labels });
  }

  const sourceAccountIds = line.sourceAccountIds ?? [];
  if (categoryIds.length > 0 || sourceAccountIds.length > 0) {
    return onAccounts(sourceAccountIds, { types: ['expense'], categoryIds });
  }

  // A transfer target counts whatever the toggle says, in any currency.
  if (line.toAccountId != null) {
    return { types: ['transfer'], accountIds: [line.toAccountId], dateRange };
  }

  return null;
};
