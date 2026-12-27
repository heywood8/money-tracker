import * as Currency from '../services/currency';
import { isFacetActive } from './searchFacets';

/**
 * The numbers the operations list shows above a search's results: how many
 * operations matched, what they add up to, and (for a search by one category or
 * one label, with no Period) the last few months of the matches as a bar chart.
 *
 * Computed from the result rows themselves, never from a separate query: every
 * filtered load fetches all matching operations at once (see
 * OperationsActionsContext.loadInitialOperations), and the label match is made
 * in JS, so the list IS the result set. Summing what is on screen means the
 * figures cannot disagree with the rows under them.
 */

// How many calendar months the chart covers, ending with the current one.
export const INSIGHT_MONTHS = 6;

const MONEY_TYPES = ['expense', 'income'];

const isAmount = (value) => !isNaN(parseFloat(value));

const monthOf = (date) => (typeof date === 'string' ? date.slice(0, 7) : null);

/**
 * Which side the card's month bars draw, when the search is about one thing:
 * exactly one category or, with no category selected, exactly one label. However
 * it was chosen (the Category facet's sheet, or "Find by" in an operation's
 * long-press menu) the search state is the same, so this reads the state alone.
 *
 * A Period filter rules the bars out: the bars are a fixed last six months, and a
 * chosen period would contradict them. Text, Type, Account and Amount may sit
 * beside the one thing; the bars then sum the rows that match all of it (they are
 * built from the result rows, see buildSearchInsight). Two categories, or two
 * labels with no category, make no bars. With a category and a label both
 * selected, the bars are keyed on the category.
 *
 * A category's bars draw its own side (expense or income); a label can sit on
 * either, so its bars draw whichever the results hold more of.
 *
 * @param {Object} searchState
 * @param {Array} categories - every category (folders too)
 * @returns {'auto'|'expense'|'income'|null} null means no bars
 */
export const getSearchChartType = (searchState, categories) => {
  if (!searchState) return null;
  const labels = searchState.labels ?? [];
  const categoryIds = searchState.categoryIds ?? [];

  if (isFacetActive(searchState, 'period')) return null;

  if (categoryIds.length === 1) {
    const category = (categories || []).find(cat => cat.id === categoryIds[0]);
    if (!category) return null;
    return category.categoryType === 'income' ? 'income' : 'expense';
  }
  if (categoryIds.length === 0 && labels.length === 1) return 'auto';
  return null;
};

/**
 * The last `count` calendar months ending with `now`'s, oldest first.
 * @param {Date} now
 * @param {number} count
 * @returns {{ key: string, year: number, month: number }[]} month is 0-11, key 'YYYY-MM'
 */
export const lastMonths = (now, count = INSIGHT_MONTHS) => {
  const months = [];
  for (let back = count - 1; back >= 0; back--) {
    const first = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const year = first.getFullYear();
    const month = first.getMonth();
    months.push({ key: `${year}-${String(month + 1).padStart(2, '0')}`, year, month });
  }
  return months;
};

// The key in `counts` with the highest count; the first one seen wins a tie, so
// the answer is stable for a given row order.
const mostFrequent = (counts) => {
  let best = null;
  for (const [key, count] of counts) {
    if (best === null || count > best[1]) best = [key, count];
  }
  return best ? best[0] : null;
};

/**
 * How many operations there are and what they add up to.
 *
 * @param {Object[]} operations
 * @param {Map<*, string>} currencyByAccountId - each account's currency
 * @returns {{
 *   count: number,
 *   totals: { expense: Object<string, string>, income: Object<string, string> },
 * }}
 *   Totals are decimal strings per currency code. Transfers are counted but not
 *   summed: they move money between the user's own accounts rather than spend
 *   or earn it, which is also why the day headers leave them out.
 */
export const sumOperations = (operations, currencyByAccountId) => {
  const totals = { expense: {}, income: {} };
  for (const operation of operations) {
    if (!MONEY_TYPES.includes(operation.type)) continue;
    const currency = currencyByAccountId.get(operation.accountId);
    if (!currency || !isAmount(operation.amount)) continue;
    // Accumulated exact and rounded once at display, as the day headers do: a
    // whole-unit currency can still carry fractions restored from a CSV.
    totals[operation.type][currency] = Currency.add(totals[operation.type][currency] || '0', operation.amount);
  }
  return { count: operations.length, totals };
};

/** The rows dated in a month ('YYYY-MM'). */
export const operationsOfMonth = (operations, monthKey) => (
  operations.filter(({ date }) => monthOf(date) === monthKey)
);

/**
 * @param {Object[]} operations - the rows the search found (camelCase fields)
 * @param {Map<*, string>} currencyByAccountId - each account's currency
 * @param {Object} [options]
 * @param {'expense'|'income'|'auto'|null} [options.chartType=null] - which
 *   money the chart draws. `null` draws none; 'auto' picks whichever of expense
 *   and income the results hold more of (a label can be on either side).
 * @param {Date} [options.now=new Date()]
 * @param {number} [options.months=INSIGHT_MONTHS]
 * @returns {{
 *   count: number,
 *   totals: { expense: Object<string, string>, income: Object<string, string> },
 *   chart: null | {
 *     type: 'expense'|'income',
 *     currency: string,
 *     months: { key: string, year: number, month: number, amount: string, count: number }[],
 *   },
 * }}
 *   See sumOperations for the count and totals. A month's `count` is of every row
 *   in it, the ones its bar leaves out too: it tells whether there is a list to
 *   narrow to.
 */
export const buildSearchInsight = (operations, currencyByAccountId, options = {}) => {
  const { chartType = null, now = new Date(), months: monthCount = INSIGHT_MONTHS } = options;
  // Per type, over the rows the chart may draw (not hidden from charts): how
  // many there are, to pick the side, and how many each currency carries, to
  // pick the currency. Counting hidden rows here would pick a side or currency
  // whose bars then come out empty.
  const currencyCounts = { expense: new Map(), income: new Map() };
  const typeCounts = { expense: 0, income: 0 };

  for (const operation of operations) {
    if (!MONEY_TYPES.includes(operation.type)) continue;
    const currency = currencyByAccountId.get(operation.accountId);
    if (!currency || !isAmount(operation.amount) || operation.excludeFromCharts) continue;
    typeCounts[operation.type] += 1;
    const perCurrency = currencyCounts[operation.type];
    perCurrency.set(currency, (perCurrency.get(currency) || 0) + 1);
  }

  return {
    ...sumOperations(operations, currencyByAccountId),
    chart: chartType
      ? buildChart(operations, currencyByAccountId, { chartType, now, monthCount, typeCounts, currencyCounts })
      : null,
  };
};

function buildChart(operations, currencyByAccountId, { chartType, now, monthCount, typeCounts, currencyCounts }) {
  const type = chartType === 'auto'
    ? (typeCounts.income > typeCounts.expense ? 'income' : 'expense')
    : chartType;
  if (!MONEY_TYPES.includes(type) || typeCounts[type] === 0) return null;

  // One currency per chart: bars in two currencies on one scale would compare
  // roubles with dollars. The one most of the results are in is the one the
  // user is asking about; the summary line above still lists every currency.
  const currency = mostFrequent(currencyCounts[type]);
  const months = lastMonths(now, monthCount).map((month) => ({ ...month, amount: '0', count: 0 }));
  const byKey = new Map(months.map((month) => [month.key, month]));

  for (const operation of operations) {
    const month = byKey.get(monthOf(operation.date));
    if (!month) continue;
    month.count += 1;
    if (operation.type !== type) continue;
    // A chart, so it honours "hide from charts" as every other chart does; the
    // summary line above counts these rows, since it describes the list.
    if (operation.excludeFromCharts) continue;
    if (currencyByAccountId.get(operation.accountId) !== currency) continue;
    if (!isAmount(operation.amount)) continue;
    month.amount = Currency.add(month.amount, operation.amount);
  }

  return { type, currency, months };
}
