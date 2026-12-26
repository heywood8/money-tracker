/**
 * The mark of an operation made from a bank notification (`fromNotification`: booked by
 * Penny on its own, or confirmed by the user), on a real SQLite with the real migrations and
 * services: it stays with the record through whatever is done to it.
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
// The setup file gives every id the same value.
jest.mock('react-native-uuid', () => ({ __esModule: true, default: { v4: () => require('crypto').randomUUID() } }));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-document-picker', () => ({}));

const { migrations } = jest.requireActual('../../drizzle/migrations').default;
const AccountsDB = require('../../app/services/AccountsDB');
const BackupRestore = require('../../app/services/BackupRestore');
const NotificationRulesDB = require('../../app/services/NotificationRulesDB');
const OperationsDB = require('../../app/services/OperationsDB');
const PreferencesDB = require('../../app/services/PreferencesDB');
const { rememberBookedOperation } = require('../../app/services/notifications/duplicateOperations');
const { markAutomaticOperations } = require('../../drizzle/dataRepairs');

let account;
const record = (description, extra) => OperationsDB.createOperation({
  type: 'expense', amount: '10.00', accountId: account.id, date: '2026-12-26', description, ...extra,
});
const marks = async () => Object.fromEntries((await OperationsDB.getAllOperations())
  .map(({ description, fromNotification }) => [description, fromNotification]));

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
    const booked = await record('Booked', { fromNotification: 'automatic' });
    const confirmed = await record('Confirmed', { fromNotification: 'confirmed' });
    await record('Typed');

    expect(await marks()).toEqual({ Booked: 'automatic', Confirmed: 'confirmed', Typed: null });
    // The row a save hands back goes on the list without another read.
    expect(OperationsDB.mapCreatedOperation(booked).fromNotification).toBe('automatic');
    expect(OperationsDB.mapCreatedOperation(confirmed).fromNotification).toBe('confirmed');
  });

  it('stays through an edit, and an edit does not give it', async () => {
    const booked = await record('Booked', { fromNotification: 'automatic' });
    const typed = await record('Typed');

    await OperationsDB.updateOperation(booked.id, { amount: '12.00', description: 'Booked, edited' });
    await OperationsDB.updateOperation(typed.id, { amount: '12.00', description: 'Typed, edited' });

    expect(await marks()).toEqual({ 'Booked, edited': 'automatic', 'Typed, edited': null });
  });

  it('goes to both halves of a split', async () => {
    const half = { type: 'expense', amount: '4.00', accountId: account.id, date: '2026-12-26' };
    const booked = await record('Booked', { fromNotification: 'automatic' });
    const confirmed = await record('Confirmed', { fromNotification: 'confirmed' });
    const typed = await record('Typed');

    await OperationsDB.splitOperation(booked.id, { amount: '6.00' }, { ...half, description: 'Booked, second half' });
    await OperationsDB.splitOperation(confirmed.id, { amount: '6.00' }, { ...half, description: 'Confirmed, second half' });
    await OperationsDB.splitOperation(typed.id, { amount: '6.00' }, { ...half, description: 'Typed, second half' });

    expect(await marks()).toEqual({
      Booked: 'automatic',
      'Booked, second half': 'automatic',
      Confirmed: 'confirmed',
      'Confirmed, second half': 'confirmed',
      Typed: null,
      'Typed, second half': null,
    });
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
      await record('Booked', { fromNotification: 'automatic' });
      await record('Confirmed', { fromNotification: 'confirmed' });
      await record('Typed');

      await restore(await BackupRestore.createBackup());

      expect(await marks()).toEqual({ Booked: 'automatic', Confirmed: 'confirmed', Typed: null });
    });

    it.each([['JSON', restoreJson], ['CSV', restoreCsv]])('is read from the list of booked operations in a %s file made before it', async (_name, restore) => {
      const { id } = await record('Booked');
      await record('Typed');
      mockDb.prepare("INSERT INTO app_metadata VALUES ('bank_notifications_booked_ops', ?, '')")
        .run(JSON.stringify([{ at: 1 }, { id, at: 1, payees: ['Booked'] }]));
      const backup = await BackupRestore.createBackup();
      backup.data.operations.forEach((operation) => { delete operation.from_notification; });

      await restore(backup);

      // Which of the two it was, the list does not say.
      expect(await marks()).toEqual({ Booked: 'confirmed', Typed: null });
      expect((await OperationsDB.getOperationById(id)).description).toBe('Typed');
    });
  });

  // Penny 0.350.0 marked both kinds with the 1 that now means "confirmed".
  describe('in a database of 0.350.0', () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z') });
      mockDb.exec(`INSERT INTO categories (id, name, type, category_type, created_at, updated_at)
        VALUES ('food', 'Food', 'entry', 'expense', '', ''), ('refunds', 'Refunds', 'entry', 'income', '', '')`);
    });
    afterEach(() => jest.useRealTimers());

    // What the pipeline does for a notification, in its order. A card then saves what the
    // user picked on it.
    const book = async (name, merchant, { card, ...extra } = {}) => {
      jest.advanceTimersByTime(3600 * 1000);
      const { id } = await record(name, { fromNotification: 'confirmed', categoryId: 'food', ...extra });
      jest.advanceTimersByTime(5);
      await rememberBookedOperation(id, [name, merchant]);
      jest.advanceTimersByTime(5);
      if (card) await card();
    };
    const learn = (merchant, label, bank = 'bank') => NotificationRulesDB.upsertMerchantRule(merchant, 'food', bank, { labelIfNew: label });
    const rename = (merchant, label) => NotificationRulesDB.upsertMerchantLabel(merchant, label, 'bank');
    const repair = () => markAutomaticOperations(mockRaw);
    const completed = () => PreferencesDB.getPreference('post_migration_markAutomaticOperations_completed');

    it('finds what was booked for a shop whose category and name were known by then', async () => {
      // Two spaces, and letters that change with the case: a rule holds the name tidied and
      // in capitals, the list in small letters.
      const shop = 'Кафе  Große İzmir';
      await book('First time', shop, { card: () => learn(shop, 'Кафе') });
      await book('Second time', shop);
      await record('Typed');

      await repair();

      const expected = { 'First time': 'confirmed', 'Second time': 'automatic', Typed: null };
      expect(await marks()).toEqual(expected);
      expect(await completed()).toBe('true');

      await repair();
      expect(await marks()).toEqual(expected);
    });

    it('leaves what the user had to pick something for, and what nothing proves', async () => {
      await learn('PHARMACY', 'Pharmacy');
      // Another shop, given the same name.
      await book('Pharmacy', 'PHARMACY 12 MAIN ST');
      // A person: a name to show, but a category to pick every time.
      await rename('IVAN I.', 'Ivan');
      await book('No category', 'IVAN I.');
      // A category, but a name to give: once left blank, once typed.
      await learn('KIOSK', null);
      await book('No name', 'KIOSK');
      await learn('BAKERY', null);
      await book('Name typed', 'BAKERY', { card: () => rename('BAKERY', 'Bakery') });
      await book('No rule', 'NOWHERE');
      await record('Not in the list', { fromNotification: 'confirmed' });

      await repair();

      expect(new Set(Object.values(await marks()))).toEqual(new Set(['confirmed']));
    });

    // Such a card leaves the shop's rule as it was, older than the operation.
    it('leaves a payment the user turned into something else on its card', async () => {
      const savings = await AccountsDB.createAccount({ name: 'Savings', balance: '0', currency: 'USD' });
      const transfer = { type: 'transfer', categoryId: null, toAccountId: savings.id };
      await learn('PHARMACY', 'Pharmacy');
      await rename('IVAN I.', 'Ivan');
      await book('To savings', 'PHARMACY', transfer);
      await book('To savings, by Ivan', 'IVAN I.', transfer);
      await book('Refund', 'PHARMACY', { type: 'income', categoryId: 'refunds' });
      await book('Payment', 'PHARMACY');

      await repair();

      expect(await marks()).toEqual({
        'To savings': 'confirmed', 'To savings, by Ivan': 'confirmed', Refund: 'confirmed', Payment: 'automatic',
      });
    });

    it('does not take the rule of one bank for the proof of what another booked', async () => {
      await learn('PHARMACY', 'Pharmacy', 'one bank');
      await book('One bank', 'PHARMACY');
      await book('Another bank, first time', 'PHARMACY', { card: () => learn('PHARMACY', 'Pharmacy', 'another bank') });
      await book('Any bank since', 'PHARMACY');

      await repair();

      expect(await marks()).toEqual({
        'One bank': 'confirmed', 'Another bank, first time': 'confirmed', 'Any bank since': 'automatic',
      });
    });

    it.each(['', 'not json', 'null', '{"id":1}', '[null, 7, {"id":1}, {"id":1,"payees":"x"}, {"id":1,"payees":[]}]'])('does not fail on a damaged list: %s', async (value) => {
      await record('Booked', { fromNotification: 'confirmed' });
      await PreferencesDB.setPreference('bank_notifications_booked_ops', value);

      await repair();

      expect(await marks()).toEqual({ Booked: 'confirmed' });
      expect(await completed()).toBe('true');
    });
  });
});
