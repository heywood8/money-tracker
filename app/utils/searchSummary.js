import { buildSearchInsight } from './searchInsight';

/**
 * What the operations a search found add up to: how many there are and, per
 * currency, the sum of their expenses and of their incomes.
 *
 * A thin reshaping of `buildSearchInsight`, which already does the work (exact
 * decimal sums via services/currency, transfers counted but not summed, the
 * currency taken from the operation's account), so the summary row and the
 * existing search card cannot disagree about the same rows. Sums are decimal
 * strings; a currency that has only expenses carries '0' for income and vice
 * versa, so a consumer decides whether to hide a zero side.
 *
 * @param {Object[]} operations - the rows the list shows (camelCase fields)
 * @param {Map<*, string>} currencyByAccountId - each account's currency
 * @returns {{ count: number, byCurrency: Object<string, { expense: string, income: string }> }}
 */
export const summarizeOperations = (operations, currencyByAccountId) => {
  const { count, totals } = buildSearchInsight(operations, currencyByAccountId);
  const byCurrency = {};
  for (const side of ['expense', 'income']) {
    for (const [currency, amount] of Object.entries(totals[side])) {
      if (!byCurrency[currency]) byCurrency[currency] = { expense: '0', income: '0' };
      byCurrency[currency][side] = amount;
    }
  }
  return { count, byCurrency };
};
