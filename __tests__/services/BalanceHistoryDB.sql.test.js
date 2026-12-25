/**
 * The batched anchor query on a real SQLite: which snapshot it picks for each
 * account is the point of it.
 */
const { DatabaseSync } = require('node:sqlite');

let mockDb;
jest.mock('../../app/services/db', () => ({
  queryAll: jest.fn(async (sql, params = []) => mockDb.prepare(sql).all(...params).map((row) => ({ ...row }))),
}));
jest.mock('../../app/services/AccountsDB', () => ({}));

const {
  getAccountBalancesOnOrBeforeDate, getAccountBalanceOnOrBeforeDate,
} = require('../../app/services/BalanceHistoryDB');

const add = (account, date, balance) => mockDb
  .prepare('INSERT INTO accounts_balance_history (account_id, date, balance) VALUES (?, ?, ?)')
  .run(account, date, balance);

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec(`
    CREATE TABLE accounts_balance_history (id INTEGER PRIMARY KEY, account_id INTEGER, date TEXT, balance TEXT);
    CREATE INDEX idx_balance_history_account_date ON accounts_balance_history (account_id, date);
    CREATE INDEX idx_balance_history_date ON accounts_balance_history (date);
  `);
});
afterEach(() => mockDb.close());

describe('getAccountBalancesOnOrBeforeDate', () => {
  it('carries each account\'s last balance up to the date', async () => {
    add(1, '2026-01-01', '10');
    add(1, '2026-01-05', '15.50');
    add(1, '2026-01-06', '16');
    add(2, '2025-03-01', '200');
    add(3, '2026-02-01', '7');
    add(4, '2026-01-02', '99');
    expect([...await getAccountBalancesOnOrBeforeDate([1, 2, 3], '2026-01-05')]).toEqual([
      ['1', '15.50'], ['2', '200'], ['3', null],
    ]);
  });

  it('counts an imported timestamped row by its day, and prefers the plain row of the same day', async () => {
    add(1, '2026-01-05T09:30:00', '20');
    add(1, '2026-01-05', '15');
    add(2, '2026-01-04', '1');
    add(2, '2026-01-05T23:59:00', '2');
    expect([...await getAccountBalancesOnOrBeforeDate([1, 2], '2026-01-05')]).toEqual([['1', '15'], ['2', '2']]);
  });

  it('agrees with the single-account query', async () => {
    for (let day = 1; day <= 28; day += 3) add(1 + (day % 2), `2026-01-${String(day).padStart(2, '0')}`, String(day));
    for (const date of ['2025-12-31', '2026-01-01', '2026-01-15', '2026-03-01']) {
      const both = await getAccountBalancesOnOrBeforeDate([1, 2], date);
      expect(both.get('1')).toBe(await getAccountBalanceOnOrBeforeDate(1, date));
      expect(both.get('2')).toBe(await getAccountBalanceOnOrBeforeDate(2, date));
    }
  });

  it('looks for the latest day once, not again for every snapshot', async () => {
    const { queryAll } = require('../../app/services/db');
    queryAll.mockClear();
    await getAccountBalancesOnOrBeforeDate([1, 2], '2026-01-05');
    const [sql, params] = queryAll.mock.calls[0];
    const plan = mockDb.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map((row) => row.detail).join(' | ');
    expect(plan).not.toContain('CORRELATED');
  });
});
