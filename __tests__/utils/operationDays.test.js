import { groupByDay } from '../../app/utils/operationDays';

const op = (id, date, amount = '1.10', extra = {}) => ({ id, date, amount, type: 'expense', accountId: 'a', ...extra });
const currencies = new Map([['a', 'USD']]);

describe('groupByDay', () => {
  it('puts the days newest first, each with its rows and what was spent', () => {
    const days = groupByDay(
      [op(1, '2026-03-09'), op(2, '2026-03-10'), op(3, '2026-03-09', '2.20'), op(4, '2026-03-10', '5', { type: 'income' })],
      currencies,
    );
    expect(days.map(({ type, id, date, operations, spendingSums }) => [type, id, date, operations.map(o => o.id), spendingSums])).toEqual([
      ['dateGroup', 'group-2026-03-10', '2026-03-10', [2, 4], { USD: '1.10' }],
      ['dateGroup', 'group-2026-03-09', '2026-03-09', [1, 3], { USD: '3.30' }],
    ]);
  });

  it('takes a row without a date', () => {
    expect(groupByDay([op(1, undefined)], currencies)[0].operations).toHaveLength(1);
  });

  it('hands back the days a page of history did not touch', () => {
    const rows = [op(1, '2026-03-10'), op(2, '2026-03-09')];
    const days = groupByDay(rows, currencies);
    const next = groupByDay([...rows, op(3, '2026-03-09'), op(4, '2026-03-08')], currencies, { days, currencyByAccountId: currencies });
    expect(next[0]).toBe(days[0]);
    expect(next[1]).not.toBe(days[1]);
    expect(next[1].spendingSums).toEqual({ USD: '2.20' });
    expect(next).toHaveLength(3);
  });

  it('sums again when a row or the currencies change', () => {
    const days = groupByDay([op(1, '2026-03-10')], currencies);
    const previous = { days, currencyByAccountId: currencies };
    expect(groupByDay([op(1, '2026-03-10', '7')], currencies, previous)[0].spendingSums).toEqual({ USD: '7.00' });
    expect(groupByDay([...days[0].operations], new Map([['a', 'EUR']]), previous)[0].spendingSums).toEqual({ EUR: '1.10' });
  });
});
