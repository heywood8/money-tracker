/**
 * The month-end spending forecast on the Graphs screen and the home-screen widget.
 *
 * Each day left in the month is forecast as a blend of two estimates:
 *
 *   spend(day) = SHAPE_WEIGHT × shape(day) + (1 − SHAPE_WEIGHT) × dailyAverage
 *
 * - `dailyAverage`, the spending rate of the last 30 days (below);
 * - `shape(day)`, what the same day cost in the last three months, scaled to this
 *   month's pace (projectMonth): when in the month the money goes.
 *
 * The constants were picked by back-testing on several years of one real ledger
 * (every month forecast from ten of its days, seeing only what came before): the
 * month-end miss fell by about a seventh against the flat rate alone. One past
 * month instead of three was not measurably better than the flat rate: it is
 * mostly its own accidents.
 *
 * Every one of them is a ratio or a count of days, never an amount: what counts as
 * a large payment, and the pace, are read off the account's own spending, whatever
 * its currency and size.
 *
 * The rate is averaged over the last 30 days, not over the month so far:
 * spending is lumpy (rent on the 1st, a big purchase on the 3rd), and averaged
 * over only the few days elapsed, one such day dominates the rate and the
 * projection swings wildly until the month is well underway. Thirty trailing
 * days hold a whole cycle of those lumps, so the rate means the same thing on
 * the 2nd as on the 28th.
 */
import { roundToStep } from '../services/currency';
import { formatLocalDate, parseLocalDay } from './dateUtils';

export const SPENDING_WINDOW_DAYS = 30;

// How many past months the forecast's shape is averaged over, and how much of the
// forecast follows it; the rest is the flat 30-day rate.
export const SHAPE_MONTHS = 3;
export const SHAPE_WEIGHT = 0.75;

// A day of a past month holds a large payment (rent, a big purchase) when
// it cost more than this many average days (largeDayLine). What is above the line
// repeats as it was; only what is below it is scaled by the month's pace.
const LARGE_DAY_FACTOR = 2;

// The pace starts at 1 and is moved by the days elapsed as if this many ordinary
// days had already gone exactly as that month's: a cheap first weekend must not
// halve the forecast.
const PACE_PRIOR_DAYS = 14;
const PACE_MIN = 0.5;
const PACE_MAX = 2;

// What a large day may come to, against a past bill, and still be that bill paid.
// Wider upwards: a day's total holds whatever else was bought that day.
const BILL_MIN_SHARE = 0.75;
const BILL_MAX_SHARE = 1.5;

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
 * First day whose spending the forecast reads day by day: the 1st of the month
 * SHAPE_MONTHS back.
 *
 * @param {Date} now
 * @returns {Date} local midnight
 */
export const forecastHistoryStart = (now) =>
  new Date(now.getFullYear(), now.getMonth() - SHAPE_MONTHS, 1);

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

const sum = (values) => values.reduce((total, value) => total + value, 0);

// The closest amount in `paid` that could have settled this bill, taken off the
// list so one payment settles one bill. False when there is none.
const takePayment = (paid, bill) => {
  let best = -1;
  paid.forEach((amount, i) => {
    if (amount < BILL_MIN_SHARE * bill || amount > BILL_MAX_SHARE * bill) return;
    if (best === -1 || Math.abs(amount - bill) < Math.abs(paid[best] - bill)) best = i;
  });
  if (best === -1) return false;
  paid.splice(best, 1);
  return true;
};

// The most a day of this month can cost and still be everyday spending. Two
// passes: a huge payment lifts the first mean so far that the rent would hide
// under it, so the second is taken with every day capped at the first line.
const largeDayLine = (days) => {
  const line = LARGE_DAY_FACTOR * (sum(days) / days.length);
  return LARGE_DAY_FACTOR * (sum(days.map(amount => Math.min(amount, line))) / days.length);
};

/**
 * What one past month says the days from today through this month's last will
 * cost, each day split in two:
 *
 * - `everyday` (up to the month's largeDayLine) is scaled by this month's pace:
 *   everyday spending on the days elapsed against the same days of that month.
 *   Undefined for a day that month did not have (the 31st after a 30-day one);
 * - `large`, a payment's part above that line, keeps its size, since rent does
 *   not grow with the groceries. It is dropped when this month already paid it:
 *   a large day of a similar amount with no counterpart among that month's
 *   elapsed days. A payment on a day this month does not have falls on its last.
 *
 * Pacing on the raw totals instead would be far worse than no pacing at all: one
 * purchase in the elapsed days multiplies the whole rest of the month.
 *
 * Two more rules looked right and made the back-test worse: expecting a payment
 * that is late against the past month, and leaving out months with no spending.
 *
 * @param {number[]} past - that month's spending per day
 * @param {number[]} current - this month's, the 1st through today
 * @param {number} daysInMonth - this month's length
 * @returns {{everyday: Array<number|undefined>, large: number[]}} one entry per
 *   day from today in each
 */
const projectMonth = (past, current, daysInMonth) => {
  const largeLine = largeDayLine(past);
  const capped = (amount) => Math.min(amount, largeLine);
  const isLarge = (amount) => amount > largeLine;

  // Pace: finished days only. Today is still being spent, and set against a
  // whole day of the past it would always read as a slow one.
  const today = current.length;
  const elapsed = Math.min(today - 1, past.length);
  const prior = PACE_PRIOR_DAYS * (sum(past.map(capped)) / past.length);
  const pastPace = sum(past.slice(0, elapsed).map(capped)) + prior;
  const pace = pastPace > 0
    ? Math.min(PACE_MAX, Math.max(PACE_MIN, (sum(current.slice(0, elapsed).map(capped)) + prior) / pastPace))
    : 1;

  // Large payments made this month, today's included, less those the past month
  // had also made by now: what is left was paid ahead of that month's day.
  const paidAhead = current.filter(isLarge);
  past.slice(0, elapsed).filter(isLarge).forEach(bill => takePayment(paidAhead, bill));

  const daysLeft = daysInMonth - today + 1;
  const everyday = Array.from({ length: daysLeft }, (_, i) => (
    today + i <= past.length ? pace * capped(past[today + i - 1]) : undefined
  ));
  const large = new Array(daysLeft).fill(0);
  past.slice(today - 1).forEach((amount, i) => {
    if (isLarge(amount) && !takePayment(paidAhead, amount)) {
      large[Math.min(i, daysLeft - 1)] += amount - largeLine;
    }
  });
  return { everyday, large };
};

/**
 * What the past SHAPE_MONTHS months say each day left will cost: the mean of
 * their projections (projectMonth), matched by day of the month. Only months the
 * account was tracked for from their 1st take part; null when there is none, or
 * nothing was spent in any of them.
 */
const pastMonthsShape = ({ dailyAverage, dailyExpenses, firstActivityDate, now }) => {
  if (!dailyExpenses || !firstActivityDate) return null;
  const year = now.getFullYear();
  const month = now.getMonth();
  const first = parseLocalDay(firstActivityDate);
  if (Number.isNaN(first.getTime())) return null;

  const readDays = (monthIndex, count) => Array.from({ length: count }, (_, i) => (
    parseFloat(dailyExpenses[formatLocalDate(new Date(year, monthIndex, i + 1))]) || 0
  ));
  const pastMonths = [];
  for (let back = 1; back <= SHAPE_MONTHS; back++) {
    if (first > new Date(year, month - back, 1)) break;
    pastMonths.push(readDays(month - back, new Date(year, month - back + 1, 0).getDate()));
  }
  if (!pastMonths.some(days => sum(days) > 0)) return null;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const current = readDays(month, now.getDate());
  const projections = pastMonths.map(days => projectMonth(days, current, daysInMonth));
  return projections[0].large.map((_, i) => {
    const known = projections.map(({ everyday }) => everyday[i]).filter(amount => amount !== undefined);
    const everyday = known.length > 0 ? sum(known) / known.length : dailyAverage;
    return everyday + sum(projections.map(({ large }) => large[i])) / projections.length;
  });
};

/**
 * The spending ahead of a balance, as running totals: entry i is what the first
 * i + 1 days from today cost together, so the last entry is everything spent
 * before the 1st of next month. Both forecasts (the balance chart's line, the
 * home-screen widget) subtract these from the balance.
 *
 * Today counts as a whole day (see forecastMonthEndBalance). Without a usable
 * past month every day costs `dailyAverage`.
 *
 * With a rounding (accountRateRounding) the running totals land on the account's
 * step, not each day on its own: rounding thirty days up one by one would add up
 * to half a month of steps nobody spends.
 *
 * @param {object} params
 * @param {number} params.dailyAverage - the 30-day rate (dailySpendingRate)
 * @param {Object<string, string|number>|null} [params.dailyExpenses] - 'YYYY-MM-DD' →
 *   spent that day, from forecastHistoryStart through today
 * @param {string|null} [params.firstActivityDate] - 'YYYY-MM-DD' of the first
 *   operation; null when there is none
 * @param {{step: number, mode: string}|null} [params.rounding]
 * @param {Date} [params.now]
 * @returns {number[]} one entry per day from today through the month's last
 */
export const forecastSpendingAhead = ({
  dailyAverage,
  dailyExpenses = null,
  firstActivityDate = null,
  rounding = null,
  now = new Date(),
}) => {
  const shape = pastMonthsShape({ dailyAverage, dailyExpenses, firstActivityDate, now });
  if (!shape) {
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    return Array.from({ length: daysLeft }, (_, i) => dailyAverage * (i + 1));
  }
  let total = 0;
  return shape.map((amount) => {
    total += SHAPE_WEIGHT * amount + (1 - SHAPE_WEIGHT) * dailyAverage;
    return rounding ? parseFloat(roundToStep(total, rounding.step, rounding.mode)) : total;
  });
};

/**
 * The running totals as they stand with `daysLeft` days to go: a screen left open
 * past midnight still holds yesterday's, whose first day is over.
 *
 * @param {number[]} spendingAhead - running totals (forecastSpendingAhead)
 * @param {number} daysLeft - days from today through the month's last
 * @returns {number[]}
 */
export const spendingAheadWithDaysLeft = (spendingAhead, daysLeft) => {
  const passed = spendingAhead.length - daysLeft;
  if (passed <= 0 || daysLeft <= 0) return spendingAhead;
  return spendingAhead.slice(passed).map(total => total - spendingAhead[passed - 1]);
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
 * @param {Object|null} [params.dailyExpenses] - see forecastSpendingAhead
 * @param {string|null} [params.firstActivityDate] - see forecastSpendingAhead
 * @param {number} params.selectedYear
 * @param {number|null} params.selectedMonth - 0-based; null for the whole-year view
 * @param {{step: number, mode: string}|null} [params.rounding] - the account's
 *   rounding (accountRateRounding); the forecast is rounded the same way
 * @param {Date} [params.now]
 * @returns {{
 *   currentSpending: number, predictedTotal: number, predictedRemaining: number,
 *   dailyAverage: number, spendingAhead: number[],
 *   daysElapsed: number, daysInMonth: number, percentElapsed: number,
 * }|null}
 */
export const computeSpendingPrediction = ({
  monthToDateExpenses,
  recentExpenses = null,
  recentDays = null,
  dailyExpenses = null,
  firstActivityDate = null,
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

  const spendingAhead = forecastSpendingAhead({
    dailyAverage, dailyExpenses, firstActivityDate, rounding, now,
  });
  if (monthToDateExpenses === 0 && spendingAhead[spendingAhead.length - 1] === 0) return null;

  // Today is already in the month-to-date total, so its share is taken off.
  const predictedRemaining = spendingAhead[spendingAhead.length - 1] - spendingAhead[0];

  return {
    currentSpending: monthToDateExpenses,
    predictedTotal: monthToDateExpenses + predictedRemaining,
    predictedRemaining,
    dailyAverage,
    spendingAhead,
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
 * The trailing window's spending as a daily rate: the level every month-end
 * forecast is built on. Zero when there is no window to divide by or no readable
 * total, so a forecast built on it stays put rather than turning into NaN.
 *
 * With a rounding (accountRateRounding) the rate is rounded to the account's
 * step in its direction, as its operations are.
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
 * Where a balance lands on the 1st of next month once the spending ahead of it
 * (forecastSpendingAhead) is taken off: the end point of the balance chart's forecast line, and the
 * figure the home-screen forecast widget prints for each account. One function
 * for both, so the widget and the chart cannot drift apart.
 *
 * Spending only: income and transfers are not projected. The forecast is the
 * balance the next month opens with, so every day from today through the
 * month's last day is spent in full: today counts as a whole day, since
 * the balance holds only what today has spent so far (at 01:00 on the 29th of
 * a 30-day month, two days are left). On the month's last day one day of
 * spending is still ahead.
 *
 * @param {object} params
 * @param {number} params.balance - the balance now
 * @param {number[]} params.spendingAhead - running totals (forecastSpendingAhead)
 * @returns {number}
 */
export const forecastMonthEndBalance = ({ balance, spendingAhead }) =>
  balance - spendingAhead[spendingAhead.length - 1];
