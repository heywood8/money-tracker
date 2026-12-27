import * as Currency from '../services/currency';
import { formatLocalDate } from './dateUtils';

/**
 * What a period on the Graphs screen is compared with: the one before it. A
 * period still running is compared over the days it has had, the 1st to the 26th
 * with the 1st to the 26th: against a whole month it would read as a saving until
 * its last day.
 */

const lastDayOf = (year, month) => new Date(year, month + 1, 0).getDate();

const range = (start, end) => ({ start: formatLocalDate(start), end: formatLocalDate(end) });

/**
 * The two date ranges to compare, or null when the period has not begun.
 *
 * @param {number} year
 * @param {number|null} month - 0-based, null for the whole year
 * @param {Date} [now]
 * @returns {{ current: Object, previous: Object, partial: boolean }|null}
 *   ranges as { start, end }, YYYY-MM-DD; `partial` when `previous` is cut short
 */
export const comparisonRanges = (year, month, now = new Date()) => {
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth();
  const today = now.getDate();

  if (month === null) {
    if (year > thisYear) return null;
    const running = year === thisYear;
    // 29 February has no counterpart in the year before.
    const sameDay = Math.min(today, lastDayOf(year - 1, thisMonth));
    const partial = running && !(thisMonth === 11 && today === 31);
    return {
      current: range(new Date(year, 0, 1), running ? now : new Date(year, 11, 31)),
      previous: range(new Date(year - 1, 0, 1), partial
        ? new Date(year - 1, thisMonth, sameDay)
        : new Date(year - 1, 11, 31)),
      partial,
    };
  }

  if (year > thisYear || (year === thisYear && month > thisMonth)) return null;
  const running = year === thisYear && month === thisMonth;
  const previousStart = new Date(year, month - 1, 1);
  const previousLast = lastDayOf(previousStart.getFullYear(), previousStart.getMonth());
  const previousDay = running && today < lastDayOf(year, month)
    ? Math.min(today, previousLast)
    : previousLast;
  return {
    current: range(new Date(year, month, 1), running ? now : new Date(year, month + 1, 0)),
    previous: range(previousStart, new Date(previousStart.getFullYear(), previousStart.getMonth(), previousDay)),
    partial: previousDay < previousLast,
  };
};

const localeDate = (date, language, options) => {
  try {
    return date.toLocaleDateString(language || undefined, options).replace(/\s*г\.$/, '');
  } catch {
    return date.toLocaleDateString(undefined, options);
  }
};

// «к январю», «к маю», «к августу»: Intl only gives the nominative, and every
// Russian month follows one of these two endings.
const russianDative = (month) => (
  /[ьй]$/.test(month) ? month.replace(/[ьй]$/, 'ю') : `${month}у`
);

/**
 * The period compared with, named as short as it goes: "Nov", "Nov 1–26",
 * "2025", "Dec 26, 2025" (a year up to that day).
 *
 * @param {{ previous: { start: string, end: string }, partial: boolean }} ranges
 * @param {boolean} wholeYear
 * @param {string} [language]
 * @returns {string}
 */
export const comparedPeriodLabel = ({ previous, partial }, wholeYear, language) => {
  const end = new Date(`${previous.end}T00:00:00`);
  if (wholeYear) {
    return partial
      ? localeDate(end, language, { day: 'numeric', month: 'short', year: 'numeric' })
      : String(end.getFullYear());
  }
  if (!partial) {
    return language === 'ru'
      ? russianDative(localeDate(end, language, { month: 'long' }))
      : localeDate(end, language, { month: 'short' });
  }
  const label = localeDate(end, language, { day: 'numeric', month: 'short' });
  const day = end.getDate();
  if (day === 1) return label;
  // The day is the last number in every language that writes the month as one
  // too (11月26日).
  return label.replace(/(\d+)(?!.*\d)/, `1–${day}`);
};

/**
 * What a category (or all of them) came to in a set of per-category totals. A
 * category counts with everything under it.
 *
 * @param {Array<{ category_id: string, total: string }>} rows
 * @param {string} categoryId - 'all' for the whole
 * @param {Array} categories
 * @returns {string} A decimal string
 */
export const totalForCategory = (rows, categoryId, categories) => {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const belongs = (id) => {
    let current = byId.get(id);
    if (categoryId === 'all') return !!current;
    while (current) {
      if (current.id === categoryId) return true;
      current = byId.get(current.parentId);
    }
    return false;
  };
  return rows.reduce(
    (sum, row) => (belongs(row.category_id) ? Currency.add(sum, row.total) : sum),
    '0',
  );
};

/**
 * How one total moved against another: "-12%", "+18%", "0%", and "×12" from ten
 * times on, where a percentage stops being read. Null with nothing to compare to.
 *
 * @param {string} current
 * @param {string} previous
 * @returns {string|null}
 */
export const changeText = (current, previous) => {
  const before = parseFloat(previous);
  const now = parseFloat(current);
  if (!(before > 0) || !Number.isFinite(now)) return null;
  const ratio = now / before;
  if (ratio >= 10) return `×${Math.round(ratio)}`;
  // `|| 0` drops the sign of a -0.
  const percent = Math.round((ratio - 1) * 100) || 0;
  return `${percent > 0 ? '+' : ''}${percent}%`;
};
