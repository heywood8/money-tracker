/**
 * Accounts by currency, for every surface that shows them under currency
 * headers. The groups come in the order the currencies first appear and keep
 * the accounts' own order inside, so they follow what the user arranged.
 */

/**
 * @param {Array<{id: string, currency: string}>} accounts
 * @returns {Array<{currency: string, accounts: Array}>}
 */
export const groupAccountsByCurrency = (accounts) => {
  const byCurrency = new Map();
  (accounts || []).forEach((account) => {
    const currency = account.currency || '';
    if (!byCurrency.has(currency)) byCurrency.set(currency, []);
    byCurrency.get(currency).push(account);
  });
  return Array.from(byCurrency, ([currency, items]) => ({ currency, accounts: items }));
};

/** The accounts of the groups, one after another. */
export const flattenGroups = (groups) => groups.flatMap((group) => group.accounts);

/** Whether two lists hold the same accounts in the same order. */
export const sameAccountOrder = (a, b) => (
  a.length === b.length && a.every((account, index) => account.id === b[index].id)
);

/**
 * The order after moving an account one step up or down among what is on screen.
 * Inside its currency it trades places with its neighbour. At the edge of the
 * currency there is no neighbour to trade with (an account cannot leave its
 * currency), so the whole group trades places with the one beside it.
 *
 * @param {Array} groups - groupAccountsByCurrency's
 * @param {string} id
 * @param {-1|1} step
 * @returns {Array|null} The accounts in their new order; null when there is
 *   nowhere to go.
 */
export const moveAccount = (groups, id, step) => {
  const groupIndex = groups.findIndex((group) => group.accounts.some((account) => account.id === id));
  if (groupIndex < 0) return null;
  const swap = (list, from, to) => {
    const next = [...list];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  };

  const { accounts } = groups[groupIndex];
  const from = accounts.findIndex((account) => account.id === id);
  if (accounts[from + step]) {
    const moved = { ...groups[groupIndex], accounts: swap(accounts, from, from + step) };
    return flattenGroups(groups.map((group, index) => (index === groupIndex ? moved : group)));
  }
  if (groups[groupIndex + step]) return flattenGroups(swap(groups, groupIndex, groupIndex + step));
  return null;
};
