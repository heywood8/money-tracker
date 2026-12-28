import {
  buildSearchInsight, getSearchChartType, lastMonths, operationsOfMonth, sumOperations, INSIGHT_MONTHS,
} from '../../app/utils/searchInsight';

const NOW = new Date(2026, 10, 16); // 16 November 2026, local time

const currencies = new Map([
  ['card', 'RUB'],
  ['cash', 'RUB'],
  ['usd', 'USD'],
]);

// Currency.add hands back fixed-point strings ("150.00"); the figures are
// compared as numbers so the tests pin the arithmetic, not the padding.
const num = (totals) => Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Number(v)]));
const amounts = (chart) => chart.months.map((m) => [m.key, Number(m.amount)]);

const op = (id, overrides = {}) => ({
  id,
  type: 'expense',
  amount: '100',
  accountId: 'card',
  date: '2026-11-10',
  description: 'кофе',
  ...overrides,
});

describe('searchInsight', () => {
  describe('one month of the results', () => {
    const rows = [
      op('a', { date: '2026-11-10', amount: '420' }),
      op('b', { date: '2026-10-31', amount: '300' }),
      op('c', { date: '2026-10-01', amount: '12.5', accountId: 'usd' }),
      op('d', { date: undefined }),
    ];

    it('is the rows dated in it', () => {
      expect(operationsOfMonth(rows, '2026-10').map((row) => row.id)).toEqual(['b', 'c']);
    });

    it('is summed like the whole', () => {
      const { count, totals } = sumOperations(operationsOfMonth(rows, '2026-10'), currencies);
      expect(count).toBe(2);
      expect(num(totals.expense)).toEqual({ RUB: 300, USD: 12.5 });
    });
  });

  describe('lastMonths', () => {
    it('lists the months ending with the current one, oldest first', () => {
      expect(lastMonths(NOW, 3).map((m) => m.key)).toEqual(['2026-09', '2026-10', '2026-11']);
    });

    it('crosses a year boundary', () => {
      const months = lastMonths(new Date(2027, 1, 3), INSIGHT_MONTHS);
      expect(months.map((m) => m.key)).toEqual([
        '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02',
      ]);
      expect(months[3]).toEqual({ key: '2026-12', year: 2026, month: 11 });
    });
  });

  describe('count and totals', () => {
    it('counts every row, transfers included', () => {
      const insight = buildSearchInsight([
        op('a'),
        op('b', { type: 'transfer', toAccountId: 'cash' }),
      ], currencies, { now: NOW });
      expect(insight.count).toBe(2);
    });

    it('sums expense and income apart, per currency, and leaves transfers out', () => {
      const insight = buildSearchInsight([
        op('a', { amount: '420' }),
        op('b', { amount: '280', accountId: 'cash' }),
        op('c', { amount: '12.50', accountId: 'usd' }),
        op('d', { type: 'income', amount: '85000' }),
        op('e', { type: 'transfer', amount: '1000', toAccountId: 'cash' }),
      ], currencies, { now: NOW });

      expect(num(insight.totals.expense)).toEqual({ RUB: 700, USD: 12.5 });
      expect(num(insight.totals.income)).toEqual({ RUB: 85000 });
    });

    it('adds decimals exactly', () => {
      const insight = buildSearchInsight([
        op('a', { amount: '0.1', accountId: 'usd' }),
        op('b', { amount: '0.2', accountId: 'usd' }),
      ], currencies, { now: NOW });
      expect(insight.totals.expense.USD).toBe('0.30');
    });

    it('counts rows hidden from charts in the totals, since they are in the list', () => {
      const insight = buildSearchInsight([
        op('a', { amount: '100' }),
        op('b', { amount: '50', excludeFromCharts: true }),
      ], currencies, { now: NOW });
      expect(Number(insight.totals.expense.RUB)).toBe(150);
    });

    it('skips rows whose account is unknown or whose amount is not a number', () => {
      const insight = buildSearchInsight([
        op('a', { accountId: 'gone' }),
        op('b', { amount: 'abc' }),
        op('c', { amount: '10' }),
      ], currencies, { now: NOW });
      expect(insight.count).toBe(3);
      expect(num(insight.totals.expense)).toEqual({ RUB: 10 });
    });

    it('draws no chart unless one is asked for', () => {
      expect(buildSearchInsight([op('a')], currencies, { now: NOW }).chart).toBeNull();
    });
  });

  describe('chart', () => {
    it('sums each of the last six months, the current one last', () => {
      const { chart } = buildSearchInsight([
        op('a', { date: '2026-11-10', amount: '420' }),
        op('b', { date: '2026-11-01', amount: '80' }),
        op('c', { date: '2026-10-31', amount: '300' }),
        op('d', { date: '2026-06-01', amount: '50' }),
        op('e', { date: '2026-05-31', amount: '999' }), // before the window
      ], currencies, { chartType: 'expense', now: NOW });

      expect(chart.type).toBe('expense');
      expect(chart.currency).toBe('RUB');
      expect(amounts(chart)).toEqual([
        ['2026-06', 50],
        ['2026-07', 0],
        ['2026-08', 0],
        ['2026-09', 0],
        ['2026-10', 300],
        ['2026-11', 500],
      ]);
    });

    it('counts every row of a month, the ones its bar leaves out too', () => {
      const { chart } = buildSearchInsight([
        op('a', { date: '2026-11-10' }),
        op('b', { date: '2026-11-09', type: 'income' }),
        op('c', { date: '2026-10-31', excludeFromCharts: true }),
        op('d', { date: '2026-09-01', accountId: 'usd' }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(chart.months.map((m) => m.count)).toEqual([0, 0, 0, 1, 1, 2]);
    });

    it('leaves rows hidden from charts out of the bars', () => {
      const { chart } = buildSearchInsight([
        op('a', { amount: '100' }),
        op('b', { amount: '50', excludeFromCharts: true }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(Number(chart.months[5].amount)).toBe(100);
    });

    it('draws only the requested side', () => {
      const { chart } = buildSearchInsight([
        op('a', { amount: '100' }),
        op('b', { type: 'income', amount: '5000' }),
      ], currencies, { chartType: 'income', now: NOW });
      expect(chart.type).toBe('income');
      expect(Number(chart.months[5].amount)).toBe(5000);
    });

    it("'auto' draws whichever side the results hold more of", () => {
      const { chart } = buildSearchInsight([
        op('a', { type: 'income', amount: '100' }),
        op('b', { type: 'income', amount: '200' }),
        op('c', { amount: '5000' }),
      ], currencies, { chartType: 'auto', now: NOW });
      expect(chart.type).toBe('income');
    });

    it("'auto' prefers expense on a tie", () => {
      const { chart } = buildSearchInsight([
        op('a', { type: 'income' }),
        op('b'),
      ], currencies, { chartType: 'auto', now: NOW });
      expect(chart.type).toBe('expense');
    });

    it('draws one currency: the one most results are in', () => {
      const { chart } = buildSearchInsight([
        op('a', { accountId: 'usd', amount: '5' }),
        op('b', { amount: '100' }),
        op('c', { accountId: 'cash', amount: '200' }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(chart.currency).toBe('RUB');
      expect(Number(chart.months[5].amount)).toBe(300);
    });

    it('picks the side from the rows it can draw, not the ones hidden from charts', () => {
      const { chart } = buildSearchInsight([
        op('a', { amount: '10', excludeFromCharts: true }),
        op('b', { amount: '20', excludeFromCharts: true }),
        op('c', { type: 'income', amount: '500' }),
      ], currencies, { chartType: 'auto', now: NOW });
      expect(chart.type).toBe('income');
      expect(Number(chart.months[5].amount)).toBe(500);
    });

    it('picks the currency from the rows it can draw', () => {
      const { chart } = buildSearchInsight([
        op('a', { accountId: 'usd', amount: '1', excludeFromCharts: true }),
        op('b', { accountId: 'usd', amount: '2', excludeFromCharts: true }),
        op('c', { amount: '300' }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(chart.currency).toBe('RUB');
    });

    it('draws nothing when every row of the side is hidden from charts', () => {
      const { chart } = buildSearchInsight([
        op('a', { excludeFromCharts: true }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(chart).toBeNull();
    });

    it('draws nothing when the results hold none of the requested side', () => {
      const { chart } = buildSearchInsight([
        op('a', { type: 'transfer', toAccountId: 'cash' }),
      ], currencies, { chartType: 'auto', now: NOW });
      expect(chart).toBeNull();

      expect(buildSearchInsight([op('b')], currencies, { chartType: 'income', now: NOW }).chart).toBeNull();
    });

    it('draws empty months when every result is older than the window', () => {
      const { chart } = buildSearchInsight([
        op('a', { date: '2025-01-01' }),
      ], currencies, { chartType: 'expense', now: NOW });
      expect(chart.months.every((m) => Number(m.amount) === 0)).toBe(true);
    });
  });
});

describe('getSearchChartType', () => {
  const BLANK = {
    text: '',
    types: [],
    accountIds: [],
    categoryIds: [],
    labels: [],
    dateRange: { startDate: null, endDate: null },
    amountRange: { min: null, max: null },
  };
  const categories = [
    { id: 'cafe', categoryType: 'expense' },
    { id: 'food', categoryType: 'expense', type: 'folder' },
    { id: 'salary', categoryType: 'income' },
  ];

  it('draws the category\'s own side when one category is the whole search', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'] }, categories)).toBe('expense');
    expect(getSearchChartType({ ...BLANK, categoryIds: ['salary'] }, categories)).toBe('income');
  });

  it('draws a folder picked as a whole the same way', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['food'] }, categories)).toBe('expense');
  });

  it('lets the results pick the side for one label', () => {
    expect(getSearchChartType({ ...BLANK, labels: ['coffee'] }, categories)).toBe('auto');
  });

  it('draws nothing for several categories, even with a label beside them', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe', 'salary'] }, categories)).toBeNull();
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe', 'salary'], labels: ['a'] }, categories)).toBeNull();
  });

  it('draws nothing for several labels with no category', () => {
    expect(getSearchChartType({ ...BLANK, labels: ['a', 'b'] }, categories)).toBeNull();
  });

  it('keys the bars on the category when a label is selected beside it', () => {
    expect(getSearchChartType({ ...BLANK, labels: ['a'], categoryIds: ['cafe'] }, categories)).toBe('expense');
    expect(getSearchChartType({ ...BLANK, labels: ['a'], categoryIds: ['salary'] }, categories)).toBe('income');
  });

  it('draws nothing for a category that is no longer there', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['gone'] }, categories)).toBeNull();
    expect(getSearchChartType({ ...BLANK, categoryIds: ['gone'], labels: ['a'] }, categories)).toBeNull();
  });

  it.each([
    ['text', { text: 'taxi' }],
    ['an account', { accountIds: ['card'] }],
    ['a minimum amount', { amountRange: { min: 5, max: null } }],
    ['a maximum amount of zero', { amountRange: { min: null, max: 0 } }],
    ['text and an account together', { text: 'taxi', accountIds: ['card'] }],
  ])('keeps the bars when %s is applied beside the category', (_, other) => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'], ...other }, categories)).toBe('expense');
    expect(getSearchChartType({ ...BLANK, categoryIds: ['salary'], ...other }, categories)).toBe('income');
  });

  it('keeps the bars when a type matching the category\'s side is applied beside it', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'], types: ['expense'] }, categories)).toBe('expense');
    expect(getSearchChartType({ ...BLANK, categoryIds: ['salary'], types: ['income'] }, categories)).toBe('income');
  });

  it('still names the category\'s side when the Type contradicts it (the results are empty, so no chart is built)', () => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'], types: ['income'] }, categories)).toBe('expense');
  });

  it.each([
    ['text', { text: 'taxi' }],
    ['a type', { types: ['expense'] }],
    ['an account', { accountIds: ['card'] }],
    ['an amount', { amountRange: { min: 5, max: 50 } }],
  ])('keeps the bars when %s is applied beside one label', (_, other) => {
    expect(getSearchChartType({ ...BLANK, labels: ['coffee'], ...other }, categories)).toBe('auto');
  });

  it.each([
    ['a start date', { dateRange: { startDate: '2026-11-01', endDate: null } }],
    ['an end date', { dateRange: { startDate: null, endDate: '2026-11-30' } }],
    ['both dates', { dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' } }],
  ])('draws nothing once a period (%s) is applied', (_, period) => {
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'], ...period }, categories)).toBeNull();
    expect(getSearchChartType({ ...BLANK, labels: ['coffee'], ...period }, categories)).toBeNull();
    expect(getSearchChartType({ ...BLANK, categoryIds: ['cafe'], labels: ['coffee'], text: 'x', ...period }, categories)).toBeNull();
  });

  it('draws nothing for no search at all', () => {
    expect(getSearchChartType(BLANK, categories)).toBeNull();
    expect(getSearchChartType(undefined, categories)).toBeNull();
  });
});
