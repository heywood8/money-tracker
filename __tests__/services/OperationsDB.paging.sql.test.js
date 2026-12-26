/**
 * The page of history on a real SQLite: that it holds enough rows and whole days is
 * the point of the query.
 */
const { DatabaseSync } = require('node:sqlite');

let mockDb;
jest.mock('../../app/services/db', () => ({
  queryAll: jest.fn(async (sql, params = []) => mockDb.prepare(sql).all(...params).map((row) => ({ ...row }))),
}));

const { getOperationsBefore } = require('../../app/services/OperationsDB');

const add = (id, date, createdAt = '10:00') => mockDb
  .prepare('INSERT INTO operations (id, date, created_at) VALUES (?, ?, ?)')
  .run(id, date, createdAt);
const page = async (before, minRows) => (await getOperationsBefore(before, minRows)).map(({ id }) => id);

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec(`
    CREATE TABLE operations (id INTEGER PRIMARY KEY, date TEXT, created_at TEXT, type TEXT DEFAULT 'expense');
    CREATE INDEX idx_operations_date ON operations (date);
  `);
});
afterEach(() => mockDb.close());

describe('getOperationsBefore', () => {
  it('brings the rows asked for and the rest of the last day, newest first', async () => {
    add(1, '2026-03-10');
    add(2, '2026-03-09', '08:00');
    add(3, '2026-03-09', '09:00');
    add(4, '2026-01-05', '09:00');
    add(5, '2026-01-05', '08:00');
    add(6, '2026-01-05', '07:00');
    add(7, '2025-06-01');
    expect(await page('2026-03-10', 3)).toEqual([3, 2, 4, 5, 6]);
    expect(await page('2026-01-05', 3)).toEqual([7]);
    expect(await page('2025-06-01', 3)).toEqual([]);
  });

  it('meets neither a gap nor a repeat on the way through the ledger', async () => {
    for (let id = 1; id <= 200; id++) add(id, `2025-${String(1 + (id % 12)).padStart(2, '0')}-${String(1 + (id % 5) * 3).padStart(2, '0')}`);
    const seen = [];
    let before = '9999-12-31';
    for (;;) {
      const rows = await getOperationsBefore(before, 30);
      if (rows.length === 0) break;
      seen.push(...rows.map(({ id }) => id));
      before = rows.at(-1).date;
    }
    expect(seen).toHaveLength(200);
    expect(new Set(seen).size).toBe(200);
  });
});
