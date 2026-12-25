import sql0033 from '../../drizzle/0033_operations_type_date_index';

const { DatabaseSync } = require('node:sqlite');

// jest.setup.js replaces drizzle/migrations with a stub for every other suite.
// The whole point here is that the real registration is complete, so read the
// actual module.
const migrations = jest.requireActual('../../drizzle/migrations').default;

const run = (db) => sql0033.split('--> statement-breakpoint').forEach((statement) => db.exec(statement));
const indexNames = (db) => db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name").all().map((row) => row.name);

/**
 * Migration 0033 puts an index on (type, date) in place of the one on type, so
 * that a query about one month stops reading every operation of its type.
 */
describe('Migration 0033 — operations type and date index', () => {
  let db;
  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE operations (id INTEGER PRIMARY KEY, type TEXT, amount TEXT, category_id TEXT, date TEXT);
      CREATE INDEX idx_operations_date ON operations (date);
      CREATE INDEX idx_operations_category ON operations (category_id);
      CREATE INDEX idx_operations_type ON operations (type);
    `);
  });
  afterEach(() => db.close());

  it('takes the place of the index on type alone', () => {
    run(db);
    expect(indexNames(db)).toEqual(['idx_operations_category', 'idx_operations_date', 'idx_operations_type_date']);
  });

  it('can run again, and on a database without the old index', () => {
    run(db);
    expect(() => run(db)).not.toThrow();
  });

  it('bounds a budget line\'s query by its dates, not only by type', () => {
    const query = `SELECT amount FROM operations
      WHERE category_id IN ('a', 'b') AND type = 'expense' AND date >= ? AND date <= ?`;
    const plan = () => db.prepare(`EXPLAIN QUERY PLAN ${query}`).all('2026-12-01', '2026-12-31')
      .map((row) => row.detail).join(' | ');
    expect(plan()).not.toContain('date>');
    run(db);
    expect(plan()).toContain('idx_operations_type_date (type=? AND date>? AND date<?)');
  });

  it('is registered in the migrations map and the journal', () => {
    expect(migrations.migrations.m0033).toBe(sql0033);
    expect(migrations.journal.entries.find((entry) => entry.idx === 33).tag).toBe('0033_operations_type_date_index');
    // SCHEMA_VERSION is the journal length; an entry at idx 33 needs at least 34.
    expect(migrations.journal.entries.length).toBeGreaterThan(33);
    // db.js finds a migration's SQL by its position in the map.
    expect(Object.keys(migrations.migrations)[33]).toBe('m0033');
  });
});
