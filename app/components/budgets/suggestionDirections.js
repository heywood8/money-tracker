/**
 * How each kind of budget suggestion is drawn, in the order they are listed. The
 * arrow and the words carry the meaning; the colour only repeats it.
 */
export const SUGGESTION_DIRECTIONS = [
  { key: 'raise', icon: 'arrow-up-bold', titleKey: 'budget_raise_limit', reasonKey: 'budget_months_over', color: 'warning' },
  { key: 'lower', icon: 'arrow-down-bold', titleKey: 'budget_lower_limit', reasonKey: 'budget_months_under', color: 'income' },
  { key: 'remove', icon: 'close-thick', titleKey: 'budget_remove_unused', reasonKey: 'budget_months_unused', color: 'mutedText' },
];

/** Only the kinds present, each with its suggestions. */
export const groupByDirection = (suggestions) => SUGGESTION_DIRECTIONS
  .map(direction => ({ ...direction, items: suggestions.filter(s => s.direction === direction.key) }))
  .filter(({ items }) => items.length > 0);
