/**
 * An update of the app on a real SQLite: the database the version before the last migration
 * left behind, opened by this one.
 *
 * db.js has to be told about every migration by hand (isSchemaComplete and
 * detectAppliedMigrations). One it does not know is skipped on every phone that has the app
 * already, and a fresh install, which is all the other suites have, does not show it.
 */
const { DatabaseSync } = require('node:sqlite');

jest.mock('../../drizzle/migrations', () => jest.requireActual('../../drizzle/migrations'));

const config = jest.requireActual('../../drizzle/migrations').default;
const migrations = Object.values(config.migrations);
const databaseAfter = (applied) => {
  const database = new DatabaseSync(':memory:', { enableDoubleQuotedStringLiterals: true });
  applied.forEach((sql) => sql.split('--> statement-breakpoint').forEach((statement) => database.exec(statement)));
  database.exec(`PRAGMA user_version = ${applied.length}`);
  return database;
};
const schemaOf = (database) => database.prepare(`
  SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT IN ('__drizzle_migrations', 'sqlite_sequence')
  ORDER BY name
`).all().map((row) => ({ ...row }));

/** As expo-sqlite's connection. */
const connectionTo = (database) => {
  const connection = {
    getAllAsync: async (sql, params = []) => database.prepare(sql).all(...params).map((row) => ({ ...row })),
    getFirstAsync: async (sql, params = []) => database.prepare(sql).get(...params) ?? null,
    runAsync: async (sql, params = []) => database.prepare(sql).run(...params),
    execAsync: async (sql) => database.exec(sql),
    withTransactionAsync: async (task) => {
      database.exec('BEGIN');
      try {
        await task();
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return connection;
};

beforeEach(() => {
  ['log', 'debug', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});
afterEach(() => jest.restoreAllMocks());

it('recognises every migration a complete database has', async () => {
  const connection = connectionTo(databaseAfter(migrations));
  // One for each migration that is applied.
  const transactions = jest.spyOn(connection, 'withTransactionAsync');

  await require('../../app/services/db').applyPendingMigrations(connection, config);

  expect(transactions).not.toHaveBeenCalled();
});

it('brings a database that lacks only the last migration up to date', async () => {
  const database = databaseAfter(migrations.slice(0, -1));
  require('expo-sqlite').openDatabaseAsync.mockResolvedValue(connectionTo(database));

  await require('../../app/services/db').getDatabase();

  expect(schemaOf(database)).toEqual(schemaOf(databaseAfter(migrations)));
  // The next start does not look any more.
  expect(database.prepare('PRAGMA user_version').get().user_version).toBe(migrations.length);
});
