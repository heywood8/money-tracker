import { splitUpcoming, sumSpending } from '../../app/utils/upcomingOperations';

const op = (id, date, rest = {}) => ({ id, date, type: 'expense', amount: '1.00', accountId: 'usd', ...rest });

describe('splitUpcoming', () => {
  it('parts what is dated after today, today itself staying in the list', () => {
    const { current, upcoming } = splitUpcoming(
      [op(3, '2026-12-26'), op(2, '2026-12-25'), op(1, '2026-12-24')],
      '2026-12-25',
    );

    expect(current.map(({ id }) => id)).toEqual([2, 1]);
    expect(upcoming.map(({ id }) => id)).toEqual([3]);
  });

  it('runs the upcoming from the nearest day, across a year end', () => {
    const { upcoming } = splitUpcoming(
      [op('far', '2027-02-01'), op('b', '2026-12-30'), op('a', '2026-12-30'), op('near', '2026-12-26')],
      '2026-12-25',
    );

    // Rows of one day keep the order they came in.
    expect(upcoming.map(({ id }) => id)).toEqual(['near', 'b', 'a', 'far']);
  });

  it('hands the same array back when nothing is upcoming', () => {
    const operations = [op(1, '2026-12-24')];

    expect(splitUpcoming(operations, '2026-12-25').current).toBe(operations);
    expect(splitUpcoming(operations, '2026-12-25').upcoming)
      .toBe(splitUpcoming([], '2026-12-25').upcoming);
  });

  it('parts nothing without a day to go by', () => {
    const operations = [op(1, '2999-01-01')];

    expect(splitUpcoming(operations, null)).toEqual({ current: operations, upcoming: [] });
  });
});

describe('sumSpending', () => {
  const currencies = new Map([['usd', 'USD'], ['eur', 'EUR'], ['rub', 'RUB']]);

  it('adds expenses per currency, exactly', () => {
    expect(sumSpending([
      op(1, 'd', { amount: '0.10' }),
      op(2, 'd', { amount: '0.20' }),
      op(3, 'd', { amount: '5', accountId: 'eur' }),
    ], currencies)).toEqual({ USD: '0.30', EUR: '5.00' });
  });

  it('does not round on the way: a whole-unit currency keeps its fractions until display', () => {
    const rows = [1, 2, 3].map(id => op(id, 'd', { amount: '100.50', accountId: 'rub' }));

    expect(sumSpending(rows, currencies)).toEqual({ RUB: '301.50' });
  });

  it('counts neither income, transfers, unknown accounts nor unreadable amounts', () => {
    expect(sumSpending([
      op(1, 'd', { type: 'income' }),
      op(2, 'd', { type: 'transfer' }),
      op(3, 'd', { accountId: 'gone' }),
      op(4, 'd', { amount: '' }),
    ], currencies)).toEqual({});
  });
});
