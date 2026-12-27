/**
 * Reads what utils/budgetSuggestions.js decides on: a month's expense budgets and
 * the months of spending behind them.
 *
 * Only expense budgets are looked at. A transfer line is a goal ("put this much
 * aside"), and falling short of a goal is no reason to lower it.
 */
import { queryFirst } from './db';
import * as BudgetPlansDB from './BudgetPlansDB';
import { getDailySpendingForFilters } from './BudgetsDB';
import { fetchRatesToTarget, convertWithRateMap } from './OperationsDB';
import { PREF_KEYS, getJsonPreference, setJsonPreference } from './PreferencesDB';
import {
  HISTORY_MONTHS, MIN_MONTHS_OFF, budgetTargetKey, isSnoozed, monthlySpending, suggestBudget, withSnoozed,
} from '../utils/budgetSuggestions';
import { addMonths } from '../utils/monthUtils';
import { usualSpending } from '../utils/usualSpending';

/**
 * A budget's spending by day in the budget's own currency, or null when it cannot be
 * told: a currency without a rate, or (with conversion off) money spent only in
 * currencies the screen does not count.
 */
const loadDays = async (line, currency, { startDate, endDate, convertAll }) => {
  const rows = await getDailySpendingForFilters({
    categoryIds: line.categoryIds, accountIds: line.sourceAccountIds, startDate, endDate,
  });
  const counted = convertAll ? rows : rows.filter(row => row.currency === currency);
  if (counted.length === 0 && rows.length > 0) return null;
  const rates = await fetchRatesToTarget([...new Set(counted.map(row => row.currency))], currency);
  const days = [];
  for (const row of counted) {
    const amount = convertWithRateMap(row.total, row.currency, currency, rates);
    if (amount === null) return null;
    days.push({ date: row.date, amount: parseFloat(amount) });
  }
  return days;
};

/** The months before `targetMonth` that a budget for it is compared with. */
const historyRange = (targetMonth, convertAll) => ({
  startDate: `${addMonths(targetMonth, -HISTORY_MONTHS)}-01`,
  endDate: BudgetPlansDB.getMonthDateRange(addMonths(targetMonth, -1)).endDate,
  convertAll,
});

const loadFirstExpense = () => queryFirst('SELECT MIN(date) as date FROM operations WHERE type = \'expense\'');

/**
 * What a target usually costs in a month, for a budget being typed in.
 *
 * @param {Object} params
 * @param {Array<string>} params.categoryIds
 * @param {Array<string|number>} params.sourceAccountIds
 * @param {string} params.currency - The budget's
 * @param {string} params.month - YYYY-MM the budget is for
 * @param {boolean} params.convertAll - The screen's multi-currency toggle
 * @param {Date} [params.now]
 * @returns {Promise<?Object>} See usualSpending. Null also when it cannot be told.
 */
export const loadUsualSpending = async ({
  categoryIds, sourceAccountIds, currency, month, convertAll, now = new Date(),
}) => {
  const [days, first] = await Promise.all([
    loadDays({ categoryIds, sourceAccountIds }, currency, historyRange(month, convertAll)),
    loadFirstExpense(),
  ]);
  if (!days) return null;
  return usualSpending(monthlySpending(days, { targetMonth: month, firstDate: first?.date ?? null, now }));
};

/**
 * The budgets of a month that are worth adjusting.
 *
 * @param {Object} params
 * @param {string} params.targetMonth - YYYY-MM the budgets are for
 * @param {?string} [params.copyFrom] - YYYY-MM whose one-time budgets are about to be
 *   copied into the target month: they are looked at too
 * @param {string} params.currency - The currency the screen is read in
 * @param {boolean} params.convertAll - The screen's multi-currency toggle. Off, only
 *   budgets in `currency` are compared, and only with accounts in it.
 * @param {Date} [params.now]
 * @returns {Promise<{targetMonth: string, copyFrom: ?string, planCurrency: ?string,
 *   lines: Array, groups: Array, suggestions: Array}>} `lines` is everything the target
 *   month will hold if nothing is changed; each suggestion is `suggestBudget`'s answer
 *   with its `line`, `currency` and `months`.
 */
export const loadBudgetSuggestions = async ({
  targetMonth, copyFrom = null, currency, convertAll, now = new Date(),
}) => {
  const [monthLines, groups, plan, first, snoozes] = await Promise.all([
    BudgetPlansDB.getLinesForMonth(targetMonth),
    BudgetPlansDB.getLineGroups(),
    BudgetPlansDB.getPlanByMonth(copyFrom ?? targetMonth),
    loadFirstExpense(),
    getJsonPreference(PREF_KEYS.BUDGET_SUGGESTION_SNOOZES, null),
  ]);
  const copied = copyFrom && plan ? await BudgetPlansDB.getPlanLines(plan.id) : [];
  const lines = [...monthLines, ...copied];

  const range = historyRange(targetMonth, convertAll);
  const latestStart = addMonths(targetMonth, -MIN_MONTHS_OFF);

  // Two budgets for the same spending share it, and neither can be compared with the
  // whole of it alone.
  const budgetsByTarget = new Map();
  for (const line of lines) {
    if (line.kind !== 'expense') continue;
    const key = budgetTargetKey(line);
    budgetsByTarget.set(key, (budgetsByTarget.get(key) ?? 0) + 1);
  }

  const suggestions = [];
  // A one-time budget already in the month was set for this very month. Only one that
  // is about to be repeated is looked at.
  for (const line of [...monthLines.filter(l => l.isRecurring), ...copied]) {
    if (line.kind !== 'expense' || budgetsByTarget.get(budgetTargetKey(line)) > 1) continue;
    const lineCurrency = line.currency || plan?.currency;
    if (!lineCurrency || (!convertAll && lineCurrency !== currency)) continue;
    // Set too recently to have enough months of its own.
    if (line.effectiveFrom && line.effectiveFrom > latestStart) continue;
    // A line whose targets were all deleted tracks nothing.
    if (!line.categoryIds?.length && !line.sourceAccountIds?.length) continue;

    const days = await loadDays(line, lineCurrency, range);
    if (!days) continue;
    const months = monthlySpending(days, { targetMonth, firstDate: first?.date ?? null, now });
    const suggestion = suggestBudget({
      amount: line.amount, currency: lineCurrency, months, since: line.effectiveFrom,
    });
    if (!suggestion || isSnoozed(snoozes, line, suggestion.direction, targetMonth)) continue;
    suggestions.push({ ...suggestion, line, currency: lineCurrency, months });
  }

  return {
    targetMonth, copyFrom, planCurrency: plan?.currency ?? null, lines, groups, suggestions,
  };
};

/**
 * Remember the suggestions the user turned down, so they are not repeated next month.
 * @param {Array<{line: Object, direction: string}>} rejected
 * @param {string} targetMonth - YYYY-MM
 * @returns {Promise<void>}
 */
export const snoozeBudgetSuggestions = async (rejected, targetMonth) => {
  if (rejected.length === 0) return;
  const stored = await getJsonPreference(PREF_KEYS.BUDGET_SUGGESTION_SNOOZES, null);
  await setJsonPreference(
    PREF_KEYS.BUDGET_SUGGESTION_SNOOZES,
    withSnoozed(stored, rejected, targetMonth),
  );
};
