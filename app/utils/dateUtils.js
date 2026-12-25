/**
 * The app's one definition of "what day is it".
 *
 * Every date the user sees or filters on is a **local** calendar day: an
 * operation entered at 01:00 on the 5th belongs to the 5th, whatever UTC thinks.
 * `toISOString().slice(0, 10)` gives the *UTC* day, so in UTC+3/+4 everything
 * booked between midnight and 03:00/04:00 local landed on the previous day — the
 * wrong month, the wrong budget, and invisible to duplicate detection, which
 * compares dates (`duplicateOperations.js`, `OperationsDB` `… AND date = ?`).
 *
 * These helpers replace three separate copies of the same padding code plus the
 * UTC fallbacks in the bank-notification pipeline.
 */

/**
 * Local calendar day of a Date, as `YYYY-MM-DD`.
 * @param {Date} date
 * @returns {string}
 */
export const formatLocalDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * An operation's calendar day as stored: `YYYY-MM-DD`, nothing after it.
 *
 * `operations.date` is a plain calendar day everywhere the app writes it, but a
 * CSV/JSON/Sheets import copied whatever the file carried, and a missing date
 * fell back to a full ISO timestamp (#773). A timestamped row broke every query
 * that compares the column as a string: "2026-08-31T10:00" is neither
 * <= "2026-08-31" nor >= "2026-09-01", so it fell out of every month's totals,
 * and the operations list built its next week window from it with
 * `new Date(date + 'T00:00:00')` — Invalid Date, zero rows, and a load-more that
 * never advanced past it again.
 *
 * A value that starts with a calendar day keeps just the day (what SQLite's
 * `date()` reads from it too); a Date becomes its local day; anything else is
 * returned unchanged for validation to deal with.
 *
 * @param {string|Date|null|undefined} value
 * @returns {string|Date|null|undefined}
 */
export const toOperationDate = (value) => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? value : formatLocalDate(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(trimmed) ? trimmed.slice(0, 10) : value;
  }
  return value;
};

/**
 * Local midnight of a stored calendar day. Tolerates a timestamp tail, which
 * `new Date(day + 'T00:00:00')` turned into an Invalid Date.
 *
 * @param {string} day - `YYYY-MM-DD`, optionally followed by a time
 * @returns {Date}
 */
export const parseLocalDay = (day) => new Date(`${String(day).slice(0, 10)}T00:00:00`);

/**
 * Today's local calendar day, as `YYYY-MM-DD`.
 * @returns {string}
 */
export const todayLocalDate = () => formatLocalDate(new Date());

/**
 * Local calendar day of an instant, as `YYYY-MM-DD`, or null when unusable.
 *
 * Accepts anything `new Date()` accepts: epoch millis (a notification's post
 * time) or an ISO timestamp (a pending row's `created_at`, which is stored as a
 * full UTC ISO string — slicing its first ten characters would hand back the UTC
 * day, which is exactly the bug this replaces).
 *
 * @param {number|string|Date|null|undefined} instant
 * @returns {string|null}
 */
export const localDateOf = (instant) => {
  if (instant === null || instant === undefined || instant === '') return null;
  const d = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(d.getTime())) return null;
  return formatLocalDate(d);
};

/**
 * The local calendar day `offset` days from today, as `YYYY-MM-DD`.
 *
 * `Date#setDate` walks the calendar, so it lands on the right day across DST
 * boundaries and month/year ends. The alternative — subtracting 86,400,000 ms —
 * is short by an hour on the spring-forward day, which is what made "Yesterday"
 * read as "Today" in the operations list once a year.
 *
 * @param {number} offset - Days from today; negative for the past.
 * @returns {string}
 */
export const localDateWithOffset = (offset) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return formatLocalDate(date);
};

const WEEKDAY_DAY_OPTIONS = { weekday: 'short', month: 'short', day: 'numeric' };
const SHORT_DAY_OPTIONS = { month: 'short', day: 'numeric' };

/**
 * Human label for a `YYYY-MM-DD` calendar day: "Today", "Yesterday", "Tomorrow",
 * or the date itself.
 *
 * The comparison is string-to-string rather than a millisecond difference
 * divided by 86,400,000: on the spring-forward day that quotient is 0.96 of a
 * day, so `Math.floor` made yesterday read as today.
 *
 * The date is formatted in the APP's language, not the device's — a user who
 * set Penny to Russian on an English phone was reading "Mon, Sep 1" in the
 * operations list and "1 сентября" in the Graphs drill-down.
 *
 * @param {string} dateString - A local calendar day, `YYYY-MM-DD`.
 * @param {Object} options
 * @param {Function} options.t - Translation function.
 * @param {string} [options.language] - App language code.
 * @param {boolean} [options.withWeekday=true] - Include the weekday in the
 *   fallback format. Off where the label has to fit a chip.
 * @param {boolean} [options.markOtherYears=false] - Add the year when the day is
 *   not in the current one. For a label that is the only report of a date the
 *   user is about to commit to; a list the user scrolled into has its own
 *   context and does not need it on every separator.
 * @returns {string}
 */
export const relativeDayLabel = (dateString, {
  t,
  language,
  withWeekday = true,
  markOtherYears = false,
}) => {
  if (dateString === localDateWithOffset(0)) return t('today');
  if (dateString === localDateWithOffset(-1)) return t('yesterday');
  if (dateString === localDateWithOffset(1)) return t('tomorrow');
  // T00:00:00 anchors the bare string to local midnight; a bare date parses as
  // UTC, which shifts the day west of Greenwich.
  const date = new Date(`${dateString}T00:00:00`);
  const options = withWeekday ? WEEKDAY_DAY_OPTIONS : SHORT_DAY_OPTIONS;
  // A day in another year says so where the caller asked. Without it "Sep 4" is
  // the same label whether the date-picker wheel landed on this year or the last
  // one, and on the quick-add chip that label is the only report of what the
  // next entry will be booked as.
  const offYear = markOtherYears && date.getFullYear() !== new Date().getFullYear();
  return date.toLocaleDateString(
    language || undefined,
    offYear ? { ...options, year: 'numeric' } : options,
  );
};

/**
 * The same day of the month, one month back, as a local `YYYY-MM-DD`.
 *
 * Months are not the same length, so "the same day last month" does not always
 * exist: there is no 31 February. The day is clamped DOWN to the previous
 * month's last day, so 31 March compares against 28 February (29 in a leap
 * year) and 31 May against 30 April.
 *
 * Clamping down rather than letting the date roll is the whole point of doing
 * this by hand: `setMonth(month - 1)` on 31 March lands on 3 March, which is a
 * day in the *current* month — the comparison would silently measure four days
 * instead of a month.
 *
 * @param {Date} [from=new Date()] - The day to step back from.
 * @returns {string} local calendar day, `YYYY-MM-DD`
 */
export const sameDayPreviousMonth = (from = new Date()) => {
  const year = from.getFullYear();
  const month = from.getMonth();
  // Day 0 of this month is the last day of the previous one, and the Date
  // constructor rolls a month of -1 back into December of the previous year —
  // so January needs no special case here.
  const lastDayOfPreviousMonth = new Date(year, month, 0).getDate();
  const day = Math.min(from.getDate(), lastDayOfPreviousMonth);
  return formatLocalDate(new Date(year, month - 1, day));
};
