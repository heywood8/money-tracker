/**
 * The first launch on a real SQLite with the real migrations and the real services:
 * what matters is the books the user is left with.
 */
jest.unmock('drizzle-orm');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { drizzle } = require('drizzle-orm/sqlite-proxy');

let mockDb;
// Called before every write; one that throws is a write that fails.
let mockBeforeWrite;
const mockRaw = {
  runAsync: jest.fn(async (sql, params = []) => {
    mockBeforeWrite?.(sql, params);
    const { lastInsertRowid, changes } = mockDb.prepare(sql).run(...params);
    return { lastInsertRowId: Number(lastInsertRowid), changes: Number(changes) };
  }),
  getFirstAsync: jest.fn(async (sql, params = []) => mockDb.prepare(sql).get(...params) ?? null),
  getAllAsync: jest.fn(async (sql, params = []) => mockDb.prepare(sql).all(...params)),
};
const mockDrizzle = drizzle(async (sql, params, method) => {
  if (!/^select/i.test(sql)) mockBeforeWrite?.(sql, params);
  const statement = mockDb.prepare(sql);
  if (method === 'run') {
    statement.run(...params);
    return { rows: [] };
  }
  statement.setReturnArrays(true);
  return { rows: statement.all(...params) };
});

// As in the app: one connection, so whatever runs meanwhile is part of the transaction. One
// in another, which would wait for itself there for ever, is an error here.
const mockTransaction = async (callback) => {
  mockDb.exec('BEGIN');
  try {
    const result = await callback(mockRaw);
    mockDb.exec('COMMIT');
    return result;
  } catch (error) {
    mockDb.exec('ROLLBACK');
    throw error;
  }
};

jest.mock('../../app/services/db', () => ({
  executeQuery: (...args) => mockRaw.runAsync(...args),
  executeTransaction: (...args) => mockTransaction(...args),
  getDrizzle: async () => mockDrizzle,
  queryAll: (...args) => mockRaw.getAllAsync(...args),
  queryFirst: (...args) => mockRaw.getFirstAsync(...args),
}));
jest.mock('../../app/utils/dateUtils', () => ({
  ...jest.requireActual('../../app/utils/dateUtils'),
  todayLocalDate: () => '2026-12-25',
}));

const { migrations } = jest.requireActual('../../drizzle/migrations').default;
const { hasOwnBooks, startWithOwnMoney, startWithSampleData } = require('../../app/services/firstRun');
const AccountsDB = require('../../app/services/AccountsDB');
const CategoriesDB = require('../../app/services/CategoriesDB');
const defaultCategories = require('../../app/defaults/defaultCategories.json');
const { getCategoryColorSlot } = require('../../app/utils/categoryUtils');
const german = require('../../assets/i18n/de.json');

const accounts = () => mockDb
  .prepare('SELECT name, balance, currency FROM accounts WHERE deleted_at IS NULL ORDER BY id').all()
  .map((row) => ({ ...row }));
const operations = () => mockDb
  .prepare('SELECT type, amount, category_id, date FROM operations ORDER BY id').all().map((row) => ({ ...row }));
const preference = (key) => mockDb.prepare('SELECT value FROM app_metadata WHERE key = ?').get(key)?.value;
const categoryName = (id) => mockDb.prepare('SELECT name FROM categories WHERE id = ?').get(id)?.name;

const OWN = {
  language: 'en',
  currency: 'USD',
  accounts: [{ name: 'Card', balance: '1240' }, { name: 'Cash', balance: '60.5' }],
};
const COFFEE = { amount: '4.5', categoryId: 'expense-food-coffee-cafe' };

/** What a version before the tour left behind when it was closed on its first screen. */
const plantOldSeed = async () => {
  await AccountsDB.createAccount({ name: 'Checking', balance: '0', currency: 'USD' });
  await AccountsDB.createAccount({ name: 'Savings', balance: '5000', currency: 'USD' });
  await AccountsDB.createAccount({ name: 'Cash', balance: '100', currency: 'USD' });
  await AccountsDB.createAccount({ name: 'EUR Cash', balance: '100', currency: 'EUR' });
};

const openDatabase = (file = ':memory:') => {
  const database = new DatabaseSync(file);
  database.exec('PRAGMA foreign_keys = ON');
  Object.values(migrations).forEach((sql) => (
    sql.split('--> statement-breakpoint').forEach((statement) => database.exec(statement))
  ));
  return database;
};

beforeEach(() => {
  ['log', 'debug', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  mockBeforeWrite = null;
  mockDb = openDatabase();
});

afterEach(() => {
  mockDb.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('startWithOwnMoney', () => {
  it('opens the accounts with the figures given and marks the first launch as done', async () => {
    await startWithOwnMoney(OWN);
    expect(accounts()).toEqual([
      { name: 'Card', balance: '1240.00', currency: 'USD' },
      { name: 'Cash', balance: '60.50', currency: 'USD' },
    ]);
    expect(operations()).toEqual([]);
    expect(preference('app_language')).toBe('en');
    expect(JSON.parse(preference('getting_started'))).toEqual({ mode: 'own' });
  });

  it('records the purchase of the tour and still ends at the balance the user has now', async () => {
    await startWithOwnMoney({ ...OWN, purchase: COFFEE });
    expect(accounts()[0]).toEqual({ name: 'Card', balance: '1240.00', currency: 'USD' });
    expect(operations()).toEqual([
      { type: 'expense', amount: '4.50', category_id: 'expense-food-coffee-cafe', date: '2026-12-25' },
    ]);
  });

  it('takes the purchase from the cash when only the cash is filled in', async () => {
    await startWithOwnMoney({
      ...OWN, accounts: [{ name: 'Card', balance: '0' }, { name: 'Cash', balance: '60' }], purchase: COFFEE,
    });
    expect(accounts().map(({ balance }) => Number(balance))).toEqual([0, 60]);
    expect(mockDb.prepare('SELECT a.name FROM operations o JOIN accounts a ON a.id = o.account_id').get().name)
      .toBe('Cash');
  });

  it('does not go below zero for a user who skipped the balances', async () => {
    await startWithOwnMoney({
      ...OWN, accounts: [{ name: 'Card', balance: '0' }, { name: 'Cash', balance: '0' }], purchase: COFFEE,
    });
    expect(accounts().map(({ balance }) => Number(balance))).toEqual([0, 0]);
    expect(operations()).toHaveLength(1);
  });

  it('keeps whole-unit currencies whole', async () => {
    await startWithOwnMoney({
      language: 'hy', currency: 'AMD', accounts: [{ name: 'Քարտ', balance: '250000' }], purchase: { ...COFFEE, amount: '1500' },
    });
    expect(Number(accounts()[0].balance)).toBe(250000);
    expect(operations()[0].amount).toBe('1500');
  });

  it('names the categories in the language of the user', async () => {
    await startWithOwnMoney({ ...OWN, language: 'de' });
    expect(categoryName('expense-food-coffee-cafe')).toBe(german.coffee_cafe);
  });

  it('gives each category the chart colour of its place in the list, however fast they are written', async () => {
    // The colour goes by the time a category was created, and a transaction writes many in
    // one millisecond. Here the clock does not move at all.
    jest.useFakeTimers({ now: new Date('2026-12-25T12:00:00Z') });
    await startWithOwnMoney(OWN);

    const categories = await CategoriesDB.getAllCategories(true);
    const groupOf = (category) => [category.category_type, category.parentId ?? null].join();
    const listed = defaultCategories.filter(({ isShadow }) => !isShadow);
    const places = listed.map((category) => [
      category.id, listed.filter((other) => groupOf(other) === groupOf(category)).indexOf(category),
    ]);
    const slots = listed.map(({ id }) => [
      id, getCategoryColorSlot(categories.find((category) => category.id === id), categories),
    ]);
    expect(slots).toEqual(places);
  });

  it.each([
    ['an account', (sql) => /insert into "accounts"/i.test(sql)],
    ['the purchase', (sql) => sql.includes('INTO operations')],
    ['the first steps', (_sql, params) => params.includes('getting_started')],
    ['the language', (_sql, params) => params.includes('app_language')],
  ])('leaves nothing in the way of a second try when %s could not be saved', async (_name, isIt) => {
    mockBeforeWrite = (...write) => { if (isIt(...write)) throw new Error('disk full'); };
    await expect(startWithOwnMoney({ ...OWN, purchase: COFFEE })).rejects.toThrow();
    expect(await hasOwnBooks()).toBe(false);
    expect(preference('app_language')).toBeUndefined();

    // With a figure put right and in another language: neither is held up by the first try.
    mockBeforeWrite = null;
    await startWithOwnMoney({
      ...OWN, language: 'de', accounts: [{ name: 'Karte', balance: '900' }], purchase: COFFEE,
    });
    expect(accounts()).toEqual([{ name: 'Karte', balance: '900.00', currency: 'USD' }]);
    expect(operations()).toHaveLength(1);
    expect(categoryName(COFFEE.categoryId)).toBe(german.coffee_cafe);
    expect(preference('app_language')).toBe('de');
  });

  it('is there as a whole or not at all, whenever the app is closed', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'penny-first-run-'));
    const file = path.join(folder, 'penny.db');
    mockDb.close();
    mockDb = openDatabase(file);
    // What another connection can see is what an app closed now would leave behind.
    const nextLaunch = new DatabaseSync(file);
    const count = (table) => nextLaunch.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
    const rows = () => count('accounts') + count('categories') + count('operations');
    const seen = [];
    mockBeforeWrite = () => seen.push(rows());
    try {
      await startWithOwnMoney({ ...OWN, purchase: COFFEE });
      expect(seen.length).toBeGreaterThan(5);
      expect(seen.filter((left) => left > 0)).toEqual([]);
      expect(count('accounts')).toBe(2);
      expect(count('operations')).toBe(1);
    } finally {
      nextLaunch.close();
      fs.rmSync(folder, { recursive: true });
    }
  });

  it('happens once, however often it is asked for', async () => {
    await startWithOwnMoney({ ...OWN, purchase: COFFEE });
    await startWithOwnMoney({ ...OWN, purchase: COFFEE });
    expect(accounts()).toHaveLength(2);
    expect(operations()).toHaveLength(1);
  });

  it('replaces the sample accounts an older version left untouched', async () => {
    await plantOldSeed();
    expect(await hasOwnBooks()).toBe(false);
    await startWithOwnMoney(OWN);
    expect(accounts().map(({ name }) => name)).toEqual(['Card', 'Cash']);
  });

  it('adds nothing to books that already exist', async () => {
    await AccountsDB.createAccount({ name: 'Wallet', balance: '10', currency: 'EUR' });
    await startWithOwnMoney({ ...OWN, purchase: COFFEE });
    expect(accounts()).toEqual([{ name: 'Wallet', balance: '10', currency: 'EUR' }]);
    expect(operations()).toEqual([]);
    expect(preference('app_language')).toBe('en');
    expect(preference('getting_started')).toBeUndefined();
  });
});

describe('startWithSampleData', () => {
  it('fills in the sample accounts and operations', async () => {
    await startWithSampleData({ language: 'en' });
    expect(accounts().map(({ name }) => name)).toEqual(['Checking', 'Savings', 'Cash', 'EUR Cash']);
    expect(operations()).toHaveLength(5);
    expect(JSON.parse(preference('getting_started'))).toEqual({ mode: 'sample' });
    expect(preference('app_language')).toBe('en');
  });
});

describe('hasOwnBooks', () => {
  it('is false for an empty database', async () => {
    expect(await hasOwnBooks()).toBe(false);
  });

  it('is true once a sample account has been changed', async () => {
    await plantOldSeed();
    mockDb.exec("UPDATE accounts SET balance = '120' WHERE name = 'Cash'");
    expect(await hasOwnBooks()).toBe(true);
  });

  it('is true for sample accounts with operations', async () => {
    await startWithSampleData({ language: 'en' });
    expect(await hasOwnBooks()).toBe(true);
  });
});
