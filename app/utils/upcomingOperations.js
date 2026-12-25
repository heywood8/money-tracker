import * as Currency from '../services/currency';

const NONE = [];

/**
 * Part the operations dated after today from the rest.
 *
 * The balance already counts a future-dated operation, so it may be tucked away
 * but never dropped: whoever hides `upcoming` owes the user a sign that it is
 * there (see UpcomingOperations).
 *
 * @param {Array<Object>} operations - Rows with a local `YYYY-MM-DD` `date`.
 * @param {string | null} today - The current local day, `YYYY-MM-DD`; null parts nothing.
 * @returns {{ current: Array<Object>, upcoming: Array<Object> }} `current` keeps
 *   the given order (and is the same array when nothing is upcoming); `upcoming`
 *   runs from the nearest day to the furthest.
 */
export const splitUpcoming = (operations, today) => {
  const upcoming = today === null ? NONE : operations.filter(operation => operation.date > today);
  if (upcoming.length === 0) return { current: operations, upcoming: NONE };
  return {
    current: operations.filter(operation => !(operation.date > today)),
    upcoming: upcoming.sort((a, b) => (a.date < b.date ? -1 : Number(a.date > b.date))),
  };
};

/**
 * What the given operations spend, per currency.
 *
 * Summed with decimal.js, not `+` on floats: a day of 0.1 + 0.2 rows is exactly
 * the case the repo uses Currency for everywhere else, and this total is printed
 * beside the rows it adds up. Kept as a string for the same reason.
 *
 * No currency argument to `add`: that rounds to the currency's precision on
 * EVERY addition, so three ₽100.50 rows (a 0-decimal currency, which a CSV/JSON
 * restore can still carry fractional amounts for) would total ₽303 instead of
 * ₽302. Accumulate exact, round once at display, as OperationsDB does.
 *
 * @param {Array<Object>} operations
 * @param {Map<*, string>} currencyByAccountId - A row of an unknown account is skipped.
 * @returns {Object<string, string>} currency code to amount; empty when nothing is spent
 */
export const sumSpending = (operations, currencyByAccountId) => {
  const sums = {};
  operations.forEach(({ type, accountId, amount }) => {
    if (type !== 'expense' || !currencyByAccountId.has(accountId)) return;
    if (isNaN(parseFloat(amount))) return;
    const currency = currencyByAccountId.get(accountId);
    sums[currency] = Currency.add(sums[currency] || '0', amount);
  });
  return sums;
};
