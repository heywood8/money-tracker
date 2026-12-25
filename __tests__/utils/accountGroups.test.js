import {
  flattenGroups, groupAccountsByCurrency, moveAccount, sameAccountOrder,
} from '../../app/utils/accountGroups';

const account = (id, currency) => ({ id, currency });
const USD1 = account('u1', 'USD');
const USD2 = account('u2', 'USD');
const EUR1 = account('e1', 'EUR');
const EUR2 = account('e2', 'EUR');
const ids = (accounts) => accounts?.map(({ id }) => id);

describe('groupAccountsByCurrency', () => {
  it('orders the currencies by first appearance and keeps the order inside', () => {
    const groups = groupAccountsByCurrency([EUR1, USD2, EUR2, USD1]);
    expect(groups).toEqual([
      { currency: 'EUR', accounts: [EUR1, EUR2] },
      { currency: 'USD', accounts: [USD2, USD1] },
    ]);
    expect(ids(flattenGroups(groups))).toEqual(['e1', 'e2', 'u2', 'u1']);
  });

  it('takes an empty or missing list', () => {
    expect(groupAccountsByCurrency([])).toEqual([]);
    expect(groupAccountsByCurrency(undefined)).toEqual([]);
  });
});

describe('moveAccount', () => {
  const groups = groupAccountsByCurrency([USD1, USD2, EUR1, EUR2]);

  it.each([
    ['down inside its currency', 'u1', 1, ['u2', 'u1', 'e1', 'e2']],
    ['up inside its currency', 'e2', -1, ['u1', 'u2', 'e2', 'e1']],
    ['down with its whole group from its end', 'u2', 1, ['e1', 'e2', 'u1', 'u2']],
    ['up with its whole group from its start', 'e1', -1, ['e1', 'e2', 'u1', 'u2']],
  ])('moves an account %s', (_label, id, step, expected) => {
    expect(ids(moveAccount(groups, id, step))).toEqual(expected);
  });

  it('has nowhere to go at the ends of the list, nor for an unknown account', () => {
    expect(moveAccount(groups, 'u1', -1)).toBeNull();
    expect(moveAccount(groups, 'e2', 1)).toBeNull();
    expect(moveAccount(groups, 'gone', 1)).toBeNull();
  });
});

describe('sameAccountOrder', () => {
  it('compares by id and length', () => {
    expect(sameAccountOrder([USD1, EUR1], [{ ...USD1 }, EUR1])).toBe(true);
    expect(sameAccountOrder([USD1, EUR1], [EUR1, USD1])).toBe(false);
    expect(sameAccountOrder([USD1], [USD1, EUR1])).toBe(false);
  });
});
