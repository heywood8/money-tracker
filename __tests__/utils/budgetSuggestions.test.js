import {
  isSnoozed, monthlySpending, suggestBudget, suggestionTargetMonth, withSnoozed,
} from '../../app/utils/budgetSuggestions';

const at = (day) => new Date(`${day}T12:00:00`);
const history = (...amounts) => amounts.map((amount, i) => ({ month: `2026-0${i + 1}`, amount, estimated: false }));
const suggest = (amount, months, extra = {}) => suggestBudget({ amount, currency: 'USD', months, ...extra });

describe('suggestionTargetMonth', () => {
  it.each([
    ['the last days of a month', '2026-12', '2026-12-27', '2027-01'],
    ['the day before those', '2026-12', '2026-12-26', null],
    ['the first days of a month', '2027-01', '2027-01-07', '2027-01'],
    ['the day after those', '2027-01', '2027-01-08', null],
    ['the month ahead, on any day', '2027-01', '2026-12-10', '2027-01'],
    ['a past month', '2026-11', '2026-12-28', null],
    ['a month further ahead', '2027-02', '2026-12-28', null],
  ])('%s', (_name, shown, today, expected) => {
    expect(suggestionTargetMonth(shown, at(today))).toBe(expected);
  });
});

describe('monthlySpending', () => {
  it('adds the days up by month, over the six months before the target', () => {
    const months = monthlySpending([
      { date: '2026-06-30', amount: 999 },
      { date: '2026-07-01', amount: 10 },
      { date: '2026-07-31', amount: 5 },
      { date: '2026-12-02', amount: 7 },
      { date: '2027-01-01', amount: 999 },
    ], { targetMonth: '2027-01', firstDate: '2020-01-01', now: at('2027-01-03') });

    expect(months.map(m => [m.month, m.amount])).toEqual([
      ['2026-07', 15], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 0], ['2026-12', 7],
    ]);
    expect(months.some(m => m.estimated)).toBe(false);
  });

  it('fills the running month in with what usually follows today', () => {
    const past = ['07', '08', '09', '10', '11'].flatMap((month) => [
      { date: `2026-${month}-01`, amount: 300 },
      { date: `2026-${month}-28`, amount: 40 },
    ]);
    const months = monthlySpending(
      [...past, { date: '2026-12-01', amount: 300 }],
      { targetMonth: '2027-01', firstDate: '2020-01-01', now: at('2026-12-25') },
    );
    // The 300 of the 1st has been paid; only the 40 of the 28th is still ahead.
    expect(months[5]).toEqual({ month: '2026-12', amount: 340, estimated: true });
  });

  it("lays longer months' last days on a short month's last one", () => {
    const rent = ['2026-09-30', '2026-10-30', '2026-11-30', '2026-12-30', '2027-01-30']
      .map(date => ({ date, amount: 1000 }));
    const february = (today, paid) => monthlySpending([...rent, ...paid], {
      targetMonth: '2027-03', firstDate: '2020-01-01', now: at(today),
    })[5].amount;
    expect(february('2027-02-27', [])).toBe(1000);
    expect(february('2027-02-28', [{ date: '2027-02-28', amount: 1000 }])).toBe(1000);
  });

  it('does not count an operation dated ahead on top of the estimate', () => {
    const months = monthlySpending(
      [{ date: '2026-12-30', amount: 500 }],
      { targetMonth: '2027-01', firstDate: '2020-01-01', now: at('2026-12-25') },
    );
    expect(months[5].amount).toBe(0);
  });

  it('leaves out the months before the records began, the first partial one included', () => {
    const options = { targetMonth: '2027-01', now: at('2027-01-02') };
    expect(monthlySpending([], { ...options, firstDate: '2026-10-05' }).map(m => m.month)).toEqual(['2026-11', '2026-12']);
    expect(monthlySpending([], { ...options, firstDate: null })).toEqual([]);
  });
});

describe('suggestBudget', () => {
  it('raises a budget that most months go over, to their median', () => {
    expect(suggest('100', history(130, 140, 90, 150, 100, 160)))
      .toEqual({ direction: 'raise', amount: '140', monthsOff: 4, monthsSeen: 6 });
  });

  it('lowers a budget that most months stay under', () => {
    expect(suggest('100', history(50, 60, 100, 55, 110, 62)))
      .toEqual({ direction: 'lower', amount: '61', monthsOff: 4, monthsSeen: 6 });
  });

  it('is not moved by one or two unusual months', () => {
    expect(suggest('100', history(100, 900, 100, 95, 800, 105))).toBeNull();
  });

  it('is quiet about months that are off in both directions', () => {
    expect(suggest('100', history(50, 150, 50, 150, 50, 150))).toBeNull();
  });

  it('is quiet about small differences', () => {
    expect(suggest('100', history(114, 114, 114, 114, 114, 114))).toBeNull();
    expect(suggest('100', history(86, 86, 86, 86, 86, 86))).toBeNull();
  });

  it('offers to remove a budget nothing is spent from', () => {
    expect(suggest('100', history(0, 0, 20, 0, 0, 0)))
      .toEqual({ direction: 'remove', amount: null, monthsOff: 5, monthsSeen: 6 });
  });

  it('holds only the months since the amount was set against it', () => {
    const months = history(200, 200, 200, 200, 200, 200);
    expect(suggest('100', months, { since: '2026-04' })).toBeNull();
    expect(suggest('100', months, { since: '2026-03' })).toMatchObject({ direction: 'raise', monthsSeen: 4 });
  });

  it('gives the same advice at any scale of money', () => {
    const months = history(130, 140, 90, 150, 100, 160);
    const scaled = months.map(m => ({ ...m, amount: m.amount * 1000 }));
    expect(suggestBudget({ amount: '100000', currency: 'AMD', months: scaled }))
      .toMatchObject({ direction: 'raise', amount: '140000' });
  });

  it('rounds to two significant digits, and to what the currency can hold', () => {
    const same = (value) => history(value, value, value, value, value, value);
    expect(suggestBudget({ amount: '9000', currency: 'AMD', months: same(12345) }).amount).toBe('12000');
    expect(suggestBudget({ amount: '3', currency: 'AMD', months: same(6.4) }).amount).toBe('6');
    expect(suggest('1', same(6.44)).amount).toBe('6.40');
  });

  it('has nothing to say without a budget or without history', () => {
    expect(suggest('0', history(5, 5, 5, 5, 5, 5))).toBeNull();
    expect(suggest('100', [])).toBeNull();
  });
});

describe('snoozed suggestions', () => {
  const line = { id: 'l1', categoryIds: ['b', 'a'], sourceAccountIds: [2] };

  it('keeps a rejected suggestion quiet for three months, whatever id the line has by then', () => {
    const snoozes = withSnoozed(null, [{ line, direction: 'raise' }], '2027-01');
    const copy = { id: 'l2', categoryIds: ['a', 'b'], sourceAccountIds: ['2'] };
    expect(isSnoozed(snoozes, copy, 'raise', '2027-03')).toBe(true);
    expect(isSnoozed(snoozes, copy, 'raise', '2027-04')).toBe(false);
  });

  it('still lets the opposite advice, and other budgets, through', () => {
    const snoozes = withSnoozed(null, [{ line, direction: 'remove' }], '2027-01');
    expect(isSnoozed(snoozes, line, 'lower', '2027-01')).toBe(true);
    expect(isSnoozed(snoozes, line, 'raise', '2027-01')).toBe(false);
    expect(isSnoozed(snoozes, { ...line, sourceAccountIds: [] }, 'lower', '2027-01')).toBe(false);
  });

  it('drops the expired ones when it stores', () => {
    const old = withSnoozed(null, [{ line, direction: 'raise' }], '2026-01');
    expect(withSnoozed(old, [], '2027-01')).toEqual({});
    expect(withSnoozed(old, [], '2026-02')).toEqual(old);
  });
});
