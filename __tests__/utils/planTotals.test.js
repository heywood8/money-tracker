import { groupAmountKey, groupAmountSources, planTotals } from '../../app/utils/planTotals';

const line = (id, extra = {}) => ({ id, kind: 'expense', groupId: null, ...extra });

describe('planTotals', () => {
  it('adds income and allocations up apart, without float drift', () => {
    const totals = planTotals(
      [line('a'), line('b'), line('c', { kind: 'income' })],
      [],
      new Map([['a', '0.10'], ['b', '0.20'], ['c', '5']]),
      'USD',
    );
    expect(totals).toEqual({ income: '5.00', allocated: '0.30', hasIncomeLine: true });
  });

  it("puts an override group's own amount in place of its lines", () => {
    const groups = [{ id: 'g', isDerived: false, amount: '100' }, { id: 'empty', isDerived: false, amount: '70' }];
    const amounts = new Map([['a', '40'], ['b', '5'], [groupAmountKey('g'), '100'], [groupAmountKey('empty'), '70']]);
    expect(planTotals([line('a', { groupId: 'g' }), line('b')], groups, amounts, 'USD').allocated).toBe('105.00');
  });

  it('leaves out a line without a converted amount', () => {
    expect(planTotals([line('a'), line('b')], [], new Map([['a', '40']]), 'USD').allocated).toBe('40.00');
  });
});

describe('groupAmountSources', () => {
  it('lists only the groups with an amount of their own', () => {
    expect(groupAmountSources([
      { id: 'g', isDerived: false, amount: '100', currency: 'EUR' },
      { id: 'h', isDerived: false, amount: '50', currency: null },
      { id: 'd', isDerived: true, amount: null },
    ], 'USD')).toEqual([
      { id: groupAmountKey('g'), amount: '100', currency: 'EUR' },
      { id: groupAmountKey('h'), amount: '50', currency: 'USD' },
    ]);
  });
});
