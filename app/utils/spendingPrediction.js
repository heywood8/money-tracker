/**
 * The month-end spending forecast on the Graphs screen.
 *
 * The forecast carries a daily spending rate across the days left in the month.
 * That rate is averaged over the last 30 days, not over the month so far:
 * spending is lumpy (rent on the 1st, a big purchase on the 3rd), and averaged
 * over only the few days elapsed, one such day dominates the rate and the
 * projection swings wildly until the month is well underway. Thirty trailing
 * days hold a whole cycle of those lumps, so the rate means the same thing on
 * the 2nd as on the 28th.
 */
import { roundToStep } from '../services/currency';
import { parseLocalDay } from './dateUtils';

export const SPENDING_WINDOW_DAYS = 30;

const DAY_MS = 86400000;

// Whole calendar days from one local day to another. Measured on UTC dates so a
// DST switch inside the span can't round it a day short or long.
const daysBetween = (from, to) => Math.round(
  (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate())
    - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / DAY_MS,
);

/**
 * First day of the trailing window that ends today, today included.
 *
 * @param {Date} now
 * @returns {Date} local midnight
 */
export const spendingWindowStart = (now) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SPENDING_WINDOW_DAYS - 1));

/**
 * How many days the window's spending is spread over.
 *
 * Normally the full 30. An account younger than that was not tracked before its
 * first operation, and counting those days would dilute the average — a week of
 * spending divided by 30 forecasts a quarter of the real rate. The window's
 * total needs no matching change: there is nothing to sum before the first
 * operation, so the full window and the shortened one hold the same spending.
 *
 * @param {Date} now
 * @param {string|null} firstActivityDate - 'YYYY-MM-DD' of the first operation; null when unknown
 * @returns {number} 1…SPENDING_WINDOW_DAYS
 */
export const spendingWindowDays = (now, firstActivityDate) => {
  const start = spendingWindowStart(now);
  if (!firstActivityDate) return SPENDING_WINDOW_DAYS;
  const first = parseLocalDay(firstActivityDate);
  if (Number.isNaN(first.getTime()) || first <= start) return SPENDING_WINDOW_DAYS;
  // A first operation dated after today still leaves today itself to divide by.
  return Math.max(1, Math.min(SPENDING_WINDOW_DAYS, daysBetween(first, now) + 1));
};

/**
 * The forecast for the selected period, or null when it has none: only the
 * running month has days left to forecast, nothing spent means nothing to carry
 * forward, and without the window's figures there is no rate to carry.
 *
 * @param {object} params
 * @param {number} params.monthToDateExpenses - spent from the 1st through today
 * @param {number|null} [params.recentExpenses] - spent over the trailing window
 * @param {number|null} [params.recentDays] - the window's length (spendingWindowDays)
 * @param {number} params.selectedYear
 * @param {number|null} params.selectedMonth - 0-based; null for the whole-year view
 * @param {{step: number, mode: string}|null} [params.rounding] - the account's
 *   rounding (accountRateRounding); the daily rate is rounded the same way
 * @param {Date} [params.now]
 * @returns {{
 *   currentSpending: number, predictedTotal: number, predictedRemaining: number,
 *   dailyAverage: number, daysElapsed: number, daysInMonth: number, percentElapsed: number,
 * }|null}
 */
export const computeSpendingPrediction = ({
  monthToDateExpenses,
  recentExpenses = null,
  recentDays = null,
  selectedYear,
  selectedMonth,
  rounding = null,
  now = new Date(),
}) => {
  if (selectedMonth === null || selectedMonth === undefined) return null;
  if (selectedYear !== now.getFullYear() || selectedMonth !== now.getMonth()) return null;

  const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  // Days elapsed includes today: the month-to-date total covers the 1st through
  // today, so the days left to forecast start tomorrow.
  const daysElapsed = now.getDate();

  // The window's figures arrive with the running month's load. Until they do,
  // the totals on hand still belong to the period the user just left, and a
  // forecast built from them would be another month's spending.
  if (!Number.isFinite(recentExpenses) || !(recentDays > 0)) return null;
  const dailyAverage = dailySpendingRate(recentExpenses, recentDays, rounding);

  if (monthToDateExpenses === 0 && dailyAverage === 0) return null;

  const predictedTotal = monthToDateExpenses + dailyAverage * (daysInMonth - daysElapsed);

  return {
    currentSpending: monthToDateExpenses,
    predictedTotal,
    predictedRemaining: predictedTotal - monthToDateExpenses,
    dailyAverage,
    daysElapsed,
    daysInMonth,
    percentElapsed: (daysElapsed / daysInMonth) * 100,
  };
};

/**
 * The account's rounding, as the daily rate is rounded: the step and direction
 * its automatic operations are rounded with (10, 100 or 1000; nearest, up or
 * down). Null when the account rounds nothing, or for no account at all (the
 * net-worth view).
 *
 * @param {Object|null|undefined} account
 * @returns {{step: number, mode: string}|null}
 */
export const accountRateRounding = (account) => {
  const step = Number(account?.autoTxnRounding ?? account?.auto_txn_rounding);
  if (!Number.isFinite(step) || step <= 0) return null;
  return { step, mode: account?.autoTxnRoundingMode ?? account?.auto_txn_rounding_mode ?? 'nearest' };
};

/**
 * The trailing window's spending as a daily rate: the rate every month-end
 * forecast runs at. Zero when there is no window to divide by or no readable
 * total, so a forecast built on it stays put rather than turning into NaN.
 *
 * With a rounding (accountRateRounding) the rate is rounded to the account's
 * step in its direction, as its operations are: a balance kept in whole
 * hundreds then forecasts a whole hundred too, since every day left takes a
 * multiple of the step off it.
 *
 * @param {number} recentExpenses - spent over the trailing window
 * @param {number} recentDays - the window's length (spendingWindowDays)
 * @param {{step: number, mode: string}|null} [rounding]
 * @returns {number}
 */
export const dailySpendingRate = (recentExpenses, recentDays, rounding = null) => {
  if (!Number.isFinite(recentExpenses) || !(recentDays > 0)) return 0;
  const rate = recentExpenses / recentDays;
  if (!rounding) return rate;
  return parseFloat(roundToStep(rate, rounding.step, rounding.mode));
};

/**
 * Where a balance lands on the 1st of next month if spending holds at
 * `dailyAverage`: the end point of the balance chart's forecast line, and the
 * figure the home-screen forecast widget prints for each account. One function
 * for both, so the widget and the chart cannot drift apart.
 *
 * Spending only: income and transfers are not projected. The forecast is the
 * balance the next month opens with, so every day from today through the
 * month's last day is spent at the rate: today counts as a whole day, since
 * the balance holds only what today has spent so far (at 01:00 on the 29th of
 * a 30-day month, two days are left). On the month's last day one day of
 * spending is still ahead.
 *
 * @param {object} params
 * @param {number} params.balance - the balance now
 * @param {number} params.dailyAverage - the spending rate (dailySpendingRate)
 * @param {Date} [params.now]
 * @returns {{forecast: number, daysLeft: number}}
 */
export const forecastMonthEndBalance = ({ balance, dailyAverage, now = new Date() }) => {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;
  return { forecast: balance - dailyAverage * daysLeft, daysLeft };
};
