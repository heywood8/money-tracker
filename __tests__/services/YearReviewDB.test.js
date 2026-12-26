/**
 * The queries run on a real SQLite with the real schema's column names: what they
 * leave out (adjustments, other years) is the point of them.
 */
const { DatabaseSync } = require('node:sqlite');

let mockDb;
jest.mock('../../app/services/db', () => ({
  queryAll: jest.fn(async (sql, params = []) => mockDb.prepare(sql).all(...params).map((row) => ({ ...row }))),
}));
jest.mock('../../app/services/OperationsDB', () => {
  const Currency = jest.requireActual('../../app/services/currency');
  return {
    fetchRatesToTarget: jest.fn(async (currencies) => (
      new Map([...currencies].map((code) => [code, { USD: '1', EUR: '2' }[code] ?? null]))
    )),
    convertWithRateMap: (amount, from, to, rates) => {
      if (from === to) return amount;
      return rates.get(from) ? Currency.multiply(amount, rates.get(from)) : null;
    },
  };
});
jest.mock('../../app/utils/dateUtils', () => ({
  ...jest.requireActual('../../app/utils/dateUtils'),
  todayLocalDate: () => '2026-12-28',
}));

const { getRecordedYears, loadYearReviews } = require('../../app/services/YearReviewDB');

const CATEGORIES = [{ id: 'home', name: 'Home', icon: 'home' }];

const add = (date, amount, { type = 'expense', account = 1, category = 'home', hidden = 0, description = null } = {}) => {
  mockDb.prepare(
    'INSERT INTO operations (type, amount, account_id, category_id, date, exclude_from_charts, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(type, amount, account, category, date, hidden, description);
};

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec(`
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, currency TEXT);
    CREATE TABLE categories (id TEXT PRIMARY KEY, is_shadow INTEGER);
    CREATE TABLE operations (id INTEGER PRIMARY KEY, type TEXT, amount TEXT, account_id INTEGER,
      category_id TEXT, date TEXT, exclude_from_charts INTEGER, description TEXT);
    INSERT INTO accounts VALUES (1, 'USD'), (2, 'EUR'), (3, 'XXX');
    INSERT INTO categories VALUES ('home', 0), ('adjustment', 1);
  `);
});

afterEach(() => mockDb.close());

describe('YearReviewDB', () => {
  it('lists the years with records, newest first, without adjustments and the future', async () => {
    add('2024-05-01', '1');
    add('2026-05-01', '1');
    add('2026-05-02T10:00:00', '1');
    add('2026-12-31', '1');
    add('2023-05-01', '1', { category: 'adjustment' });
    expect(await getRecordedYears()).toEqual([
      { year: 2026, records: 2, firstDay: '2026-05-01' },
      { year: 2024, records: 1, firstDay: '2024-05-01' },
    ]);
  });

  it('counts each year on its own, in one currency', async () => {
    add('2025-12-31', '10');
    add('2026-01-01', '0.10');
    add('2026-01-01', '0.20');
    add('2026-01-02', '5', { account: 2 });
    add('2026-01-03', '1000', { category: 'adjustment' });
    add('2026-01-04', '70', { type: 'transfer', category: null });
    const reviews = await loadYearReviews([2026, 2025], 'USD', CATEGORIES);

    expect(reviews.get(2025).spent).toBe('10.00');
    expect(reviews.get(2026)).toMatchObject({ records: 4, spent: '10.30', income: '0' });
    expect(reviews.get(2026).previous.year).toBe(2025);
    expect(reviews.get(2026).unconverted).toEqual([]);
  });

  it('names the currencies it has no rate for and still counts their records', async () => {
    add('2026-01-01', '10');
    add('2026-01-02', '99', { account: 3 });
    add('2025-01-02', '99');
    const reviews = await loadYearReviews([2026, 2025], 'USD', CATEGORIES);
    expect(reviews.get(2026)).toMatchObject({ records: 2, spent: '10.00', unconverted: ['XXX'] });
    // Each year answers for itself.
    expect(reviews.get(2025).unconverted).toEqual([]);
  });

  it('counts labels on expenses the charts show', async () => {
    ['2026-01-01', '2026-02-01', '2026-03-01'].forEach((day) => add(day, '4', { description: 'coffee' }));
    add('2026-04-01', '4', { description: 'coffee', hidden: 1 });
    const reviews = await loadYearReviews([2026], 'USD', CATEGORIES);
    expect(reviews.get(2026).label).toMatchObject({ count: 3, total: '12.00', average: '4.00' });
  });

  it('has no entry for a year without records', async () => {
    add('2024-01-01', '1');
    const reviews = await loadYearReviews([2026], 'USD', CATEGORIES);
    expect(reviews.size).toBe(0);
  });

  it('only calls the very first year the first one', async () => {
    add('2025-01-01', '1');
    add('2026-01-01', '1');
    const reviews = await loadYearReviews([2026, 2025], 'USD', CATEGORIES);
    expect(reviews.get(2025).character.key).toBe('newcomer');
    expect(reviews.get(2026).character.key).toBe('keeper');
  });
});
