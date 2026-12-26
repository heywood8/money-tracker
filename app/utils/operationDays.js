import { sumSpending } from './upcomingOperations';

const sameRows = (a, b) => a.length === b.length && a.every((row, index) => row === b[index]);

/**
 * The list's days, newest first, each with its operations and what was spent.
 *
 * A day whose rows have not changed is the very object of `previous`, so a page of
 * history landing in the middle of a scroll neither sums nor redraws the days above it.
 *
 * @param {Array} operations
 * @param {Map} currencyByAccountId
 * @param {{ days: Array, currencyByAccountId: Map }|null} previous - The last result
 *   and the currencies it was summed with
 * @returns {Array<{ type: string, id: string, date: string, operations: Array, spendingSums: Object }>}
 */
export const groupByDay = (operations, currencyByAccountId, previous = null) => {
  const sorted = [...operations].sort((a, b) => new Date(b.date) - new Date(a.date));
  const days = [];
  sorted.forEach((operation) => {
    const last = days[days.length - 1];
    if (last && last.date === operation.date) last.operations.push(operation);
    else days.push({ date: operation.date, operations: [operation] });
  });

  const reusable = new Map(
    previous?.currencyByAccountId === currencyByAccountId
      ? previous.days.map(day => [day.date, day])
      : [],
  );
  return days.map(({ date, operations: rows }) => {
    const before = reusable.get(date);
    if (before && sameRows(before.operations, rows)) return before;
    return {
      type: 'dateGroup',
      id: `group-${date}`,
      date,
      operations: rows,
      spendingSums: sumSpending(rows, currencyByAccountId),
    };
  });
};
