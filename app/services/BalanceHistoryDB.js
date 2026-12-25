/**
 * Balance History Database Service
 *
 * Manages daily balance snapshots for accounts
 * - Snapshots previous day balances on app open
 * - Calculates historical balances from operations
 * - Populates current month history during migration
 */

import { queryAll, executeTransaction } from './db';
import * as AccountsDB from './AccountsDB';
import * as Currency from './currency';
import { formatLocalDate as formatDate } from '../utils/dateUtils';

/**
 * Format Date object to YYYY-MM-DD string using local timezone.
 * Kept under its historical name for the modules that already import it from
 * here; the definition lives in `app/utils/dateUtils.js` so the whole app shares
 * one notion of "today".
 */
export { formatDate };

/**
 * Undo one operation's effect on an account's balance (walking the ledger
 * backwards). Ids are compared as strings: the column is an integer, but a
 * caller may hold the id as a string, and a strict compare then reversed
 * nothing at all. A transfer to the account itself is undone on both sides.
 *
 * @param {string} balance - balance after the operation
 * @param {Object} op - operation row (snake_case columns)
 * @param {number|string} accountId
 * @returns {string} balance before the operation
 */
const reverseOperation = (balance, op, accountId) => {
  const target = String(accountId);
  const isSource = String(op.account_id) === target;
  const isDestination = op.to_account_id != null && String(op.to_account_id) === target;
  let result = balance;
  if (op.type === 'expense' && isSource) {
    result = Currency.add(result, op.amount);
  } else if (op.type === 'income' && isSource) {
    result = Currency.subtract(result, op.amount);
  } else if (op.type === 'transfer') {
    if (isSource) result = Currency.add(result, op.amount);
    if (isDestination) result = Currency.subtract(result, op.destination_amount || op.amount);
  }
  return result;
};

/**
 * Calculate account balance at end of specific date
 * Works backwards from current balance by reversing operations
 *
 * @param {number} accountId
 * @param {string} targetDate - YYYY-MM-DD format
 * @param {Object} db - Optional database instance (for use within transactions)
 * @returns {Promise<string>} Balance as string
 */
const calculateBalanceOnDate = async (accountId, targetDate, db = null) => {
  try {
    // Get current balance
    let account;
    if (db) {
      // Use provided db instance (within transaction)
      const result = await db.getAllAsync(
        'SELECT * FROM accounts WHERE id = ? LIMIT 1',
        [accountId],
      );
      account = result && result.length > 0 ? result[0] : null;
    } else {
      // Use external function (outside transaction)
      account = await AccountsDB.getAccountById(accountId);
    }

    if (!account) return '0';

    let currentBalance = account.balance;

    // Get all operations after target date (these need to be reversed)
    let operations;
    if (db) {
      // Use provided db instance (within transaction)
      operations = await db.getAllAsync(
        `SELECT * FROM operations
         WHERE (account_id = ? OR to_account_id = ?)
           AND date(date) > date(?)
         ORDER BY date DESC, created_at DESC`,
        [accountId, accountId, targetDate],
      );
    } else {
      // Use external function (outside transaction)
      operations = await queryAll(
        `SELECT * FROM operations
         WHERE (account_id = ? OR to_account_id = ?)
           AND date(date) > date(?)
         ORDER BY date DESC, created_at DESC`,
        [accountId, accountId, targetDate],
      );
    }

    // Reverse each operation to get balance on target date.
    for (const op of operations) {
      currentBalance = reverseOperation(currentBalance, op, accountId);
    }

    return currentBalance;
  } catch (error) {
    console.error('Failed to calculate balance on date:', error);
    throw error;
  }
};

/**
 * Snapshot previous day's balances for all accounts
 * DISABLED: This functionality has been removed
 *
 * @returns {Promise<void>}
 */
export const snapshotPreviousDayBalances = async () => {
  // Functionality removed - no-op
  return;
};

/**
 * Populate current month's balance history
 * Works backwards from today to beginning of month
 * 
 * NOTE: This is now handled by migration 0003's post-migration handler.
 * This function remains for manual re-population if needed.
 *
 * @param {Object} providedDb - Optional database instance (for use within existing transaction)
 * @returns {Promise<void>}
 */
export const populateCurrentMonthHistory = async (providedDb = null) => {
  try {
    // Get first day of current month
    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const firstDayStr = formatDate(firstDayOfMonth);
    const todayStr = formatDate(now);

    // Define the population logic
    const populateLogic = async (db) => {
      // Get all live accounts (soft-deleted ones must not get new history rows —
      // their operations were reassigned, so reconstructed balances are meaningless)
      const accounts = await db.getAllAsync('SELECT * FROM accounts WHERE deleted_at IS NULL ORDER BY display_order ASC, created_at DESC');

      for (const account of accounts) {
        // Get account creation date
        const accountCreatedDate = account.created_at ? new Date(account.created_at) : firstDayOfMonth;
        const startDate = accountCreatedDate > firstDayOfMonth ? formatDate(accountCreatedDate) : firstDayStr;

        // Build list of dates to snapshot (working backwards from today)
        const datesToSnapshot = [];
        const currentDate = new Date(now);

        while (currentDate >= firstDayOfMonth && currentDate >= accountCreatedDate) {
          const dateStr = formatDate(currentDate);
          if (dateStr < todayStr) { // Don't snapshot today
            datesToSnapshot.push(dateStr);
          }
          currentDate.setDate(currentDate.getDate() - 1);
        }

        // Calculate balance for each date and create snapshots
        let lastSnapshotBalance = null;

        for (const targetDate of datesToSnapshot) {
          // Calculate balance on this date (pass db instance)
          const balanceOnDate = await calculateBalanceOnDate(account.id, targetDate, db);

          // Only create snapshot if balance changed
          if (lastSnapshotBalance === null || lastSnapshotBalance !== balanceOnDate) {
            await db.runAsync(
              'INSERT OR IGNORE INTO accounts_balance_history (account_id, date, balance, created_at) VALUES (?, ?, ?, ?)',
              [account.id, targetDate, balanceOnDate, new Date().toISOString()],
            );
            lastSnapshotBalance = balanceOnDate;
          }
        }
      }
    };

    // If a database instance is provided, use it directly (already outside a transaction context)
    if (providedDb) {
      await populateLogic(providedDb);
    } else {
      // Otherwise, create our own transaction
      await executeTransaction(populateLogic);
    }

    console.log('Current month balance history populated successfully');
  } catch (error) {
    // Gracefully handle transaction errors - can happen during concurrent operations
    if (error.message && (
      error.message.includes('transaction within a transaction') ||
      error.message.includes('cannot rollback') ||
      error.message.includes('no transaction is active')
    )) {
      console.warn('Skipping balance history population - transaction conflict detected');
      return;
    }
    console.error('Failed to populate current month history:', error);
    // Don't throw from migration context - allow app to continue
    if (providedDb) {
      console.warn('Population failed during migration, but continuing...');
      return;
    }
    throw error;
  }
};

/**
 * Get balance history for an account within date range
 *
 * @param {number} accountId
 * @param {string} startDate - YYYY-MM-DD format
 * @param {string} endDate - YYYY-MM-DD format
 * @returns {Promise<Array>} Array of {date, balance, created_at}
 */
export const getBalanceHistory = async (accountId, startDate, endDate) => {
  try {
    const results = await queryAll(
      `SELECT date, balance, created_at
       FROM accounts_balance_history
       WHERE account_id = ?
         AND date(date) >= date(?) -- date() normalises non-ISO formats from CSV import (#773)
         AND date(date) <= date(?)
       ORDER BY date ASC`,
      [accountId, startDate, endDate],
    );
    console.log(`[BH] getBalanceHistory(accountId=${JSON.stringify(accountId)}, ${startDate}, ${endDate}) → ${(results || []).length} rows`);
    return results || [];
  } catch (error) {
    console.error('Failed to get balance history:', error);
    throw error;
  }
};

/**
 * Get balance history for several accounts at once, bucketed by account.
 *
 * The net-worth line needs every account's snapshots for the same window; asking
 * per account costs one query each, and the 12-month comparison window makes that
 * the heaviest read on the Graphs screen. One `IN` query answers for all of them.
 *
 * Account ids come back from SQLite as the column's own integer type, so the map
 * is keyed by their string form — callers hold ids that may be either.
 *
 * @param {Array<number|string>} accountIds
 * @param {string} startDate - YYYY-MM-DD format
 * @param {string} endDate - YYYY-MM-DD format
 * @returns {Promise<Map<string, Array<{date: string, balance: string}>>>} one entry
 *   per requested account (empty array when it has no rows), ascending by date
 */
export const getBalanceHistoryForAccounts = async (accountIds, startDate, endDate) => {
  const ids = [...new Set((accountIds || []).filter(id => id !== null && id !== undefined))];
  const byAccount = new Map(ids.map(id => [String(id), []]));
  if (ids.length === 0) return byAccount;

  try {
    const placeholders = ids.map(() => '?').join(', ');
    const results = await queryAll(
      `SELECT account_id, date, balance
       FROM accounts_balance_history
       WHERE account_id IN (${placeholders})
         AND date(date) >= date(?) -- date() normalises non-ISO formats from CSV import (#773)
         AND date(date) <= date(?)
       ORDER BY date ASC`,
      [...ids, startDate, endDate],
    );
    (results || []).forEach((row) => {
      const key = String(row.account_id);
      if (!byAccount.has(key)) byAccount.set(key, []);
      byAccount.get(key).push({ date: row.date, balance: row.balance });
    });
    return byAccount;
  } catch (error) {
    console.error('Failed to get balance history for accounts:', error);
    throw error;
  }
};

/**
 * Each account's most recent balance snapshot on or before a date — the batched
 * counterpart of {@link getAccountBalanceOnOrBeforeDate}, with the same
 * carried-forward semantics and the same null for "no snapshot at all".
 *
 * @param {Array<number|string>} accountIds
 * @param {string} date - YYYY-MM-DD format
 * @returns {Promise<Map<string, string|null>>} account id (as string) → balance
 */
export const getAccountBalancesOnOrBeforeDate = async (accountIds, date) => {
  const ids = [...new Set((accountIds || []).filter(id => id !== null && id !== undefined))];
  const byAccount = new Map(ids.map(id => [String(id), null]));
  if (ids.length === 0) return byAccount;

  try {
    const placeholders = ids.map(() => '?').join(', ');
    // Each account's latest calendar day is found once, in the grouped subquery. A
    // correlated MAX here ran again for every snapshot, and with a few years of
    // them took seconds, holding up every other query on the connection.
    // A day carrying both a plain and a timestamped row (a CSV import over a live
    // snapshot, #773) matches twice; the first row wins, as LIMIT 1 does in the
    // single-account query.
    const results = await queryAll(
      `SELECT h.account_id, h.balance
       FROM (
         SELECT account_id, MAX(date(date)) AS day
         FROM accounts_balance_history
         WHERE account_id IN (${placeholders})
           AND date(date) <= date(?)
         GROUP BY account_id
       ) latest
       JOIN accounts_balance_history h
         ON h.account_id = latest.account_id AND date(h.date) = latest.day
       ORDER BY h.date ASC`,
      [...ids, date],
    );
    (results || []).forEach((row) => {
      const key = String(row.account_id);
      if (byAccount.get(key) === null) byAccount.set(key, row.balance);
    });
    return byAccount;
  } catch (error) {
    console.error('Failed to get account balances on or before date:', error);
    throw error;
  }
};

/**
 * Get all accounts' balances on a specific date
 *
 * @param {string} date - YYYY-MM-DD format
 * @returns {Promise<Array>} Array of {account_id, name, currency, balance}
 */
export const getAllAccountsBalanceOnDate = async (date) => {
  try {
    const results = await queryAll(
      `SELECT abh.account_id, a.name, a.currency, abh.balance
       FROM accounts_balance_history abh
       JOIN accounts a ON abh.account_id = a.id
       WHERE abh.date = ?
       ORDER BY a.display_order ASC`,
      [date],
    );
    return results || [];
  } catch (error) {
    console.error('Failed to get all accounts balance on date:', error);
    throw error;
  }
};

/**
 * Get account balance on a specific date
 * Returns null if no snapshot exists for that date
 *
 * @param {number} accountId
 * @param {string} date - YYYY-MM-DD format
 * @returns {Promise<string|null>} Balance as string, or null
 */
export const getAccountBalanceOnDate = async (accountId, date) => {
  try {
    const result = await queryAll(
      `SELECT balance
       FROM accounts_balance_history
       WHERE account_id = ? AND date = ?
       LIMIT 1`,
      [accountId, date],
    );
    return result && result.length > 0 ? result[0].balance : null;
  } catch (error) {
    console.error('Failed to get account balance on date:', error);
    throw error;
  }
};

/**
 * Get an account's most recent balance snapshot on or before a date.
 *
 * Unlike getAccountBalanceOnDate (which requires an exact-date row), this carries
 * the last known balance forward when the requested day itself has no snapshot —
 * mirroring how the chart forward-fills, and keeping this anchor consistent with the
 * (same-snapshot-sourced) actual line. Used to anchor the burndown line's start
 * ("balance at end of the first day") so a sparse snapshot history doesn't leave it
 * undefined.
 *
 * Caveat: when no row exists exactly on `date` the carried-forward value predates
 * any activity dated on `date` itself. For the burndown anchor that only matters for
 * back-dated / import-dated day-1 operations (a real-time op always writes its own
 * day's snapshot); the caller accepts that approximation.
 *
 * @param {number} accountId
 * @param {string} date - YYYY-MM-DD format
 * @returns {Promise<string|null>} Balance as string, or null if no snapshot on/before the date
 */
export const getAccountBalanceOnOrBeforeDate = async (accountId, date) => {
  try {
    // ORDER BY date(date), not the raw column: the WHERE clause already normalises
    // with date(), and since LIMIT 1 makes the ordering pick the single result, a
    // raw-text sort could otherwise return a same-day timestamped import row ahead
    // of the true latest calendar-day snapshot (#773).
    const result = await queryAll(
      `SELECT balance
       FROM accounts_balance_history
       WHERE account_id = ?
         AND date(date) <= date(?) -- date() normalises non-ISO formats from CSV import (#773)
       ORDER BY date(date) DESC
       LIMIT 1`,
      [accountId, date],
    );
    return result && result.length > 0 ? result[0].balance : null;
  } catch (error) {
    console.error('Failed to get account balance on or before date:', error);
    throw error;
  }
};

/**
 * Get most recent snapshot date for an account
 *
 * @param {number} accountId
 * @returns {Promise<string|null>} Date in YYYY-MM-DD format, or null
 */
export const getLastSnapshotDate = async (accountId) => {
  try {
    const result = await queryAll(
      `SELECT date
       FROM accounts_balance_history
       WHERE account_id = ?
       ORDER BY date DESC
       LIMIT 1`,
      [accountId],
    );
    return result && result.length > 0 ? result[0].date : null;
  } catch (error) {
    console.error('Failed to get last snapshot date:', error);
    throw error;
  }
};

/**
 * Update or insert balance for a specific account and date
 *
 * @param {number} accountId
 * @param {string} date - YYYY-MM-DD format
 * @param {string} balance - Balance as string
 * @returns {Promise<void>}
 */
export const upsertBalanceHistory = async (accountId, date, balance) => {
  try {
    await executeTransaction(async (db) => {
      const now = new Date().toISOString();

      // Use INSERT OR REPLACE to update or insert
      await db.runAsync(
        `INSERT OR REPLACE INTO accounts_balance_history (account_id, date, balance, created_at)
         VALUES (?, ?, ?, ?)`,
        [accountId, date, balance, now],
      );
    });
  } catch (error) {
    console.error('Failed to upsert balance history:', error);
    throw error;
  }
};

/**
 * Delete balance history entry for a specific account and date
 *
 * @param {number} accountId
 * @param {string} date - YYYY-MM-DD format
 * @returns {Promise<void>}
 */
export const deleteBalanceHistory = async (accountId, date) => {
  try {
    await executeTransaction(async (db) => {
      await db.runAsync(
        `DELETE FROM accounts_balance_history
         WHERE account_id = ? AND date = ?`,
        [accountId, date],
      );
    });
  } catch (error) {
    console.error('Failed to delete balance history:', error);
    throw error;
  }
};

/**
 * Update or insert today's balance for an account
 * Called automatically on any balance change
 *
 * @param {number} accountId - Account ID
 * @param {string} balance - Current balance as string
 * @param {Object} db - Optional database instance (for use within transactions)
 * @returns {Promise<void>}
 */
export const updateTodayBalance = async (accountId, balance, db = null) => {
  try {
    const today = formatDate(new Date());
    const now = new Date().toISOString();

    const upsertLogic = async (dbInstance) => {
      // Ensure accountId is a number (schema requires integer)
      const numericAccountId = Number(accountId);
      await dbInstance.runAsync(
        `INSERT OR REPLACE INTO accounts_balance_history (account_id, date, balance, created_at)
         VALUES (?, ?, ?, ?)`,
        [numericAccountId, today, balance, now],
      );
    };

    if (db) {
      // Use provided db instance (within transaction)
      await upsertLogic(db);
    } else {
      // Create our own transaction
      await executeTransaction(upsertLogic);
    }
  } catch (error) {
    console.error('Failed to update today balance:', error);
    if (db) {
      // Re-throw inside a caller-supplied transaction so it rolls back atomically
      throw error;
    }
    // Swallow when called standalone — history is supplementary data
  }
};

/**
 * Carry balance changes into the past snapshots they belong to.
 *
 * Snapshots were only ever written under today's date, so an operation entered
 * or edited for an earlier day never reached the rows the chart draws that day
 * from: rent booked on the 25th for the 3rd showed its drop on the 25th, and
 * the "previous month" and yearly comparison lines kept the wrong month for
 * good. Each movement is one operation's effect on one account, dated with the
 * operation. Every snapshot of that account from the operation's day up to
 * yesterday moves by the delta (today's row is written by updateTodayBalance
 * from the live balance), and the operation's day gets a snapshot of its own
 * when it has none, so the change shows on the day it happened.
 *
 * Per operation rather than per net account change: moving an operation from
 * the 3rd to the 10th leaves the balance alone but shifts the days in between.
 *
 * Must run inside the caller's transaction, after the account balances have
 * been updated (the new day's snapshot is read back from the ledger).
 *
 * @param {Object} db - Transaction-scoped database instance
 * @param {Array<{ accountId: number|string, date: string, delta: string }>} movements
 * @returns {Promise<void>}
 */
export const applyPastBalanceChanges = async (db, movements) => {
  const today = formatDate(new Date());

  // Net the movements per (account, day) first: an edit that reverses and
  // re-applies the same amount on the same day (a label or category change)
  // must not rewrite every snapshot twice, and nets to nothing at all.
  const netByAccountDay = new Map(); // "accountId|day" -> { accountId, day, delta }
  for (const { accountId, date, delta } of movements || []) {
    if (accountId == null || !date || delta == null) continue;
    const day = String(date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= today) continue;
    const numericAccountId = Number(accountId);
    const key = `${numericAccountId}|${day}`;
    const current = netByAccountDay.get(key);
    netByAccountDay.set(key, {
      accountId: numericAccountId,
      day,
      delta: current ? Currency.add(current.delta, delta) : String(delta),
    });
  }

  const daysToAnchor = new Map(); // "accountId|day" -> { accountId, day }
  for (const [key, { accountId: numericAccountId, day, delta }] of netByAccountDay) {
    if (Currency.isZero(delta)) continue;

    const rows = await db.getAllAsync(
      `SELECT id, balance FROM accounts_balance_history
        WHERE account_id = ? AND date(date) >= date(?) AND date(date) < date(?)`,
      [numericAccountId, day, today],
    );
    for (const row of rows || []) {
      await db.runAsync(
        'UPDATE accounts_balance_history SET balance = ? WHERE id = ?',
        [Currency.add(row.balance, delta), row.id],
      );
    }
    daysToAnchor.set(key, { accountId: numericAccountId, day });
  }

  const now = new Date().toISOString();
  for (const { accountId, day } of daysToAnchor.values()) {
    // An operation's old account may be gone (the history rows went with it).
    const account = await db.getFirstAsync('SELECT id FROM accounts WHERE id = ?', [accountId]);
    if (!account) continue;
    const existing = await db.getFirstAsync(
      'SELECT id FROM accounts_balance_history WHERE account_id = ? AND date(date) = date(?) LIMIT 1',
      [accountId, day],
    );
    if (existing) continue;
    const balance = await calculateBalanceOnDate(accountId, day, db);
    await db.runAsync(
      'INSERT OR IGNORE INTO accounts_balance_history (account_id, date, balance, created_at) VALUES (?, ?, ?, ?)',
      [accountId, day, balance, now],
    );
  }
};

/**
 * End-of-day balances of one account on each of `daysAscending`, from one
 * ledger walk: the current balance with every later operation undone.
 *
 * @param {Object} db - Transaction-scoped database instance
 * @param {number} accountId
 * @param {string[]} daysAscending - `YYYY-MM-DD`, ascending, at least one
 * @returns {Promise<Map<string, string>>} day -> balance
 */
const balanceSeriesOnDays = async (db, accountId, daysAscending) => {
  const account = await db.getFirstAsync('SELECT balance FROM accounts WHERE id = ?', [accountId]);
  let running = account ? String(account.balance) : '0';
  const operations = (await db.getAllAsync(
    `SELECT type, amount, account_id, to_account_id, destination_amount, date FROM operations
      WHERE (account_id = ? OR to_account_id = ?) AND date(date) > date(?)
      ORDER BY date DESC, created_at DESC`,
    [accountId, accountId, daysAscending[0]],
  )) || [];
  const series = new Map();
  let next = 0;
  for (const day of [...daysAscending].reverse()) {
    while (next < operations.length && String(operations[next].date).slice(0, 10) > day) {
      running = reverseOperation(running, operations[next], accountId);
      next += 1;
    }
    series.set(day, running);
  }
  return series;
};

/**
 * Fold one account's balance history into another's, for the account merge
 * that delete-with-transfer performs.
 *
 * The destination takes the deleted account's operations and balance, so its
 * past snapshots must read the two accounts' combined balance as well —
 * otherwise the chart showed a cliff on the day of the merge, and every past
 * day's snapshot disagreed with the ledger the app now walks for that day.
 * Each day either account had a snapshot for gets the sum of both balances on
 * that day (transfers between the two cancel out in the sum); the deleted
 * account's rows are removed. Today's row is left to updateTodayBalance.
 *
 * Runs BEFORE the operations are moved, so both series come from the ledger as
 * it was.
 *
 * @param {Object} db - Transaction-scoped database instance
 * @param {number|string} fromAccountId - the account being deleted
 * @param {number|string} toAccountId - the account taking it over
 * @returns {Promise<void>}
 */
export const mergeBalanceHistoryInto = async (db, fromAccountId, toAccountId) => {
  const from = Number(fromAccountId);
  const to = Number(toAccountId);
  const today = formatDate(new Date());
  const days = new Set();
  for (const accountId of [from, to]) {
    const rows = await db.getAllAsync(
      'SELECT date FROM accounts_balance_history WHERE account_id = ? AND date(date) < date(?)',
      [accountId, today],
    );
    for (const row of rows || []) {
      const day = String(row.date).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) days.add(day);
    }
  }

  if (days.size > 0) {
    const daysAscending = [...days].sort();
    const fromSeries = await balanceSeriesOnDays(db, from, daysAscending);
    const toSeries = await balanceSeriesOnDays(db, to, daysAscending);
    const now = new Date().toISOString();
    for (const day of daysAscending) {
      const merged = Currency.add(toSeries.get(day), fromSeries.get(day));
      const updated = await db.runAsync(
        'UPDATE accounts_balance_history SET balance = ? WHERE account_id = ? AND date(date) = date(?)',
        [merged, to, day],
      );
      if (!updated || updated.changes === 0) {
        await db.runAsync(
          'INSERT INTO accounts_balance_history (account_id, date, balance, created_at) VALUES (?, ?, ?, ?)',
          [to, day, merged, now],
        );
      }
    }
  }

  await db.runAsync('DELETE FROM accounts_balance_history WHERE account_id = ?', [from]);
};
