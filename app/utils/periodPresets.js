import { formatLocalDate } from './dateUtils';

/**
 * Period presets for the operations search: a preset id resolved against a day
 * into the plain `{ startDate, endDate }` the search state already stores.
 *
 * Only the dates are persisted, never the preset id, so "This month" applied in
 * November is a November range in December. `matchPeriodPreset` is the reverse
 * lookup the chip label uses, and it answers for the day it is asked on: a stale
 * range matches nothing and the chip shows the formatted dates instead.
 *
 * Every date is a local calendar day (`formatLocalDate`), the app's one
 * definition of "what day is it". Dates are built from year/month/day parts, so
 * month ends, leap Februaries and DST changes need no special case.
 */

export const PERIOD_PRESETS = ['this_month', 'last_month', 'last_30_days', 'this_year'];

const range = (start, end) => ({
  startDate: formatLocalDate(start),
  endDate: formatLocalDate(end),
});

/**
 * @param {'this_month'|'last_month'|'last_30_days'|'this_year'} preset
 * @param {Date} [today=new Date()]
 * @returns {{ startDate: string, endDate: string } | null} null for an unknown preset
 */
export const resolvePeriodPreset = (preset, today = new Date()) => {
  const year = today.getFullYear();
  const month = today.getMonth();
  switch (preset) {
  case 'this_month':
    // Day 0 of the next month is the last day of this one.
    return range(new Date(year, month, 1), new Date(year, month + 1, 0));
  case 'last_month':
    // A month of -1 rolls back into December of the previous year.
    return range(new Date(year, month - 1, 1), new Date(year, month, 0));
  case 'last_30_days':
    // Today and the 29 days before it: thirty calendar days, today included.
    return range(new Date(year, month, today.getDate() - 29), new Date(year, month, today.getDate()));
  case 'this_year':
    return range(new Date(year, 0, 1), new Date(year, 11, 31));
  default:
    return null;
  }
};

/**
 * Every preset whose range for `today` equals `dateRange`, in `PERIOD_PRESETS`
 * order. Two presets can give the same range (on the 30th of a 30-day month
 * "Last 30 days" is the whole month). The Period sheet marks all of them, so the
 * one the user tapped is never left unmarked.
 * @param {{ startDate: string|null, endDate: string|null }|null|undefined} dateRange
 * @param {Date} [today=new Date()]
 * @returns {string[]}
 */
export const matchPeriodPresets = (dateRange, today = new Date()) => {
  if (!dateRange || !dateRange.startDate || !dateRange.endDate) return [];
  return PERIOD_PRESETS.filter((preset) => {
    const resolved = resolvePeriodPreset(preset, today);
    return resolved.startDate === dateRange.startDate && resolved.endDate === dateRange.endDate;
  });
};

/**
 * The preset whose range for `today` equals `dateRange`, or null. When several
 * match, the first in `PERIOD_PRESETS` wins, so the calendar presets are named
 * before "Last 30 days"; this is what the chip and the pill read.
 * @param {{ startDate: string|null, endDate: string|null }|null|undefined} dateRange
 * @param {Date} [today=new Date()]
 * @returns {string|null}
 */
export const matchPeriodPreset = (dateRange, today = new Date()) => (
  matchPeriodPresets(dateRange, today)[0] ?? null
);
