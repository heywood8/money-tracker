import * as Currency from '../services/currency';

// Key under which a group's own (override) amount rides along with the lines'
// amounts. Groups and lines have separate ID spaces, so the prefix is what keeps a
// group from ever shadowing a line.
export const groupAmountKey = (groupId) => `group:${groupId}`;

/**
 * The override groups' own figures, shaped like lines for usePlanLineAmounts.
 * A group belongs to no plan: one without a currency is read in the screen's, as
 * calculatePlanStatus reads it, never in the plan's.
 */
export const groupAmountSources = (groups, currency) => groups
  .filter(g => !g.isDerived && g.amount != null)
  .map(g => ({ id: groupAmountKey(g.id), amount: g.amount, currency: g.currency || currency }));

/**
 * What a month's lines add up to: expected income (Σ income lines) and allocated
 * (Σ the rest), in one currency. Same precise decimal math as
 * BudgetPlansDB.calculatePlanStatus.
 *
 * A line absent from `amountById` (no rate for its currency) is left out.
 *
 * @param {Array} lines
 * @param {Array} groups
 * @param {Map<string, string>} amountById - Amounts in `currency`, override groups
 *   under {@link groupAmountKey}
 * @param {string} currency
 * @returns {{income: string, allocated: string, hasIncomeLine: boolean}}
 */
export const planTotals = (lines, groups, amountById, currency) => {
  let allocated = '0';
  let income = '0';
  let hasIncomeLine = false;
  // Per-group child sums, so an override group can swap its own figure in for
  // them below — the same correction calculatePlanStatus makes server-side.
  const childSumByGroup = new Map();
  for (const line of lines) {
    const amount = amountById.get(line.id);
    if (amount == null) continue;
    if (line.kind === 'income') {
      hasIncomeLine = true;
      income = Currency.add(income, amount, currency);
      continue;
    }
    allocated = Currency.add(allocated, amount, currency);
    if (line.groupId != null) {
      childSumByGroup.set(
        line.groupId,
        Currency.add(childSumByGroup.get(line.groupId) ?? '0', amount, currency),
      );
    }
  }
  // An override REPLACES its children's sum: the user said the envelope is
  // worth this much whatever its parts add up to (see the migration's note).
  // A group with no line in this month contributes nothing either way.
  for (const group of groups) {
    if (group.isDerived) continue;
    const childSum = childSumByGroup.get(group.id);
    const groupAmount = amountById.get(groupAmountKey(group.id));
    if (childSum == null || groupAmount == null) continue;
    allocated = Currency.add(Currency.subtract(allocated, childSum, currency), groupAmount, currency);
  }
  return { income, allocated, hasIncomeLine };
};
