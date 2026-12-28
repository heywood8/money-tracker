import {
  cardEnds,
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

describe('cardEnds', () => {
  const header = (currency) => ({ key: currency, currency });
  const row = (key) => ({ key, account: { id: key } });
  const ITEMS = [header('USD'), row('a'), row('b'), row('c'), header('EUR'), row('d')];
  const drawn = (items, drag) => Object.fromEntries(
    [...cardEnds(items, drag)].map(([key, { isFirst, isLast }]) => [key, `${isFirst ? 't' : ''}${isLast ? 'b' : ''}`]),
  );

  it('starts a card under a header and ends it above the next one', () => {
    expect(drawn(ITEMS)).toMatchObject({ a: 't', b: '', c: 'b', d: 'tb' });
    expect(drawn([row('a'), row('b')])).toEqual({ a: 't', b: 'b' });
    expect(drawn([])).toEqual({});
  });

  it('counts a dragged row in the slot it would drop into', () => {
    expect(drawn(ITEMS, { from: 1, to: 3 })).toMatchObject({ a: 'b', b: 't', c: '', d: 'tb' });
    expect(drawn(ITEMS, { from: 3, to: 1 })).toMatchObject({ a: '', b: 'b', c: 't', d: 'tb' });
    // Among another currency's rows, and above the first header.
    expect(drawn(ITEMS, { from: 1, to: 4 })).toMatchObject({ b: 't', c: 'b', a: 't', d: 'b' });
    expect(drawn(ITEMS, { from: 1, to: 0 })).toMatchObject({ a: 'tb', b: 't', c: 'b', d: 'tb' });
  });

  it('leaves the items as they were', () => {
    const items = [...ITEMS];
    cardEnds(items, { from: 1, to: 3 });
    expect(items).toEqual(ITEMS);
  });
});
