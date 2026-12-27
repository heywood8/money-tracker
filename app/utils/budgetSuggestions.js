/**
 * Which budgets no longer match what is really spent, and what they should be.
 *
 * A suggestion needs a lasting difference, not one unusual month: at least
 * MIN_MONTHS_OFF of the last HISTORY_MONTHS months off the budget by more than
 * OFF_BY, all in the same direction. The new amount is the median of those months,
 * which one trip or one large purchase does not move.
 *
 * Picked by back-testing on several years of one real ledger. Following last month
 * was worse than never touching a budget at all; this rule came close to a budget
 * recalculated every month, with several times fewer changes.
 *
 * Every constant is a ratio or a count, never an amount, so the rule reads the same
 * in any currency and at any income.
 */
import * as Currency from '../services/currency';
import { addMonths, currentMonthKey } from './monthUtils';

export const HISTORY_MONTHS = 6;
export const MIN_MONTHS_OFF = 4;
export const OFF_BY = 0.15;

// How long a suggestion the user turned down stays quiet.
const SNOOZE_MONTHS = 3;

// When the month on screen offers suggestions: its last days for the month ahead,
// its first days for itself.
const LAST_DAYS = 5;
const FIRST_DAYS = 7;

export const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * The month whose budgets the screen should offer to adjust, or null.
 * @param {string} shownMonth - YYYY-MM on screen
 * @param {Date} [now]
 * @returns {?string} YYYY-MM
 */
export const suggestionTargetMonth = (shownMonth, now = new Date()) => {
  const current = currentMonthKey(now);
  const next = addMonths(current, 1);
  if (shownMonth === next) return next;
  if (shownMonth !== current) return null;
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (day > daysInMonth - LAST_DAYS) return next;
  return day <= FIRST_DAYS ? current : null;
};

/**
 * What each month before `targetMonth` cost, oldest first.
 *
 * The month still running is filled in with what usually follows today in a month
 * (the median of the finished ones), so rent paid on the 1st is not counted twice
 * and groceries are not cut short.
 *
 * @param {Array<{date: string, amount: number}>} days - Spending by day, one currency
 * @param {Object} options
 * @param {string} options.targetMonth - YYYY-MM the budget is for
 * @param {?string} options.firstDate - YYYY-MM-DD of the first expense on record. A
 *   month that had already begun by then is left out: it says nothing about how
 *   little was spent.
 * @param {Date} [options.now]
 * @returns {Array<{month: string, amount: number, estimated: boolean}>}
 */
export const monthlySpending = (days, { targetMonth, firstDate, now = new Date() }) => {
  if (!firstDate) return [];
  const current = currentMonthKey(now);
  const today = `${current}-${String(now.getDate()).padStart(2, '0')}`;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const months = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(targetMonth, i - HISTORY_MONTHS))
    .filter(month => month <= current && `${month}-01` >= firstDate);

  const totals = new Map(months.map(month => [month, 0]));
  // What was spent after today's day of the month. A longer month's last days fall on
  // this month's last one: rent of the 30th is paid on the 28th in February.
  const tails = new Map(months.map(month => [month, 0]));
  for (const { date, amount } of days) {
    const month = date.slice(0, 7);
    // Operations can be dated ahead; those are part of the estimate already.
    if (!totals.has(month) || date > today) continue;
    totals.set(month, totals.get(month) + amount);
    if (Math.min(Number(date.slice(8, 10)), daysInMonth) > now.getDate()) tails.set(month, tails.get(month) + amount);
  }

  const usualTail = median(months.filter(month => month < current).map(month => tails.get(month)));
  return months.map(month => ({
    month,
    amount: totals.get(month) + (month === current ? usualTail : 0),
    estimated: month === current,
  }));
};

/** Two significant digits: 12 345 → 12 000, 678 → 680. */
const roundSuggestion = (amount, currency) => {
  const step = Math.max(
    10 ** (Math.floor(Math.log10(amount)) - 1),
    10 ** -Currency.getDecimalPlaces(currency),
  );
  return Currency.formatAmountTrimmed(Currency.roundToStep(amount, step, 'nearest', currency), currency);
};

/**
 * Compare a budget with what was spent.
 * @param {Object} params
 * @param {string} params.amount - The budget
 * @param {string} params.currency - Of the budget and of the months
 * @param {Array<{month: string, amount: number}>} params.months - See monthlySpending
 * @param {?string} [params.since] - YYYY-MM the amount was set for. Earlier months are
 *   not held against it: the user has already answered them.
 * @returns {?{direction: 'raise'|'lower'|'remove', amount: ?string, monthsOff: number,
 *   monthsSeen: number}} Null when the budget still fits. `amount` is null for `remove`,
 *   a budget nothing is spent from.
 */
export const suggestBudget = ({ amount, currency, months, since = null }) => {
  const budget = parseFloat(amount);
  if (!(budget > 0)) return null;
  const spent = months.filter(m => !since || m.month >= since).map(m => m.amount);
  const above = value => value > budget * (1 + OFF_BY);
  const below = value => value < budget * (1 - OFF_BY);
  const typical = median(spent);

  const result = (direction, monthsOff, newAmount) => ({
    direction, amount: newAmount, monthsOff, monthsSeen: spent.length,
  });

  const unused = spent.filter(value => value <= 0).length;
  if (unused >= MIN_MONTHS_OFF) return result('remove', unused, null);
  if (!(typical > 0)) return null;

  const rounded = roundSuggestion(typical, currency);
  const monthsAbove = spent.filter(above).length;
  if (monthsAbove >= MIN_MONTHS_OFF && above(parseFloat(rounded))) return result('raise', monthsAbove, rounded);
  const monthsBelow = spent.filter(below).length;
  if (monthsBelow >= MIN_MONTHS_OFF && below(parseFloat(rounded)) && parseFloat(rounded) > 0) {
    return result('lower', monthsBelow, rounded);
  }
  return null;
};

/* ── Suggestions the user turned down ─────────────────────────────────────── */

/**
 * What a budget tracks, as one string. A snooze is kept under it rather than under the
 * line's id: a one-time budget gets a new id every month it is copied into.
 */
export const budgetTargetKey = (line) => [line.categoryIds, line.sourceAccountIds]
  .map(ids => (ids ?? []).map(String).sort().join(','))
  .join('|');

// Removing is the far end of lowering: whoever keeps the amount keeps the budget.
const snoozeDirection = (direction) => (direction === 'raise' ? 'raise' : 'lower');

export const isSnoozed = (snoozes, line, direction, targetMonth) => {
  const snooze = snoozes?.[budgetTargetKey(line)];
  return !!snooze && snooze.direction === snoozeDirection(direction) && targetMonth < snooze.until;
};

/**
 * The stored snoozes with `rejected` added and the expired ones dropped.
 * @param {?Object} snoozes
 * @param {Array<{line: Object, direction: string}>} rejected
 * @param {string} targetMonth - YYYY-MM the suggestions were for
 * @returns {Object}
 */
export const withSnoozed = (snoozes, rejected, targetMonth) => {
  const kept = Object.entries(snoozes ?? {}).filter(([, snooze]) => targetMonth < snooze.until);
  const added = rejected.map(({ line, direction }) => [
    budgetTargetKey(line),
    { direction: snoozeDirection(direction), until: addMonths(targetMonth, SNOOZE_MONTHS) },
  ]);
  return Object.fromEntries([...kept, ...added]);
};
