import { subtract } from '../services/currency';

const balanceOf = (point) => point.actual ?? point.forecast ?? null;

/**
 * How the balance got to where it stands on a day of the chart: what that day
 * changed and what has changed since the period's first balance.
 *
 * Reads the chart's own records, so the figures are differences between two
 * points the reader sees on the line.
 *
 * @param {Array<{ day: number, actual: ?number, forecast: ?number }>} records
 * @param {number|null} day - The `day` of one of the records.
 * @param {{ daily?: boolean }} [options] - `daily: false` where neighbouring
 *   records are further than a day apart (the year view's weekly samples).
 * @returns {{ sinceDay: number, sinceStart: string, inDay: string|null }|null}
 *   null on the first day itself, which has nothing before it to compare with.
 */
export const balanceChange = (records, day, { daily = true } = {}) => {
  // The anchor at x = 0 is the first day's peak: a height on the chart, and no
  // day's closing balance.
  const points = records.filter((record) => record.day >= 1 && balanceOf(record) !== null);
  const index = points.findIndex((record) => record.day === day);
  if (index < 1) return null;

  const change = (from) => subtract(String(balanceOf(points[index])), String(balanceOf(from)));
  return {
    sinceDay: points[0].day,
    sinceStart: change(points[0]),
    inDay: daily ? change(points[index - 1]) : null,
  };
};
