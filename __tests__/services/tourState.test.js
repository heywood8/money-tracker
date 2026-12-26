/** Who is offered the tour, on a real SQLite with the real migrations and services. */
const { DatabaseSync } = require('node:sqlite');

let mockDb;
const mockRaw = {
  runAsync: async (sql, params = []) => {
    const { lastInsertRowid, changes } = mockDb.prepare(sql).run(...params);
    return { lastInsertRowId: Number(lastInsertRowid), changes: Number(changes) };
  },
  getFirstAsync: async (sql, params = []) => mockDb.prepare(sql).get(...params) ?? null,
  getAllAsync: async (sql, params = []) => mockDb.prepare(sql).all(...params),
};
jest.mock('../../app/services/db', () => ({
  executeQuery: (...args) => mockRaw.runAsync(...args),
  executeTransaction: async (callback) => {
    mockDb.exec('BEGIN');
    try {
      const result = await callback(mockRaw);
      mockDb.exec('COMMIT');
      return result;
    } catch (error) {
      mockDb.exec('ROLLBACK');
      throw error;
    }
  },
  queryAll: (...args) => mockRaw.getAllAsync(...args),
  queryFirst: (...args) => mockRaw.getFirstAsync(...args),
}));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///mock/', readDirectoryAsync: async () => [] }));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-document-picker', () => ({}));

const { migrations } = jest.requireActual('../../drizzle/migrations').default;
const BackupRestore = require('../../app/services/BackupRestore');
const { appEvents, EVENTS } = require('../../app/services/eventEmitter');
const { TOUR_STATE, isTourNews, rememberTour } = require('../../app/services/tourState');

const store = (key, value) => mockDb.prepare("INSERT OR REPLACE INTO app_metadata VALUES (?, ?, '')").run(key, value);
const stored = (key) => mockDb.prepare('SELECT value FROM app_metadata WHERE key = ?').get(key)?.value;

beforeEach(() => {
  ['log', 'debug', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  mockDb = new DatabaseSync(':memory:');
  Object.values(migrations).forEach((sql) => (
    sql.split('--> statement-breakpoint').forEach((statement) => mockDb.exec(statement))
  ));
  // What an install older than the tour has.
  store('app_language', 'en');
});
afterEach(() => {
  if (mockDb.isOpen) mockDb.close();
  jest.restoreAllMocks();
});

describe('the tour is news', () => {
  it('to someone who had the app before it', async () => {
    expect(await isTourNews()).toBe(true);
  });

  it.each(Object.values(TOUR_STATE))('until it is remembered as %s, which the app hears of', async (state) => {
    const heard = jest.fn();
    const unsubscribe = appEvents.on(EVENTS.TOUR_STATE_CHANGED, () => heard(stored('tour_state')));
    await rememberTour(state);
    unsubscribe();

    expect(heard.mock.calls).toEqual([[state]]);
    expect(await isTourNews()).toBe(false);
  });

  it('not to someone whose first launch had it, before there was this to remember it by', async () => {
    store('getting_started', JSON.stringify({ mode: 'own', dismissed: true }));

    expect(await isTourNews()).toBe(false);
  });

  it('to nobody while the database cannot be read', async () => {
    mockDb.close();

    await expect(isTourNews()).rejects.toThrow();
  });
});

it('gets by when it cannot be remembered', async () => {
  mockDb.exec('DROP TABLE app_metadata');
  const heard = jest.fn();
  const unsubscribe = appEvents.on(EVENTS.TOUR_STATE_CHANGED, heard);
  await rememberTour(TOUR_STATE.seen);
  unsubscribe();

  expect(heard).not.toHaveBeenCalled();
});

describe('restoring a backup', () => {
  const older = async () => JSON.parse(JSON.stringify(await BackupRestore.createBackup()));

  // "I have a backup" is one of the ways out of the tour, and the backup may be older than it.
  it.each([
    ['tour_state', 'seen', 'seen'],
    ['tour_state', 'declined', 'declined'],
    ['getting_started', '{"mode":"own"}', 'seen'],
  ])('does not make it news again to someone with %s: %s', async (key, value, kept) => {
    const backup = await older();
    store(key, value);
    await BackupRestore.restoreBackup(backup);

    expect(stored('getting_started')).toBeUndefined();
    expect(stored('tour_state')).toBe(kept);
    expect(await isTourNews()).toBe(false);
  });

  it('leaves it news to someone who has not seen it', async () => {
    await BackupRestore.restoreBackup(await older());

    expect(await isTourNews()).toBe(true);
  });

  it('takes what the backup knows, unless this device knows better', async () => {
    store('tour_state', 'declined');
    const backup = await older();
    mockDb.exec("DELETE FROM app_metadata WHERE key = 'tour_state'");
    await BackupRestore.restoreBackup(backup);
    expect(stored('tour_state')).toBe('declined');

    await rememberTour(TOUR_STATE.seen);
    await BackupRestore.restoreBackup(backup);
    expect(stored('tour_state')).toBe('seen');
  });
});
