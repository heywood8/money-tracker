/**
 * Year in Review: the figures behind the yearly story, the coin and the album.
 *
 * Pure functions over rows the database has already grouped (YearReviewDB). A
 * review carries numbers, ids and dates only; the words around them are put
 * together by the components, which know the language.
 */

import * as Currency from '../services/currency';
import { formatLocalDate } from './dateUtils';
import { parseLabels, displayLabel, isHiddenLabel } from './labelUtils';

/** The coin of the running year is struck, and offered, from this day of December. */
export const REVIEW_OPENS_DAY = 26;
/** In January the finished year is still offered up to this day. */
export const REVIEW_OFFER_ENDS_DAY = 10;
// A year with fewer records than this is not worth interrupting anyone for.
const MIN_RECORDS_FOR_OFFER = 10;
// Whoever made their very first record after this day of December has days to look
// back on, not a year.
const LAST_JOINING_DAY = 20;

const DECEMBER = 11;
const JANUARY = 0;
const MONTHS = 12;
const SILVER_MONTHS = 6;
const TOP_CATEGORIES = 5;
// A label used once or twice is an accident, not the label of the year.
const MIN_LABEL_USES = 3;
// Money left over from this share of the income on is the year's main trait.
const SAVER_LEFT_PERCENT = 15;
// Past this share of the days with spending, a day counts as an ordinary or an
// expensive one in the calendar.
const ORDINARY_DAY_FROM = 0.5;
const EXPENSIVE_DAY_FROM = 0.9;

/**
 * The year on offer right now: the running one in the last days of December, the
 * one just finished in the first days of January, none in between.
 * @param {Date} [now]
 * @returns {number|null}
 */
export const offeredYear = (now = new Date()) => {
  const month = now.getMonth();
  const day = now.getDate();
  if (month === DECEMBER && day >= REVIEW_OPENS_DAY) return now.getFullYear();
  if (month === JANUARY && day <= REVIEW_OFFER_ENDS_DAY) return now.getFullYear() - 1;
  return null;
};

/**
 * Whether a year has enough behind it to be offered. There is no sign-up date to
 * go by, so a user joined on the day of their first record: someone who brings a
 * year of history over from another app does have a year to look back on.
 * @param {number} year
 * @param {Array<{year: number, records: number, firstDay: string}>} recordedYears - newest first
 */
export const isWorthOffering = (year, recordedYears) => {
  const recorded = recordedYears.find((entry) => entry.year === year);
  if (!recorded || recorded.records < MIN_RECORDS_FOR_OFFER) return false;
  return recordedYears.at(-1).firstDay <= `${year}-12-${LAST_JOINING_DAY}`;
};

/** Whether a year's story can be opened: it is over, or in its last days. */
export const isReviewOpen = (year, now = new Date()) => {
  const current = now.getFullYear();
  if (year !== current) return year < current;
  return now.getMonth() === DECEMBER && now.getDate() >= REVIEW_OPENS_DAY;
};

/**
 * What the coin is made of. It rewards keeping records, never the sums.
 * @param {number} months - months with at least one record
 */
export const coinMetal = (months) => {
  if (months >= MONTHS) return 'gold';
  return months >= SILVER_MONTHS ? 'silver' : 'copper';
};

/** A part as a whole-number percentage, 0 when there is no whole. */
export const percentOf = (part, whole) => {
  const total = Number(whole);
  return total > 0 ? Math.round((Number(part) / total) * 100) : 0;
};

/** Every day of the year up to `lastDay`, as `YYYY-MM-DD`. */
const daysThrough = (year, lastDay) => {
  const days = [];
  for (let date = new Date(year, 0, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
    const day = formatLocalDate(date);
    if (day > lastDay) break;
    days.push(day);
  }
  return days;
};

const monthOf = (day) => Number(day.slice(5, 7)) - 1;

const longestStreak = (days, isRecorded) => {
  let best = { days: 0, from: null, to: null };
  let from = null;
  let length = 0;
  for (const day of days) {
    if (!isRecorded(day)) {
      length = 0;
      continue;
    }
    if (length === 0) from = day;
    length += 1;
    if (length > best.days) best = { days: length, from, to: day };
  }
  return best;
};

/** The top-level folder a category sits in, or the category itself. */
const rootOf = (categoryId, categoriesById) => {
  let current = categoriesById.get(categoryId);
  // Bounded, so a cycle left by a bad import cannot hang the screen.
  for (let depth = 0; current?.parentId && depth < 20; depth += 1) {
    const parent = categoriesById.get(current.parentId);
    if (!parent) break;
    current = parent;
  }
  return current ?? null;
};

const topCategoriesOf = (spentByCategory, spent, categoriesById) => {
  const totals = new Map();
  for (const [categoryId, total] of spentByCategory) {
    const root = rootOf(categoryId, categoriesById);
    if (root) totals.set(root.id, Currency.add(totals.get(root.id) || '0', total));
  }
  return [...totals]
    .sort((a, b) => Currency.compare(b[1], a[1]))
    .slice(0, TOP_CATEGORIES)
    .map(([id, total]) => ({ id, total, percent: percentOf(total, spent) }));
};

/**
 * The label used most often on expenses, or null when none was used enough.
 * Spellings that differ only in case are one label, shown as first written.
 */
const labelOfYear = (rows) => {
  const labels = new Map();
  for (const row of rows) {
    for (const label of parseLabels(row.description)) {
      const name = displayLabel(label);
      if (isHiddenLabel(label) || !name) continue;
      const key = name.toLowerCase();
      const entry = labels.get(key) || { name, count: 0, priced: 0, total: '0' };
      entry.count += 1;
      // A row in a currency without a rate is a use, but has no price to average.
      if (row.amount !== null) {
        entry.priced += 1;
        entry.total = Currency.add(entry.total, row.amount);
      }
      labels.set(key, entry);
    }
  }
  const [top] = [...labels.values()]
    .sort((a, b) => b.count - a.count || Currency.compare(b.total, a.total));
  if (!top || top.count < MIN_LABEL_USES) return null;
  const { name, count, priced, total } = top;
  return { name, count, total, average: priced > 0 ? Currency.divide(total, priced) : '0' };
};

/**
 * The spending calendar. A day is null when it is not part of the count (a month
 * without records, a day still to come), 0 without spending, 1 to 3 by how dear
 * it was against the year's other days, and 'max' for the dearest one.
 */
const buildCalendar = (days, activeMonths, spentByDay, hasSpending) => {
  const amounts = [...spentByDay.values()].map(Number).filter((amount) => amount > 0).sort((a, b) => a - b);
  const amountAt = (share) => amounts[Math.min(amounts.length - 1, Math.floor(amounts.length * share))];
  const ordinaryFrom = amountAt(ORDINARY_DAY_FROM);
  const expensiveFrom = amountAt(EXPENSIVE_DAY_FROM);

  let dearest = null;
  for (const [day, amount] of spentByDay) {
    if (!Currency.isPositive(amount)) continue;
    if (!dearest || Currency.compare(amount, dearest.amount) > 0) dearest = { day, amount };
  }

  const levelOf = (day) => {
    if (!hasSpending(day)) return 0;
    if (day === dearest?.day) return 'max';
    const amount = Number(spentByDay.get(day) || 0);
    if (amount >= expensiveFrom) return 3;
    return amount >= ordinaryFrom ? 2 : 1;
  };

  const months = Array.from({ length: MONTHS }, () => []);
  let zeroDays = 0;
  for (const day of days) {
    const month = monthOf(day);
    const level = activeMonths[month] ? levelOf(day) : null;
    if (level === 0) zeroDays += 1;
    months[month].push(level);
  }
  return { months, zeroDays, dearest };
};

const TRAVEL_ICON = /^(airplane|train|bag-suitcase|beach|island|sail|passport)/;
const FOOD_ICON = /^(food|silverware|hamburger|pizza|noodles|cart|coffee|egg)/;

const isAbout = (category, id, icon) => Boolean(category)
  && (category.id === id || icon.test(category.icon || ''));

/**
 * Who the user was this year. The first rule that fits wins, and every character
 * comes with the figures that earned it, so none of them is a guess.
 */
const characterOf = ({ isFirstYear, monthCount, left, topCategory }) => {
  if (isFirstYear && monthCount < SILVER_MONTHS) {
    return { key: 'newcomer', evidence: ['months', 'records', 'streak'] };
  }
  if (left && left.percent >= SAVER_LEFT_PERCENT) {
    return { key: 'saver', evidence: ['left', 'zeroDays', 'streak'] };
  }
  if (isAbout(topCategory, 'expense-travelling', TRAVEL_ICON)) {
    return { key: 'traveller', evidence: ['topShare', 'zeroDays', 'streak'] };
  }
  if (isAbout(topCategory, 'expense-food', FOOD_ICON)) {
    return { key: 'taster', evidence: ['topShare', 'zeroDays', 'streak'] };
  }
  return { key: 'keeper', evidence: ['records', 'streak', 'zeroDays'] };
};

/** What was left of the income: null without income, negative when overspent. */
const leftOver = (income, spent) => {
  if (!Currency.isPositive(income)) return null;
  const amount = Currency.subtract(income, spent);
  return { amount, percent: percentOf(amount, income) };
};

const totalsOf = (rows) => {
  let spent = '0';
  let income = '0';
  const spentByCategory = new Map();
  const spentByDay = new Map();
  for (const row of rows) {
    if (row.hidden || row.total === null) continue;
    if (row.type === 'income') income = Currency.add(income, row.total);
    if (row.type !== 'expense') continue;
    spent = Currency.add(spent, row.total);
    spentByDay.set(row.day, Currency.add(spentByDay.get(row.day) || '0', row.total));
    if (row.categoryId) {
      spentByCategory.set(row.categoryId, Currency.add(spentByCategory.get(row.categoryId) || '0', row.total));
    }
  }
  return { spent, income, spentByCategory, spentByDay };
};

/**
 * A whole year in figures.
 *
 * @param {Object} input
 * @param {number} input.year
 * @param {Array<{day: string, type: string, categoryId: ?string, hidden: boolean,
 *   count: number, total: ?string}>} input.rows - the year's records, grouped by
 *   day, type and category. `total` is in the review's currency, null when it
 *   could not be converted; `hidden` rows are kept out of the charts, so they
 *   count as records but not as money.
 * @param {Array<{description: string, amount: ?string}>} [input.labelRows] - the
 *   year's expenses that carry labels
 * @param {Array<Object>} input.previousRows - the same as `rows` for the year before
 * @param {Array<Object>} input.categories - all categories, as CategoriesContext has them
 * @param {boolean} input.isFirstYear - nothing was recorded before this year
 * @param {string} input.today - `YYYY-MM-DD`; later days are not counted
 * @returns {Object|null} null for a year without a single record
 */
export const buildYearReview = ({
  year, rows, labelRows = [], previousRows = [], categories = [], isFirstYear = false, today,
}) => {
  const counted = rows.filter((row) => row.day <= today);
  if (counted.length === 0) return null;

  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const days = daysThrough(year, today);

  const recordsByMonth = Array(MONTHS).fill(0);
  const recordedDays = new Set();
  const spendingDays = new Set();
  let records = 0;
  for (const row of counted) {
    records += row.count;
    recordsByMonth[monthOf(row.day)] += row.count;
    recordedDays.add(row.day);
    if (row.type === 'expense' && !row.hidden) spendingDays.add(row.day);
  }
  const activeMonths = recordsByMonth.map((count) => count > 0);
  const monthCount = activeMonths.filter(Boolean).length;
  const countedDays = days.filter((day) => activeMonths[monthOf(day)]).length;

  const { spent, income, spentByCategory, spentByDay } = totalsOf(counted);
  const topCategories = topCategoriesOf(spentByCategory, spent, categoriesById);
  const calendar = buildCalendar(days, activeMonths, spentByDay, (day) => spendingDays.has(day));
  const left = leftOver(income, spent);
  const hasCalendar = spendingDays.size > 0;
  const character = characterOf({
    isFirstYear, monthCount, left, topCategory: categoriesById.get(topCategories[0]?.id),
  });

  const before = totalsOf(previousRows);
  const previous = previousRows.length === 0 ? null : {
    year: year - 1,
    topCategoryId: topCategoriesOf(before.spentByCategory, before.spent, categoriesById)[0]?.id ?? null,
    left: leftOver(before.income, before.spent),
  };

  return {
    year,
    isRunning: today <= `${year}-12-31`,
    records,
    recordsByMonth,
    activeMonths,
    monthCount,
    metal: coinMetal(monthCount),
    recordsPerDay: records / Math.max(1, countedDays),
    streak: longestStreak(days, (day) => recordedDays.has(day)),
    spent,
    income,
    left,
    topCategories,
    label: labelOfYear(labelRows),
    calendar: hasCalendar ? calendar : null,
    character: {
      ...character,
      // Nothing was spent, or it was kept out of the charts: there is no count of
      // days without spending to cite.
      evidence: character.evidence.filter((kind) => kind !== 'zeroDays' || hasCalendar),
    },
    previous,
  };
};

/**
 * The story's cards, in order. A card with nothing to say is left out rather than
 * shown empty.
 */
export const storyCards = (review) => [
  'cover',
  'records',
  review.topCategories.length > 0 && 'category',
  review.label && 'label',
  review.calendar && 'calendar',
  review.left && 'left',
  'character',
  'coin',
].filter(Boolean);

const COIN_UNITS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/**
 * How many records one coin of the monthly stacks stands for, so that the tallest
 * stack stays within `maxCoins`.
 */
export const coinUnit = (recordsByMonth, maxCoins) => {
  const most = Math.max(...recordsByMonth);
  return COIN_UNITS.find((unit) => most / unit <= maxCoins) ?? Math.ceil(most / maxCoins);
};
