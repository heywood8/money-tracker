import defaultAccounts from '../defaults/defaultAccounts';
import { todayLocalDate } from '../utils/dateUtils';
import * as AccountsDB from './AccountsDB';
import * as CategoriesDB from './CategoriesDB';
import * as Currency from './currency';
import { executeTransaction, queryFirst } from './db';
import * as OperationsDB from './OperationsDB';
import { PREF_KEYS, setJsonPreference, setPreference } from './PreferencesDB';

/**
 * What the first launch writes: either the user's own accounts, with the purchase they
 * recorded in the tour, or the sample data. Nothing is written before the user has
 * chosen one of the two.
 *
 * It goes in as one transaction, together with the stored language, which is what marks
 * the first launch as done. However it ends, a failed write or an app closed half way, the
 * user either has their books or is asked again. See docs/ONBOARDING.md.
 */

/** Which books the user started with; the getting-started card reads it. */
export const START_MODE = { own: 'own', sample: 'sample' };

/**
 * Versions before the tour created the sample accounts as soon as the app was opened,
 * before a language was chosen. Someone who closed it there has them and nothing else.
 */
const isUntouchedSeed = (accounts) => accounts.length === defaultAccounts.length
  && defaultAccounts.every((seed) => accounts.some((account) => (
    account.name === seed.name
    && account.currency === seed.currency
    && Currency.compare(account.balance, seed.balance) === 0
  )));

const hasOperations = async () => Boolean(await queryFirst('SELECT 1 AS present FROM operations LIMIT 1'));

/**
 * Whether the database already holds somebody's records. A first launch can find them:
 * a restored backup replaces the settings too, and an old one has no language in it.
 * They are never added to and never deleted.
 *
 * @returns {Promise<boolean>}
 */
export const hasOwnBooks = async () => {
  if (await hasOperations()) return true;
  const accounts = await AccountsDB.getAllAccounts();
  return accounts.length > 0 && !isUntouchedSeed(accounts);
};

const createCategories = async (language) => {
  const existing = await CategoriesDB.getAllCategories(true);
  if (existing.length === 0) await CategoriesDB.initializeDefaultCategories(language);
};

/**
 * Opens new books, unless there are some already.
 *
 * @param {string} language Names the categories, for good: they are stored as text.
 * @param {string} mode One of START_MODE.
 * @param {(db: Object) => Promise<void>} fill Creates the accounts and what is in them. It
 *   runs in the transaction, so it must not start one of its own.
 */
const openBooks = (language, mode, fill) => executeTransaction(async (db) => {
  if (!await hasOwnBooks()) {
    // Whatever is here is the untouched seed.
    await db.runAsync('DELETE FROM accounts WHERE deleted_at IS NULL');
    await createCategories(language);
    await fill(db);
    await setJsonPreference(PREF_KEYS.GETTING_STARTED, { mode });
  }
  await setPreference(PREF_KEYS.LANGUAGE, language);
});

/**
 * Starts with what the user has.
 *
 * @param {Object} start
 * @param {string} start.language
 * @param {string} start.currency
 * @param {{name: string, balance: string}[]} start.accounts Balances as they are now.
 * @param {{amount: string, categoryId: string}|null} [start.purchase] Recorded in the
 *   tour. It is already missing from the balances, so the account it was paid from is
 *   opened with that much more, and ends at the figure the user gave.
 */
export const startWithOwnMoney = ({ language, currency, accounts, purchase = null }) => (
  openBooks(language, START_MODE.own, async (db) => {
    // The card, unless only the cash is filled in.
    const payer = Math.max(accounts.findIndex(({ balance }) => !Currency.isZero(balance)), 0);
    const created = [];
    for (const [index, { name, balance }] of accounts.entries()) {
      const opening = purchase && index === payer ? Currency.add(balance, purchase.amount) : balance;
      created.push(await AccountsDB.createAccount({
        name, currency, balance: Currency.formatAmount(opening, currency),
      }));
    }
    if (!purchase) return;
    await OperationsDB.createOperationInTx(db, {
      type: 'expense',
      amount: Currency.formatAmount(purchase.amount, currency),
      accountId: created[payer].id,
      categoryId: purchase.categoryId,
      date: todayLocalDate(),
    });
  })
);

/**
 * Starts with the sample accounts and operations, to look around in.
 *
 * @param {{language: string}} start
 */
export const startWithSampleData = ({ language }) => (
  openBooks(language, START_MODE.sample, async (db) => {
    for (const account of defaultAccounts) await AccountsDB.createAccount(account);
    await OperationsDB.initializeDefaultOperationsInTx(db);
  })
);
