import sql0034 from '../../drizzle/0034_operation_from_notification';

const { DatabaseSync } = require('node:sqlite');

// jest.setup.js replaces drizzle/migrations with a stub for every other suite.
// The whole point here is that the real registration is complete, so read the
// actual module.
const migrations = jest.requireActual('../../drizzle/migrations').default;

/**
 * Migration 0034 adds operations.from_notification and marks the operations the
 * notification pipeline still remembers booking.
 */
describe('Migration 0034 — operations made from a bank notification', () => {
  let db;
  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE operations (id INTEGER PRIMARY KEY AUTOINCREMENT, amount TEXT);
      CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO operations (amount) VALUES ('1'), ('2'), ('3'), ('4');
      INSERT INTO app_metadata VALUES ('language', '[{"id":1}]', '');
    `);
  });
  afterEach(() => db.close());

  const remember = (value) => db
    .prepare("INSERT INTO app_metadata VALUES ('bank_notifications_booked_ops', ?, '')").run(value);
  const migrate = () => sql0034.split('--> statement-breakpoint').forEach((statement) => db.exec(statement));
  const marks = () => db.prepare('SELECT from_notification FROM operations ORDER BY id').all()
    .map((row) => row.from_notification);

  it('marks what the pipeline remembers booking, and nothing else', () => {
    remember(JSON.stringify([
      { id: 2, at: 1, payees: ['Shop'] },
      // Long deleted.
      { id: 99, at: 1, payees: ['Gone'] },
      { id: 4, at: 1, payees: ['Taxi', 'Yandex'] },
    ]));
    migrate();
    expect(marks()).toEqual([0, 1, 0, 1]);
  });

  it('leaves every operation unmarked when nothing is remembered', () => {
    migrate();
    expect(marks()).toEqual([0, 0, 0, 0]);
  });

  it('gives a new operation 0 unless it says otherwise', () => {
    migrate();
    db.exec("INSERT INTO operations (amount) VALUES ('5')");
    expect(marks()).toEqual([0, 0, 0, 0, 0]);
  });

  // An error here would take the new column back with it, and the app would not start.
  it.each([
    ['', [0, 0, 0, 0]],
    ['not json', [0, 0, 0, 0]],
    ['[{"id":2', [0, 0, 0, 0]],
    ['null', [0, 0, 0, 0]],
    ['"text"', [0, 0, 0, 0]],
    ['{"id":2}', [0, 0, 0, 0]],
    ['[null, 7, "x", [], {}, {"id":null}, {"id":{"a":1}}, {"id":3}]', [0, 0, 1, 0]],
  ])('does not fail on a damaged list: %s', (value, expected) => {
    remember(value);
    expect(migrate).not.toThrow();
    expect(marks()).toEqual(expected);
  });

  it('is registered in the migrations map and the journal', () => {
    expect(migrations.migrations.m0034).toBe(sql0034);
    expect(migrations.journal.entries.find((entry) => entry.idx === 34).tag).toBe('0034_operation_from_notification');
    // SCHEMA_VERSION is the journal length; an entry at idx 34 needs at least 35.
    expect(migrations.journal.entries.length).toBeGreaterThan(34);
    // db.js finds a migration's SQL by its position in the map.
    expect(Object.keys(migrations.migrations)[34]).toBe('m0034');
  });
});
