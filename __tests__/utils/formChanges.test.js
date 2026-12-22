import { hasFieldChanges } from '../../app/utils/formChanges';

describe('hasFieldChanges', () => {
  it('reports a changed field, and only among the named ones', () => {
    expect(hasFieldChanges({ name: 'Cash' }, { name: 'Wallet' }, ['name'])).toBe(true);
    expect(hasFieldChanges({ name: 'Cash' }, { name: 'Wallet' }, ['balance'])).toBe(false);
  });

  it('treats every empty value as the same one', () => {
    const empty = [undefined, null, '', 0, false];
    empty.forEach((a) => empty.forEach((b) => {
      expect(hasFieldChanges({ f: a }, { f: b }, ['f'])).toBe(false);
    }));
  });

  it('counts a typed zero, a set flag and a cleared field as changes', () => {
    expect(hasFieldChanges({ balance: '' }, { balance: '0' }, ['balance'])).toBe(true);
    expect(hasFieldChanges({ hidden: 0 }, { hidden: 1 }, ['hidden'])).toBe(true);
    expect(hasFieldChanges({ name: 'Cash' }, { name: '' }, ['name'])).toBe(true);
  });

  it('compares ids whatever type they came in', () => {
    expect(hasFieldChanges({ accountId: 17 }, { accountId: '17' }, ['accountId'])).toBe(false);
  });
});
