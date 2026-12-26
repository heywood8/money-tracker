/**
 * The mark of an operation made from a bank notification (`fromNotification`), on a real
 * SQLite with the real migrations and services: it stays with the record through whatever
 * is done to it.
 */
jest.unmock('drizzle-orm');
const { DatabaseSync } = require('node:sqlite');
const { drizzle } = require('drizzle-orm/sqlite-proxy');

let mockDb;
const mockRaw = {
  runAsync: async (sql, params = []) => {
    const { lastInsertRowid, changes } = mockDb.prepare(sql).run(...params);
    return { lastInsertRowId: Number(lastInsertRowid), changes: Number(changes) };
  },
  getFirstAsync: async (sql, params = []) => mockDb.prepare(sql).get(...params) ?? null,
  getAllAsync: async (sql, params = []) => mockDb.prepare(sql).all(...params),
};
const mockDrizzle = drizzle(async (sql, params, method) => {
  const statement = mockDb.prepare(sql);
  if (method === 'run') {
    statement.run(...params);
    return { rows: [] };
  }
  statement.setReturnArrays(true);
  return { rows: statement.all(...params) };
});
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
  getDrizzle: async () => mockDrizzle,
  queryAll: (...args) => mockRaw.getAllAsync(...args),
  queryFirst: (...args) => mockRaw.getFirstAsync(...args),
}));

let mockFile;
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock/',
  readAsStringAsync: async () => mockFile,
  writeAsStringAsync: async () => {},
  readDirectoryAsync: async () => [],
}));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-document-picker', () => ({}));

const { migrations } = jest.requireActual('../../drizzle/migrations').default;
const AccountsDB = require('../../app/services/AccountsDB');
const BackupRestore = require('../../app/services/BackupRestore');
const OperationsDB = require('../../app/services/OperationsDB');

let account;
const record = (description, extra) => OperationsDB.createOperation({
  type: 'expense', amount: '10.00', accountId: account.id, date: '2026-12-26', description, ...extra,
});
const marked = async () => (await OperationsDB.getAllOperations())
  .filter((operation) => operation.fromNotification).map((operation) => operation.description).sort();

beforeEach(async () => {
  ['log', 'debug', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec('PRAGMA foreign_keys = ON');
  Object.values(migrations).forEach((sql) => (
    sql.split('--> statement-breakpoint').forEach((statement) => mockDb.exec(statement))
  ));
  account = await AccountsDB.createAccount({ name: 'Card', balance: '100', currency: 'USD' });
});
afterEach(() => {
  mockDb.close();
  jest.restoreAllMocks();
});

describe('the mark of an operation made from a bank notification', () => {
  it('is what the operation was saved with', async () => {
    const booked = await record('Booked', { fromNotification: true });
    const typed = await record('Typed');

    expect((await OperationsDB.getOperationById(booked.id)).fromNotification).toBe(true);
    expect((await OperationsDB.getOperationById(typed.id)).fromNotification).toBe(false);
    // The row a save hands back goes on the list without another read.
    expect(OperationsDB.mapCreatedOperation(booked).fromNotification).toBe(true);
  });

  it('stays through an edit, and an edit does not give it', async () => {
    const booked = await record('Booked', { fromNotification: true });
    const typed = await record('Typed');

    await OperationsDB.updateOperation(booked.id, { amount: '12.00', description: 'Booked, edited' });
    await OperationsDB.updateOperation(typed.id, { amount: '12.00', description: 'Typed, edited' });

    expect(await marked()).toEqual(['Booked, edited']);
  });

  it('goes to both halves of a split', async () => {
    const half = { type: 'expense', amount: '4.00', accountId: account.id, date: '2026-12-26' };
    const booked = await record('Booked', { fromNotification: true });
    const typed = await record('Typed');

    await OperationsDB.splitOperation(booked.id, { amount: '6.00' }, { ...half, description: 'Booked, second half' });
    await OperationsDB.splitOperation(typed.id, { amount: '6.00' }, { ...half, description: 'Typed, second half' });

    expect(await marked()).toEqual(['Booked', 'Booked, second half']);
  });

  describe('in a backup', () => {
    // A restore numbers the operations from 1 again: with the first one gone, "Booked"
    // (2) becomes 1, and its old number goes to "Typed".
    beforeEach(async () => {
      const { id } = await record('Deleted');
      await OperationsDB.deleteOperation(id);
    });

    const restoreJson = (backup) => BackupRestore.restoreBackup(JSON.parse(JSON.stringify(backup)));
    const restoreCsv = (backup) => {
      mockFile = BackupRestore.buildCombinedCSV(backup);
      return BackupRestore.importBackupFromFile({ fileUri: 'file:///mock/b.csv', filename: 'b.csv' });
    };

    it.each([['JSON', restoreJson], ['CSV', restoreCsv]])('survives the round trip through %s', async (_name, restore) => {
      await record('Booked', { fromNotification: true });
      await record('Typed');

      await restore(await BackupRestore.createBackup());

      expect(await marked()).toEqual(['Booked']);
    });

    it.each([['JSON', restoreJson], ['CSV', restoreCsv]])('is read from the list of booked operations in a %s file made before it', async (_name, restore) => {
      const { id } = await record('Booked');
      await record('Typed');
      mockDb.prepare("INSERT INTO app_metadata VALUES ('bank_notifications_booked_ops', ?, '')")
        .run(JSON.stringify([{ at: 1 }, { id, at: 1, payees: ['Booked'] }]));
      const backup = await BackupRestore.createBackup();
      backup.data.operations.forEach((operation) => { delete operation.from_notification; });

      await restore(backup);

      expect(await marked()).toEqual(['Booked']);
      expect((await OperationsDB.getOperationById(id)).description).toBe('Typed');
    });
  });
});
