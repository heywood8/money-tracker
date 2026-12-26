/**
 * "Reset database" on a real SQLite with the real migrations.
 *
 * The connection below behaves as expo-sqlite's does on Android: every step of a query lands
 * on its own a little later, a read stays open on the connection between its first step and
 * its last, and a connection that is closed under one takes the app down.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

jest.mock('../../drizzle/migrations', () => jest.requireActual('../../drizzle/migrations'));
jest.mock('../../app/utils/emergencyReset', () => ({ forceDeleteDatabase: jest.fn() }));

let file;
let crashes;
let native;
// Called with the SQL before each step but the first of a read, and before every other call;
// the call lands when the promise it may return resolves, and fails if it throws.
let onStep;

const connect = () => {
  native = new DatabaseSync(file, { enableForeignKeyConstraints: false, enableDoubleQuotedStringLiterals: true });
  const connection = native;
  const openReads = new Set();
  const land = async (sql, run) => {
    await new Promise((resolve) => setTimeout(resolve));
    await onStep?.(sql);
    return run();
  };
  const read = async (sql, params = []) => {
    const rows = connection.prepare(sql).iterate(...params);
    const first = rows.next();
    if (first.done) return [];
    openReads.add(rows);
    return land(sql, () => {
      const all = [first.value, ...rows].map((row) => ({ ...row }));
      openReads.delete(rows);
      return all;
    });
  };
  const raw = {
    getAllAsync: read,
    getFirstAsync: async (sql, params) => (await read(sql, params))[0] ?? null,
    runAsync: (sql, params = []) => land(sql, () => {
      const { changes, lastInsertRowid } = connection.prepare(sql).run(...params);
      return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
    }),
    execAsync: (sql) => land(sql, () => connection.exec(sql)),
    withTransactionAsync: async (task) => {
      try {
        await raw.execAsync('BEGIN');
        await task();
        await raw.execAsync('COMMIT');
      } catch (error) {
        await raw.execAsync('ROLLBACK');
        throw error;
      }
    },
    closeAsync: () => land('close', () => {
      crashes += openReads.size;
      connection.close();
    }),
  };
  return raw;
};

/** Stops the next step that has this SQL, until it is told to go on. */
const hold = (pattern) => {
  let reached;
  let goOn;
  const isReached = new Promise((resolve) => { reached = resolve; });
  onStep = (sql) => {
    if (!pattern.test(sql)) return undefined;
    onStep = null;
    reached();
    return new Promise((resolve) => { goOn = resolve; });
  };
  return { isReached, goOn: () => goOn() };
};
/** Long enough for anything that does not wait to have gone wrong. */
const aWhile = () => new Promise((resolve) => setTimeout(resolve, 100));

/** The app, started on the file as it is. */
const start = () => {
  jest.resetModules();
  require('expo-sqlite').openDatabaseAsync.mockImplementation(async () => connect());
  return {
    ...require('../../app/services/db'),
    forceDeleteDatabase: require('../../app/utils/emergencyReset').forceDeleteDatabase,
  };
};
const addAccount = (name) => (db) => db.runAsync(
  'INSERT INTO accounts (name, balance, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  [name, '10', 'USD', 'now', 'now'],
);
const accountNames = async ({ queryAll }) => (
  (await queryAll('SELECT name FROM accounts ORDER BY id')).map(({ name }) => name)
);

let app;
beforeEach(async () => {
  ['log', 'debug', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'penny-reset-')), 'penny.db');
  crashes = 0;
  onStep = null;
  app = start();
  await app.executeTransaction(async (db) => {
    await addAccount('Card')(db);
    await addAccount('Cash')(db);
  });
});

afterEach(() => {
  if (native.isOpen) native.close();
  fs.rmSync(path.dirname(file), { recursive: true });
  jest.restoreAllMocks();
});

it('leaves an empty database that can be used', async () => {
  await app.recreateDatabase();

  expect(await accountNames(app)).toEqual([]);
  await app.executeTransaction(addAccount('New'));
  expect(await accountNames(app)).toEqual(['New']);
  expect(await app.queryFirst('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  expect(app.forceDeleteDatabase).not.toHaveBeenCalled();
});

it('lets a query that is still being read finish', async () => {
  const reading = hold(/FROM accounts/);
  const names = accountNames(app);
  await reading.isReached;

  const reset = app.recreateDatabase();
  await aWhile();
  reading.goOn();

  expect(await names).toEqual(['Card', 'Cash']);
  await reset;
  expect(await accountNames(app)).toEqual([]);
  expect(crashes).toBe(0);
  expect(app.forceDeleteDatabase).not.toHaveBeenCalled();
});

it('has whoever asks meanwhile wait for the new database', async () => {
  const dropping = hold(/DROP TABLE/);
  const reset = app.recreateDatabase();
  await dropping.isReached;

  const names = accountNames(app);
  const written = app.executeQuery("INSERT INTO app_metadata (key, value, updated_at) VALUES ('kept', 'yes', 'now')");
  const connection = app.getDatabase();
  await aWhile();
  dropping.goOn();
  await reset;

  expect(await names).toEqual([]);
  await written;
  expect(await app.queryFirst("SELECT value FROM app_metadata WHERE key = 'kept'")).toEqual({ value: 'yes' });
  expect(await (await connection).raw.getAllAsync('SELECT * FROM accounts')).toEqual([]);
  expect(crashes).toBe(0);
});

it('takes its turn among the transactions', async () => {
  const writing = hold(/INSERT INTO accounts/);
  const before = app.executeTransaction(async (db) => {
    await addAccount('Before')(db);
    // By the way everybody else takes: it must not wait for the reset, which waits for it.
    return accountNames(app);
  });
  await writing.isReached;

  const reset = app.recreateDatabase();
  const after = app.executeTransaction(addAccount('After'));
  await aWhile();
  writing.goOn();

  expect(await before).toEqual(['Card', 'Cash', 'Before']);
  await reset;
  await after;
  expect(await accountNames(app)).toEqual(['After']);
  expect(crashes).toBe(0);
});

it('is over before the next one begins', async () => {
  const dropping = hold(/DROP TABLE/);
  const first = app.recreateDatabase();
  const second = app.recreateDatabase();
  await dropping.isReached;
  await aWhile();
  dropping.goOn();

  await Promise.all([first, second]);
  expect(await accountNames(app)).toEqual([]);
  expect(app.forceDeleteDatabase).not.toHaveBeenCalled();
});

it.each([
  ['before the tables are gone', /DROP TABLE IF EXISTS "operations"/, ['Card', 'Cash']],
  ['before there are new ones', /CREATE TABLE/, []],
])('leaves a database that can be used when the app is killed %s', async (_, step, expected) => {
  const killed = hold(step);
  app.recreateDatabase();
  await killed.isReached;
  native.close();
  onStep = null;

  app = start();

  expect(await accountNames(app)).toEqual(expected);
  await app.executeTransaction(addAccount('New'));
  expect(await accountNames(app)).toEqual([...expected, 'New']);
  expect(await app.queryAll('SELECT * FROM operations')).toEqual([]);
});

describe('when the tables cannot be dropped', () => {
  beforeEach(() => {
    onStep = (sql) => {
      if (/DROP TABLE/.test(sql)) throw new Error('database disk image is malformed');
    };
  });

  it('deletes the file', async () => {
    app.forceDeleteDatabase.mockImplementation(async () => {
      expect(native.isOpen).toBe(false);
      ['', '-wal', '-shm'].forEach((suffix) => fs.rmSync(file + suffix, { force: true }));
      return true;
    });

    await app.recreateDatabase();

    expect(await accountNames(app)).toEqual([]);
  });

  it('says so when that fails too, and does not keep anybody waiting', async () => {
    app.forceDeleteDatabase.mockResolvedValue(false);

    await expect(app.recreateDatabase()).rejects.toThrow('database disk image is malformed');

    expect(await accountNames(app)).toEqual(['Card', 'Cash']);
    await app.executeTransaction(addAccount('New'));
    expect(await accountNames(app)).toEqual(['Card', 'Cash', 'New']);
  });
});
