import { queryAll } from './db';
import { convertWithRateMap, fetchRatesToTarget } from './OperationsDB';
import { sumMoneySql } from './sqlMoney';
import { buildYearReview } from '../utils/yearReview';
import { todayLocalDate } from '../utils/dateUtils';

/**
 * Reads for the Year in Review. Balance adjustments (shadow categories) are not
 * something the user did, so they are left out everywhere. Operations kept out of
 * the charts still count as records, but not as money.
 */

// A CSV or SQLite import can leave a time behind the date.
const DAY = 'substr(o.date, 1, 10)';
const NOT_ADJUSTMENT = '(c.is_shadow IS NULL OR c.is_shadow = 0)';
const HIDDEN = 'COALESCE(o.exclude_from_charts, 0)';

const yearStart = (year) => `${year}-01-01`;

/**
 * The years with at least one record, newest first: how many records each has, and
 * the day of its first one.
 * @returns {Promise<Array<{year: number, records: number, firstDay: string}>>}
 */
export const getRecordedYears = async () => {
  const rows = await queryAll(
    `SELECT substr(o.date, 1, 4) AS year, COUNT(*) AS records, MIN(${DAY}) AS firstDay
     FROM operations o
     JOIN accounts a ON o.account_id = a.id
     LEFT JOIN categories c ON o.category_id = c.id
     WHERE ${NOT_ADJUSTMENT} AND ${DAY} <= ?
     GROUP BY 1
     ORDER BY 1 DESC`,
    [todayLocalDate()],
  );
  return (rows || [])
    .map((row) => ({ year: Number(row.year), records: row.records, firstDay: row.firstDay }))
    .filter((row) => Number.isInteger(row.year) && row.year > 0);
};

const readRecords = (fromYear, toYear) => queryAll(
  `SELECT ${DAY} AS day, o.type, o.category_id, a.currency, ${HIDDEN} AS hidden,
          COUNT(*) AS count, ${sumMoneySql()} AS total
   FROM operations o
   JOIN accounts a ON o.account_id = a.id
   LEFT JOIN categories c ON o.category_id = c.id
   WHERE o.date >= ? AND o.date < ? AND ${NOT_ADJUSTMENT}
   GROUP BY 1, 2, 3, 4, 5
   ORDER BY 1`,
  [yearStart(fromYear), yearStart(toYear + 1)],
);

const readLabelled = (fromYear, toYear) => queryAll(
  `SELECT ${DAY} AS day, o.description, o.amount, a.currency
   FROM operations o
   JOIN accounts a ON o.account_id = a.id
   LEFT JOIN categories c ON o.category_id = c.id
   WHERE o.date >= ? AND o.date < ? AND ${NOT_ADJUSTMENT}
     AND o.type = 'expense' AND ${HIDDEN} = 0
     AND o.description IS NOT NULL AND o.description != ''
   ORDER BY 1`,
  [yearStart(fromYear), yearStart(toYear + 1)],
);

const groupByYear = (rows) => {
  const byYear = new Map();
  for (const row of rows) {
    const year = Number(row.day.slice(0, 4));
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(row);
  }
  return byYear;
};

/**
 * Reviews of the given years in one currency; amounts in the others are converted
 * at today's rate, as on the Graphs tab. The years are read in one go, from the
 * one before the earliest (every review looks back a year).
 *
 * @param {number[]} years
 * @param {string} currency
 * @param {Array<Object>} categories
 * @returns {Promise<Map<number, Object>>} a year without records has no entry. On
 *   top of `buildYearReview`, a review has `unconverted`: the currencies with no
 *   rate, whose money is missing from that year's totals
 */
export const loadYearReviews = async (years, currency, categories) => {
  const reviews = new Map();
  if (years.length === 0 || !currency) return reviews;
  const from = Math.min(...years) - 1;
  const to = Math.max(...years);
  const [recordRows, labelledRows, recorded] = await Promise.all([
    readRecords(from, to), readLabelled(from, to), getRecordedYears(),
  ]);

  const currencies = new Set(recordRows.filter((row) => row.type !== 'transfer').map((row) => row.currency));
  const rates = await fetchRatesToTarget(currencies, currency);
  const convert = (amount, fromCurrency) => (
    convertWithRateMap(String(amount ?? '0'), fromCurrency, currency, rates)
  );

  const records = groupByYear(recordRows.map((row) => ({
    day: row.day,
    type: row.type,
    categoryId: row.category_id,
    hidden: Boolean(row.hidden),
    count: row.count,
    currency: row.currency,
    // A transfer moves money between the user's own accounts: nothing to total.
    total: row.type === 'transfer' ? null : convert(row.total, row.currency),
  })));
  const labelled = groupByYear(labelledRows.map((row) => ({
    day: row.day,
    description: row.description,
    amount: convert(row.amount, row.currency),
  })));

  const today = todayLocalDate();
  const firstYear = recorded.at(-1)?.year;
  for (const year of years) {
    const rows = records.get(year) ?? [];
    const review = buildYearReview({
      year,
      rows,
      labelRows: (labelled.get(year) ?? []).filter((row) => row.day <= today),
      previousRows: records.get(year - 1) ?? [],
      categories,
      isFirstYear: year === firstYear,
      today,
    });
    if (!review) continue;
    const missing = rows.filter((row) => (
      row.total === null && row.type !== 'transfer' && !row.hidden && row.day <= today
    ));
    reviews.set(year, { ...review, unconverted: [...new Set(missing.map((row) => row.currency))] });
  }
  return reviews;
};
