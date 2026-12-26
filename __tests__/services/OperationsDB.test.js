/**
 * Tests for OperationsDB Service - Database operations for financial transactions
 * These tests ensure CRUD operations, balance updates, queries, and data integrity work correctly
 */

import * as OperationsDB from '../../app/services/OperationsDB';
import * as Currency from '../../app/services/currency';
import { executeQuery, queryAll, queryFirst, executeTransaction, isSearchNormAvailable } from '../../app/services/db';

// Mock dependencies
jest.mock('../../app/services/db');
jest.mock('../../app/services/currency');
jest.mock('../../app/services/AccountsDB');
jest.mock('../../app/defaults/defaultOperations');
// The past-snapshot backfill has its own tests (BalanceHistoryDB.test.js); here
// only the movements OperationsDB hands it are checked, so the DB call counts
// these tests pin stay about the operation itself.
jest.mock('../../app/services/BalanceHistoryDB', () => ({
  ...jest.requireActual('../../app/services/BalanceHistoryDB'),
  applyPastBalanceChanges: jest.fn(() => Promise.resolve()),
}));
import { applyPastBalanceChanges } from '../../app/services/BalanceHistoryDB';

import * as AccountsDB from '../../app/services/AccountsDB';
import getDefaultOperations from '../../app/defaults/defaultOperations';

describe('OperationsDB Service', () => {
  let mockDb;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock database object for transactions
    mockDb = {
      runAsync: jest.fn().mockResolvedValue({ changes: 1, lastInsertRowId: 1 }),
      getFirstAsync: jest.fn(),
      getAllAsync: jest.fn(),
    };

    // Default mock implementations
    executeQuery.mockResolvedValue(undefined);
    queryAll.mockResolvedValue([]);
    queryFirst.mockResolvedValue(null);
    executeTransaction.mockImplementation(async (callback) => {
      return await callback(mockDb);
    });

    // Currency mock defaults
    Currency.add.mockImplementation((a, b) => String(parseFloat(a) + parseFloat(b)));
    Currency.subtract.mockImplementation((a, b) => String(parseFloat(a) - parseFloat(b)));
    Currency.isZero.mockImplementation((a) => parseFloat(a) === 0);
    Currency.convertAmount.mockImplementation((amount, _from, _to, rate) =>
      String(parseFloat(amount) * parseFloat(rate)),
    );

    // SEARCH_NORM is available in tests so search SQL uses SEARCH_NORM(...)
    isSearchNormAvailable.mockReturnValue(true);
  });

  describe('Query Operations', () => {
    it('gets all operations ordered by date DESC', async () => {
      const mockOperations = [
        {
          id: 1,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          category_id: 'cat1',
          to_account_id: null,
          date: '2025-12-05',
          description: 'Test',
          created_at: '2025-12-05T10:00:00Z',
        },
      ];
      queryAll.mockResolvedValue(mockOperations);

      const result = await OperationsDB.getAllOperations();

      expect(queryAll).toHaveBeenCalledWith(
        'SELECT * FROM operations ORDER BY date DESC, created_at DESC',
      );
      expect(result).toHaveLength(1);
      expect(result[0].accountId).toBe('acc1'); // Mapped to camelCase
      expect(result[0].categoryId).toBe('cat1');
    });

    it('handles empty operations list', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getAllOperations();

      expect(result).toEqual([]);
    });

    it('gets operation by ID', async () => {
      const mockOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
      };
      queryFirst.mockResolvedValue(mockOperation);

      const result = await OperationsDB.getOperationById(1);

      expect(queryFirst).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE id = ?',
        [1],
      );
      expect(result.accountId).toBe('acc1');
    });

    it('returns null for non-existent operation', async () => {
      queryFirst.mockResolvedValue(null);

      const result = await OperationsDB.getOperationById('non-existent');

      expect(result).toBeNull();
    });

    it('gets operations by account', async () => {
      const mockOperations = [
        { id: 1, account_id: 'acc1', to_account_id: null },
        { id: 2, account_id: 'acc2', to_account_id: 'acc1' },
      ];
      queryAll.mockResolvedValue(mockOperations);

      await OperationsDB.getOperationsByAccount('acc1');

      expect(queryAll).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE account_id = ? OR to_account_id = ? ORDER BY date DESC, created_at DESC',
        ['acc1', 'acc1'],
      );
    });

    it('gets operations by category', async () => {
      await OperationsDB.getOperationsByCategory('cat1');

      expect(queryAll).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE category_id = ? ORDER BY date DESC, created_at DESC',
        ['cat1'],
      );
    });

    it('gets operations by date range', async () => {
      await OperationsDB.getOperationsByDateRange('2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE date >= ? AND date <= ? ORDER BY date DESC, created_at DESC',
        ['2025-12-01', '2025-12-31'],
      );
    });

    it('gets operations by type', async () => {
      await OperationsDB.getOperationsByType('expense');

      expect(queryAll).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE type = ? ORDER BY date DESC, created_at DESC',
        ['expense'],
      );
    });
  });

  describe('Operation row columns', () => {
    // The location feature is gone; the columns stay only as migration 0009's
    // marker. A row still carrying a value must not resurface it.
    it('does not expose the legacy latitude/longitude columns on read', async () => {
      queryFirst.mockResolvedValue({
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
        latitude: '40.5',
        longitude: '44.5',
      });

      const result = await OperationsDB.getOperationById(1);
      expect(result).not.toHaveProperty('latitude');
      expect(result).not.toHaveProperty('longitude');
    });

    it('maps exclude_from_avg to an excludeFromAvg boolean on read', async () => {
      queryFirst.mockResolvedValue({
        id: 3,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
        exclude_from_avg: 1,
      });
      const flagged = await OperationsDB.getOperationById(3);
      expect(flagged.excludeFromAvg).toBe(true);

      queryFirst.mockResolvedValue({
        id: 4,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
        exclude_from_avg: 0,
      });
      const notFlagged = await OperationsDB.getOperationById(4);
      expect(notFlagged.excludeFromAvg).toBe(false);
    });

    it('maps a missing exclude_from_avg column to false (legacy rows)', async () => {
      queryFirst.mockResolvedValue({
        id: 5,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
      });
      const result = await OperationsDB.getOperationById(5);
      expect(result.excludeFromAvg).toBe(false);
    });

    it('never writes the legacy location columns on create', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        latitude: '40.5',
        longitude: '44.5',
      });

      const insertCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO operations'),
      );
      expect(insertCall[0]).not.toContain('latitude');
      expect(insertCall[0]).not.toContain('longitude');
      expect(insertCall[1]).not.toContain('40.5');
    });

    it('persists exclude_from_avg = 1 in the INSERT when the operation is flagged', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        excludeFromAvg: true,
      });

      const insertCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO operations'),
      );
      expect(insertCall[0]).toContain('exclude_from_avg');
      // Column list ends with exclude_from_avg, exclude_from_charts → the flag
      // is the second param from the end.
      const params = insertCall[1];
      expect(params[params.length - 2]).toBe(1);
    });

    it('defaults exclude_from_avg to 0 when the flag is not supplied', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      });

      const insertCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO operations'),
      );
      const params = insertCall[1];
      expect(params[params.length - 2]).toBe(0);
    });

    it('maps exclude_from_charts to an excludeFromCharts boolean on read', async () => {
      queryFirst.mockResolvedValue({
        id: 6,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
        exclude_from_charts: 1,
      });
      const hidden = await OperationsDB.getOperationById(6);
      expect(hidden.excludeFromCharts).toBe(true);

      queryFirst.mockResolvedValue({
        id: 7,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        created_at: '2025-12-05T10:00:00Z',
      });
      // Legacy row written before migration 0023 → shown.
      const legacy = await OperationsDB.getOperationById(7);
      expect(legacy.excludeFromCharts).toBe(false);
    });

    it('persists exclude_from_charts = 1 in the INSERT when the operation is hidden', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        excludeFromCharts: true,
      });

      const insertCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO operations'),
      );
      expect(insertCall[0]).toContain('exclude_from_charts');
      // The last param.
      const params = insertCall[1];
      expect(params[params.length - 1]).toBe(1);
    });

    it('ignores latitude/longitude on update', async () => {
      mockDb.getFirstAsync
        .mockResolvedValueOnce({ id: 1, type: 'expense', amount: '100', account_id: 'acc1', date: '2025-12-05' })
        .mockResolvedValue({ balance: '1000' });

      await OperationsDB.updateOperation(1, { description: 'x', latitude: '12.0', longitude: '34.0' });

      const updateCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('UPDATE operations SET'),
      );
      expect(updateCall[0]).not.toContain('latitude');
      expect(updateCall[0]).not.toContain('longitude');
    });
  });

  describe('Create Operation', () => {
    it('creates expense operation and updates account balance', async () => {
      const operation = {
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        description: 'Test expense',
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation(operation);

      // Should insert operation (ID is auto-generated, not passed in)
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO operations'),
        expect.arrayContaining([
          'expense',
          '100',
          'acc1',
          'cat1',
          null, // to_account_id
          '2025-12-05',
          expect.any(String), // created_at
          'Test expense',
        ]),
      );

      // Should update account balance (expense reduces balance)
      expect(mockDb.getFirstAsync).toHaveBeenCalledWith(
        'SELECT balance FROM accounts WHERE id = ?',
        ['acc1'],
      );
      expect(Currency.add).toHaveBeenCalledWith('1000', '-100');
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        'UPDATE accounts SET balance = ?, updated_at = ? WHERE id = ?',
        expect.any(Array),
      );
    });

    it('hands a back-dated operation to the balance-history backfill', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05',
      });

      expect(applyPastBalanceChanges).toHaveBeenCalledWith(mockDb, [
        { accountId: 'acc1', date: '2025-12-05', delta: '-100' },
      ]);
    });

    // A timestamped date fell out of every string date compare and stalled the
    // operations list's load-more (#773): only the calendar day is stored.
    it('stores only the calendar day of a timestamped date', async () => {
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation({
        type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05T09:30:00.000Z',
      });

      const insert = mockDb.runAsync.mock.calls.find(([sql]) => sql.includes('INSERT INTO operations'));
      expect(insert[1]).toContain('2025-12-05');
      expect(insert[1]).not.toContain('2025-12-05T09:30:00.000Z');
    });

    it('creates income operation and updates account balance', async () => {
      const operation = {
        type: 'income',
        amount: '200',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation(operation);

      // Should update account balance (income increases balance)
      expect(Currency.add).toHaveBeenCalledWith('1000', '200');
    });

    it('creates transfer operation and updates both account balances', async () => {
      const operation = {
        id: 3,
        type: 'transfer',
        amount: '300',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ currency: null }) // acc1 currency (same-currency: no conversion)
        .mockResolvedValueOnce({ currency: null }) // acc2 currency
        .mockResolvedValueOnce({ balance: '1000' }) // Source account balance
        .mockResolvedValueOnce({ balance: '500' });  // Destination account balance

      await OperationsDB.createOperation(operation);

      // Should update both accounts
      expect(mockDb.getFirstAsync).toHaveBeenCalledTimes(4);

      // Source account should be reduced
      expect(Currency.add).toHaveBeenCalledWith('1000', '-300');
      // Destination account should be increased
      expect(Currency.add).toHaveBeenCalledWith('500', '300');

      expect(mockDb.runAsync).toHaveBeenCalledTimes(5); // INSERT + 2 UPDATEs + 2 balance history inserts
    });

    it('handles multi-currency transfers with destination_amount', async () => {
      const operation = {
        id: 4,
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        destinationAmount: '370', // Different currency rate
        exchangeRate: '3.7',
        sourceCurrency: 'USD',
        destinationCurrency: 'AMD',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ balance: '1000' })
        .mockResolvedValueOnce({ balance: '50000' });

      await OperationsDB.createOperation(operation);

      // Source: -100 USD
      expect(Currency.add).toHaveBeenCalledWith('1000', '-100');
      // Destination: +370 AMD (using destination_amount)
      expect(Currency.add).toHaveBeenCalledWith('50000', '370');
    });

    it('throws and rolls back when account not found during balance update (#746)', async () => {
      // Regression test for issue #746: operation insert must not succeed when
      // the balance update step fails. Both steps must be atomic — if the account
      // lookup returns null the whole transaction should be aborted via an error,
      // ensuring the operation row is never persisted without a matching balance update.
      const operation = {
        id: 5,
        type: 'expense',
        amount: '100',
        accountId: 'non-existent',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      // Account lookup returns null — simulates a missing/deleted account
      mockDb.getFirstAsync.mockResolvedValue(null);

      // createOperation must reject — the transaction callback throws so the
      // SQLite transaction rolls back and the INSERT is not committed.
      await expect(OperationsDB.createOperation(operation)).rejects.toThrow(
        'Account non-existent not found',
      );
    });

    it('handles object IDs by extracting the id property', async () => {
      // Simulate case where account/category objects are passed instead of just IDs
      const operation = {
        type: 'transfer',
        amount: '100',
        accountId: { id: 1 }, // Object instead of primitive
        toAccountId: { id: 2 }, // Object instead of primitive
        categoryId: { id: 'cat1' }, // Object instead of primitive
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ currency: null }) // acc1 currency (same-currency: no conversion)
        .mockResolvedValueOnce({ currency: null }) // acc2 currency
        .mockResolvedValueOnce({ balance: '1000' })
        .mockResolvedValueOnce({ balance: '500' });

      await OperationsDB.createOperation(operation);

      // Should extract IDs from objects
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO operations'),
        expect.arrayContaining([
          'transfer',
          '100',
          1, // Extracted from { id: 1 }
          'cat1', // Extracted from { id: 'cat1' }
          2, // Extracted from { id: 2 }
          '2025-12-05',
        ]),
      );
    });

    it('uses transaction for atomic operation creation', async () => {
      const operation = {
        id: 6,
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation(operation);

      expect(executeTransaction).toHaveBeenCalled();
    });

    it('rolls back transaction on error', async () => {
      const operation = {
        id: 7,
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      mockDb.runAsync.mockRejectedValue(new Error('Insert failed'));

      await expect(OperationsDB.createOperation(operation)).rejects.toThrow();
    });
  });

  describe('Update Operation', () => {
    it('updates operation and recalculates balance changes', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        amount: '200', // Increased amount
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)     // Get old operation
        .mockResolvedValueOnce(updatedOperation) // Get updated operation
        .mockResolvedValueOnce({ balance: '1000' }); // Get account balance

      await OperationsDB.updateOperation(1, { amount: '200' });

      // Should update the operation
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE operations'),
        ['200', 1],
      );

      // Should recalculate balance: reverse old (-(-100) = +100) + apply new (-200) = -100 net
      expect(Currency.add).toHaveBeenCalled();
    });

    // Past snapshots follow the edit: the old version leaves the days from its
    // date on and the new one joins from its own, even when only the date moved.
    it('hands the old and new versions to the balance-history backfill, each with its own date', async () => {
      const oldOperation = {
        id: 1, type: 'expense', amount: '100', account_id: 'acc1', category_id: 'cat1', date: '2025-12-05',
      };
      const updatedOperation = { ...oldOperation, date: '2025-12-12' };
      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation);

      await OperationsDB.updateOperation(1, { date: '2025-12-12' });

      expect(applyPastBalanceChanges).toHaveBeenCalledWith(mockDb, [
        { accountId: 'acc1', date: '2025-12-05', delta: '100' },
        { accountId: 'acc1', date: '2025-12-12', delta: '-100' },
      ]);
    });

    it('leaves past snapshots alone for an edit that changes neither money nor date', async () => {
      const oldOperation = {
        id: 1, type: 'expense', amount: '100', account_id: 'acc1', category_id: 'cat1', date: '2025-12-05',
      };
      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce({ ...oldOperation, category_id: 'cat2' });

      await OperationsDB.updateOperation(1, { categoryId: 'cat2' });

      expect(applyPastBalanceChanges).not.toHaveBeenCalled();
    });

    it('persists exclude_from_avg when the flag is toggled on', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        exclude_from_avg: 0,
      };
      const updatedOperation = { ...oldOperation, exclude_from_avg: 1 };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)     // Get old operation
        .mockResolvedValueOnce(updatedOperation) // Get updated operation
        .mockResolvedValueOnce({ balance: '1000' }); // Get account balance

      await OperationsDB.updateOperation(1, { excludeFromAvg: true });

      const updateCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('UPDATE operations SET'),
      );
      expect(updateCall[0]).toContain('exclude_from_avg = ?');
      // Only the flag was changed, so params are [1 (flag), 1 (id for WHERE)].
      expect(updateCall[1]).toEqual([1, 1]);
    });

    it('writes exclude_from_avg = 0 when the flag is toggled off', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        exclude_from_avg: 1,
      };
      const updatedOperation = { ...oldOperation, exclude_from_avg: 0 };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation)
        .mockResolvedValueOnce({ balance: '1000' });

      await OperationsDB.updateOperation(1, { excludeFromAvg: false });

      const updateCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('UPDATE operations SET'),
      );
      expect(updateCall[1]).toEqual([0, 1]);
    });

    it('persists exclude_from_charts when the operation is hidden from the charts', async () => {
      // A balance adjustment: its category is a shadow one and the modal is
      // read-only, so the long-press menu writes this single field on its own.
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'shadow-adjustment-expense',
        date: '2025-12-05',
        exclude_from_charts: 0,
      };
      const updatedOperation = { ...oldOperation, exclude_from_charts: 1 };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation)
        .mockResolvedValueOnce({ balance: '1000' });

      await OperationsDB.updateOperation(1, { excludeFromCharts: true });

      const updateCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('UPDATE operations SET'),
      );
      expect(updateCall[0]).toContain('exclude_from_charts = ?');
      // Only the flag changed → params are [1 (flag), 1 (id for WHERE)].
      expect(updateCall[1]).toEqual([1, 1]);
    });

    it('writes exclude_from_charts = 0 when the operation is returned to the charts', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        exclude_from_charts: 1,
      };
      const updatedOperation = { ...oldOperation, exclude_from_charts: 0 };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation)
        .mockResolvedValueOnce({ balance: '1000' });

      await OperationsDB.updateOperation(1, { excludeFromCharts: false });

      const updateCall = mockDb.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('UPDATE operations SET'),
      );
      expect(updateCall[1]).toEqual([0, 1]);
    });

    it('handles account change in update', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        account_id: 'acc2', // Changed account
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation)
        .mockResolvedValueOnce({ balance: '1000' }) // acc1
        .mockResolvedValueOnce({ balance: '500' });  // acc2

      await OperationsDB.updateOperation(1, { accountId: 'acc2' });

      // Should update balances for both old and new accounts
      expect(mockDb.getFirstAsync).toHaveBeenCalledTimes(4);
    });

    it('does not update when no fields provided', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
      };

      mockDb.getFirstAsync.mockResolvedValue(oldOperation);

      await OperationsDB.updateOperation(1, {});

      // Should get old operation but not update anything
      expect(mockDb.getFirstAsync).toHaveBeenCalledTimes(1);
      expect(mockDb.runAsync).not.toHaveBeenCalled();
    });

    it('throws error when operation not found', async () => {
      mockDb.getFirstAsync.mockResolvedValue(null);

      await expect(
        OperationsDB.updateOperation('non-existent', { amount: '200' }),
      ).rejects.toThrow('Operation non-existent not found');
    });

    it('updates all supported fields', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
        description: 'Old',
      };

      const updates = {
        type: 'income',
        amount: '200',
        accountId: 'acc2',
        categoryId: 'cat2',
        date: '2025-12-06',
        description: 'New',
        exchangeRate: '1.5',
        destinationAmount: '300',
        sourceCurrency: 'USD',
        destinationCurrency: 'EUR',
      };

      // The DB row for the updated operation uses snake_case fields.
      // Spread updates (camelCase) over the old row and remap to snake_case.
      const updatedDbRow = {
        ...oldOperation,
        type: updates.type,
        amount: updates.amount,
        account_id: updates.accountId,
        category_id: updates.categoryId,
        date: updates.date,
        description: updates.description,
        exchange_rate: updates.exchangeRate,
        destination_amount: updates.destinationAmount,
        source_currency: updates.sourceCurrency,
        destination_currency: updates.destinationCurrency,
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)    // get old operation
        .mockResolvedValueOnce(updatedDbRow)    // get updated operation (snake_case)
        .mockResolvedValueOnce(null)            // acc1 balance (old-only account, skipped gracefully)
        .mockResolvedValueOnce({ balance: '500' }); // acc2 balance (new operation account)

      await OperationsDB.updateOperation(1, updates);

      // Should update with all fields
      const updateCall = mockDb.runAsync.mock.calls.find(call =>
        call[0].includes('UPDATE operations'),
      );
      expect(updateCall[1]).toContain('income');
      expect(updateCall[1]).toContain('200');
      expect(updateCall[1]).toContain('acc2');
      expect(updateCall[1]).toContain('cat2');
    });

    describe('Regression Tests', () => {
      it('throws and rolls back when the new operation account is deleted mid-transaction (#745)', async () => {
        // Reproduces the bug: an account is deleted between the time an operation
        // is created and when it is edited. The update should abort entirely
        // rather than saving the operation row while skipping balance changes.
        const oldOperation = {
          id: 1,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          category_id: 'cat1',
          date: '2025-12-05',
        };

        const updatedOperation = {
          ...oldOperation,
          amount: '200',
        };

        mockDb.getFirstAsync
          .mockResolvedValueOnce(oldOperation)     // get old operation
          .mockResolvedValueOnce(updatedOperation) // get updated operation
          .mockResolvedValueOnce(null);            // account lookup returns null — deleted mid-tx

        await expect(
          OperationsDB.updateOperation(1, { amount: '200' }),
        ).rejects.toThrow(/Account acc1 not found.*Rolling back/);
      });

      it('throws and rolls back when the transfer destination account is deleted mid-transaction (#745)', async () => {
        // Scenario: user edits the amount of a transfer. The destination account
        // (acc2) was deleted between when the operation was created and now.
        // The update should abort so the operation record and balance stay consistent.
        const oldOperation = {
          id: 2,
          type: 'transfer',
          amount: '500',
          account_id: 'acc1',
          to_account_id: 'acc2',
          date: '2025-12-05',
        };

        const updatedOperation = {
          ...oldOperation,
          amount: '600', // amount changed — net delta on acc2 will be non-zero
        };

        mockDb.getFirstAsync
          .mockResolvedValueOnce(oldOperation)        // get old operation
          .mockResolvedValueOnce(updatedOperation)    // get updated operation
          // calculateBalanceChanges for old transfer (no destination_amount → currency query)
          .mockResolvedValueOnce({ currency: 'USD' }) // old op: acc1 currency
          .mockResolvedValueOnce({ currency: 'USD' }) // old op: acc2 currency (same → no conversion)
          // calculateBalanceChanges for new transfer
          .mockResolvedValueOnce({ currency: 'USD' }) // new op: acc1 currency
          .mockResolvedValueOnce({ currency: 'USD' }) // new op: acc2 currency
          // balance lookups: acc1 has net delta -100 (source sends more), acc2 has +100
          .mockResolvedValueOnce({ balance: '2000' }) // acc1 balance lookup → exists
          .mockResolvedValueOnce(null);               // acc2 balance lookup → deleted, throws

        await expect(
          OperationsDB.updateOperation(2, { amount: '600' }),
        ).rejects.toThrow(/Account acc2 not found.*Rolling back/);
      });

      it('allows update when only the old (now-deleted) account is missing (#745)', async () => {
        // Old operation was on acc1 (now deleted). New operation moves to acc2 (exists).
        // The reversal for acc1 should be skipped gracefully; acc2 update proceeds.
        const oldOperation = {
          id: 3,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          category_id: 'cat1',
          date: '2025-12-05',
        };

        const updatedOperation = {
          ...oldOperation,
          account_id: 'acc2', // moved to a different account
        };

        mockDb.getFirstAsync
          .mockResolvedValueOnce(oldOperation)      // get old operation
          .mockResolvedValueOnce(updatedOperation)  // get updated operation
          .mockResolvedValueOnce(null)              // acc1 balance lookup → deleted, skip
          .mockResolvedValueOnce({ balance: '500' }); // acc2 balance lookup → exists

        // Should not throw — old account missing is tolerated, new account exists
        await expect(
          OperationsDB.updateOperation(3, { accountId: 'acc2' }),
        ).resolves.not.toThrow();

        // acc2 balance should be updated
        expect(Currency.add).toHaveBeenCalledWith('500', expect.any(String));
      });
    });
  });

  describe('Delete Operation', () => {
    it('deletes operation and reverses balance changes', async () => {
      const operation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(operation)
        .mockResolvedValueOnce({ balance: '900' });

      await OperationsDB.deleteOperation(1);

      // Should delete the operation
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        'DELETE FROM operations WHERE id = ?',
        [1],
      );

      // Should reverse balance change (expense was -100, so reverse is +100)
      expect(Currency.add).toHaveBeenCalledWith('900', '100');

      // ...in the snapshots from the operation's own day on as well.
      expect(applyPastBalanceChanges).toHaveBeenCalledWith(mockDb, [
        { accountId: 'acc1', date: '2025-12-05', delta: '100' },
      ]);
    });

    it('reverses transfer balance changes on delete', async () => {
      const operation = {
        id: 1,
        type: 'transfer',
        amount: '300',
        account_id: 'acc1',
        to_account_id: 'acc2',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(operation)
        .mockResolvedValueOnce({ currency: null }) // acc1 currency (same-currency: no conversion)
        .mockResolvedValueOnce({ currency: null }) // acc2 currency
        .mockResolvedValueOnce({ balance: '700' })  // acc1
        .mockResolvedValueOnce({ balance: '800' }); // acc2

      await OperationsDB.deleteOperation(1);

      // Should reverse both account changes
      expect(Currency.add).toHaveBeenCalledWith('700', '300');   // Restore source
      expect(Currency.add).toHaveBeenCalledWith('800', '-300');  // Reverse destination
    });

    it('throws error when operation not found', async () => {
      mockDb.getFirstAsync.mockResolvedValue(null);

      await expect(
        OperationsDB.deleteOperation('non-existent'),
      ).rejects.toThrow('Operation non-existent not found');
    });
  });

  describe('Aggregation Queries', () => {
    it('gets total expenses for account in date range', async () => {
      queryAll.mockResolvedValue([{ amount: '300.25' }, { amount: '200.25' }]);

      const result = await OperationsDB.getTotalExpenses('acc1', '2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining("type = 'expense'"),
        ['acc1', '2025-12-01', '2025-12-31'],
      );
      expect(result).toBe('500.5');
    });

    it('returns 0 string for no expenses', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getTotalExpenses('acc1', '2025-12-01', '2025-12-31');

      expect(result).toBe('0');
    });

    it('excludes operations flagged exclude_from_avg from the total (average/forecast)', async () => {
      queryAll.mockResolvedValue([{ amount: '100' }]);

      await OperationsDB.getTotalExpenses('acc1', '2025-12-01', '2025-12-31');

      // The total feeding the daily average / burndown forecast must filter out
      // user-flagged one-off operations, while remaining scoped to real expenses.
      const sql = queryAll.mock.calls[0][0];
      expect(sql).toContain('exclude_from_avg');
      expect(sql).toContain("type = 'expense'");
    });

    it('gets total income for account in date range', async () => {
      queryAll.mockResolvedValue([{ amount: '1200.00' }]);

      const result = await OperationsDB.getTotalIncome('acc1', '2025-12-01', '2025-12-31');

      expect(result).toBe('1200');
    });

    // Every analytic surface hides the operations a user flagged, or the totals
    // would disagree with each other (donut says X, the trend says Y).
    it.each([
      ['getTotalExpenses', () => OperationsDB.getTotalExpenses('acc1', '2025-12-01', '2025-12-31')],
      ['getMonthlyExpenseTotals', () => OperationsDB.getMonthlyExpenseTotals('acc1', '2025-01-01', '2025-12-31')],
      ['getDailyExpenseTotals', () => OperationsDB.getDailyExpenseTotals('acc1', '2025-12-01', '2025-12-31')],
      ['getTotalIncome', () => OperationsDB.getTotalIncome('acc1', '2025-12-01', '2025-12-31')],
      ['getSpendingByCategoryAndCurrency', () => OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31')],
      ['getIncomeByCategoryAndCurrency', () => OperationsDB.getIncomeByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31')],
      ['getOperationsByCategoryAndCurrency', () => OperationsDB.getOperationsByCategoryAndCurrency('cat1', 'USD', '2025-12-01', '2025-12-31')],
      ['getMonthlySpendingByCategories', () => OperationsDB.getMonthlySpendingByCategories('USD', 2025, ['cat1'])],
      ['getMonthlyTotalsHistoryByCategories', () => OperationsDB.getMonthlyTotalsHistoryByCategories('USD', ['cat1'])],
      ['getEarliestTrendMonth', () => OperationsDB.getEarliestTrendMonth()],
      ['getSpendingByCategory', () => OperationsDB.getSpendingByCategory('2025-12-01', '2025-12-31')],
      ['getIncomeByCategory', () => OperationsDB.getIncomeByCategory('2025-12-01', '2025-12-31')],
    ])('%s filters out operations hidden from the charts', async (_name, run) => {
      queryAll.mockResolvedValue([]);

      await run();

      const sql = queryAll.mock.calls[0][0];
      expect(sql).toContain('exclude_from_charts');
    });

    describe('getTransferTotals', () => {
      it('splits transfers into incoming (destination_amount) and outgoing (amount)', async () => {
        queryAll.mockResolvedValue([
          { account_id: 'acc1', to_account_id: 'acc2', amount: '100', destination_amount: null },  // out 100
          { account_id: 'acc3', to_account_id: 'acc1', amount: '50', destination_amount: '5000' },  // in 5000 (multi-currency)
          { account_id: 'acc3', to_account_id: 'acc1', amount: '25', destination_amount: null },     // in 25 (same currency)
        ]);

        const result = await OperationsDB.getTransferTotals('acc1', '2025-12-02', '2025-12-31');

        expect(queryAll).toHaveBeenCalledWith(
          expect.stringContaining("type = 'transfer'"),
          ['2025-12-02', '2025-12-31', 'acc1', 'acc1'],
        );
        // Incoming credits the destination_amount when present (5000), else amount (25).
        expect(result).toEqual({ incoming: '5025', outgoing: '100' });
      });

      it('counts a self-transfer in both buckets so it nets to zero', async () => {
        queryAll.mockResolvedValue([
          { account_id: 'acc1', to_account_id: 'acc1', amount: '75', destination_amount: null },
        ]);

        const result = await OperationsDB.getTransferTotals('acc1', '2025-12-02', '2025-12-31');

        expect(result).toEqual({ incoming: '75', outgoing: '75' });
      });

      it('returns zero totals when there are no transfers', async () => {
        queryAll.mockResolvedValue([]);

        const result = await OperationsDB.getTransferTotals('acc1', '2025-12-02', '2025-12-31');

        expect(result).toEqual({ incoming: '0', outgoing: '0' });
      });
    });

    it('gets spending by category', async () => {
      const mockResults = [
        { category_id: 'cat1', total: 100.5 },
        { category_id: 'cat2', total: 50.25 },
      ];
      queryAll.mockResolvedValue(mockResults);

      const result = await OperationsDB.getSpendingByCategory('2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        // Aliased since the chart-visibility predicate qualifies its column.
        expect.stringContaining('GROUP BY o.category_id'),
        ['2025-12-01', '2025-12-31'],
      );
      expect(result).toHaveLength(2);
    });

    it('gets income by category', async () => {
      await OperationsDB.getIncomeByCategory('2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining("type = 'income'"),
        ['2025-12-01', '2025-12-31'],
      );
    });

    it('gets spending by category and currency', async () => {
      await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining('JOIN accounts'),
        ['USD', '2025-12-01', '2025-12-31'],
      );
    });

    it('gets income by category and currency', async () => {
      await OperationsDB.getIncomeByCategoryAndCurrency('EUR', '2025-12-01', '2025-12-31');

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining("o.type = 'income'"),
        ['EUR', '2025-12-01', '2025-12-31'],
      );
    });

    describe('Cross-currency conversion (convertAll)', () => {
      // Deterministic conversion: each foreign currency has a fixed rate to USD.
      // A currency missing from the table (XYZ) yields a null rate → its rows are dropped.
      const RATES = { USD: 1, AMD: 0.0025, EUR: 1.1 };
      beforeEach(() => {
        // Default: no offline rate, so conversion defers to the live fetch mock.
        // Individual tests override getExchangeRate to exercise the offline-first path.
        Currency.getExchangeRate.mockReturnValue(null);
        Currency.fetchLiveExchangeRate.mockImplementation(async (from) => ({
          rate: RATES[from] !== undefined ? String(RATES[from]) : null,
          source: 'live',
        }));
        // Real convertAmount formats to the target currency's decimals; mirror that
        // here so float noise (e.g. 50 * 1.1) doesn't leak into the assertions.
        Currency.convertAmount.mockImplementation((amount, _from, _to, rate) =>
          rate ? (parseFloat(amount) * parseFloat(rate)).toFixed(2) : null,
        );
        Currency.compare.mockImplementation((a, b) => {
          const da = parseFloat(a);
          const db = parseFloat(b);
          return da < db ? -1 : da > db ? 1 : 0;
        });
      });

      it('spending: drops the currency filter and groups by category + currency', async () => {
        queryAll.mockResolvedValue([]);
        await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', null, true);

        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).not.toContain('a.currency = ?');
        expect(sql).toContain('GROUP BY o.category_id, a.currency');
        expect(params).toEqual(['2025-12-01', '2025-12-31']);
      });

      it('spending: converts foreign subtotals to the target currency and merges by category', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'cat1', currency: 'USD', total: 100 },
          { category_id: 'cat1', currency: 'AMD', total: 4000 }, // 4000 * 0.0025 = 10
          { category_id: 'cat2', currency: 'EUR', total: 50 },   // 50 * 1.1 = 55
        ]);

        const result = await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', null, true);

        // cat1: 100 (passthrough) + 10 = 110; cat2: 55. Sorted by total DESC.
        expect(result).toEqual([
          { category_id: 'cat1', total: '110' },
          { category_id: 'cat2', total: '55' },
        ]);
      });

      it('spending: drops subtotals whose currency has no rate to the target', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'cat1', currency: 'USD', total: 100 },
          { category_id: 'cat2', currency: 'XYZ', total: 999 }, // no rate → dropped
        ]);

        const result = await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', null, true);

        expect(result).toEqual([{ category_id: 'cat1', total: '100' }]);
      });

      it('spending: keeps the currency filter when an account is specified even if convertAll is set', async () => {
        queryAll.mockResolvedValue([]);
        await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', 'acc1', true);

        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).toContain('a.currency = ?');
        expect(params).toEqual(['USD', '2025-12-01', '2025-12-31', 'acc1']);
      });

      it('income: converts foreign subtotals and drops the currency filter', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'cat1', currency: 'EUR', total: 50 }, // 55
          { category_id: 'cat1', currency: 'USD', total: 20 },
        ]);

        const result = await OperationsDB.getIncomeByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', true);

        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).not.toContain('a.currency = ?');
        expect(sql).toContain('GROUP BY o.category_id, a.currency');
        expect(params).toEqual(['2025-12-01', '2025-12-31']);
        expect(result).toEqual([{ category_id: 'cat1', total: '75' }]);
      });

      it('trend: converts each month total at the current rate and drops the currency filter', async () => {
        queryAll.mockResolvedValue([
          { year_month: '2025-11', amount: 100, currency: 'USD' },
          { year_month: '2025-11', amount: 4000, currency: 'AMD' }, // 10
          { year_month: '2025-12', amount: 50, currency: 'EUR' },   // 55
        ]);

        const result = await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', ['cat1'], true);

        const sql = queryAll.mock.calls[0][0];
        expect(sql).not.toContain('a.currency = ?');
        expect(result).toEqual([
          { yearMonth: '2025-11', total: '110' },
          { yearMonth: '2025-12', total: '55' },
        ]);
      });

      it('spending: uses the offline rate first and skips the live fetch when available', async () => {
        Currency.getExchangeRate.mockImplementation((from) =>
          RATES[from] !== undefined ? String(RATES[from]) : null,
        );
        queryAll.mockResolvedValue([
          { category_id: 'cat1', currency: 'AMD', total: 4000 }, // 4000 * 0.0025 = 10
        ]);

        const result = await OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31', null, true);

        expect(result).toEqual([{ category_id: 'cat1', total: '10' }]);
        expect(Currency.fetchLiveExchangeRate).not.toHaveBeenCalled();
      });

      it('getUnconvertibleCurrencies returns currencies with no offline or live rate', async () => {
        // EUR has an offline rate; XYZ has neither offline nor live; USD is the target.
        Currency.getExchangeRate.mockImplementation((from) => (from === 'EUR' ? '1.1' : null));

        const result = await OperationsDB.getUnconvertibleCurrencies(['USD', 'EUR', 'AMD', 'XYZ'], 'USD');

        expect(result).toEqual(['XYZ']); // AMD resolves via the live mock, EUR offline, USD is target
      });

      describe('computeNetWorthSummary', () => {
        beforeEach(() => {
          // Decimal helpers used only by this function — mirror them with floats;
          // the RATES-based convertAmount above already returns 2dp strings.
          Currency.add.mockImplementation((a, b) => (parseFloat(a) + parseFloat(b)).toString());
          Currency.subtract.mockImplementation((a, b) => (parseFloat(a) - parseFloat(b)).toString());
          queryAll.mockResolvedValue([]);
        });

        it('includes foreign-currency accounts, converted to the display currency', async () => {
          // Seed-data repro: three USD accounts + one EUR account (1.1 → USD).
          const accounts = [
            { id: 'a1', currency: 'USD', balance: '858' },
            { id: 'a2', currency: 'USD', balance: '5100' },
            { id: 'a3', currency: 'USD', balance: '100' },
            { id: 'a4', currency: 'EUR', balance: '100' }, // 100 * 1.1 = 110
          ];

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // 858 + 5100 + 100 + 110 = 6168 — the EUR account is no longer dropped.
          expect(parseFloat(result.total)).toBeCloseTo(6168);
          expect(result.unconvertible).toEqual([]);
        });

        it('measures the change from the operations booked after the date', async () => {
          const accounts = [
            { id: 'usd', currency: 'USD', balance: '1200' },
            { id: 'eur', currency: 'EUR', balance: '0' },
          ];
          queryAll.mockResolvedValue([
            { account_id: 'usd', type: 'income', amount: '200' },
            { account_id: 'eur', type: 'expense', amount: '50' }, // 50 * 1.1 = 55
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // +200 (income) − 55 (converted expense) = 145
          expect(parseFloat(result.change)).toBeCloseTo(145);
          // Exclusive of the comparison day itself: it names a closing balance.
          expect(queryAll).toHaveBeenCalledWith(
            expect.stringContaining('date(date) > date(?)'),
            expect.arrayContaining(['2025-11-18']),
          );
        });

        it('says what each account puts in: its converted balance and its own movement', async () => {
          const accounts = [
            { id: 1, currency: 'USD', balance: '1200' },
            { id: 2, currency: 'EUR', balance: '100' },
            { id: 3, currency: 'USD', balance: '5' },
          ];
          queryAll.mockResolvedValue([
            { account_id: 2, type: 'expense', amount: '50' },
            // In and out again: the account moved, and ended where it was.
            { account_id: 3, type: 'income', amount: '10' },
            { account_id: 3, type: 'expense', amount: '10' },
          ]);

          const { byAccount } = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          expect(parseFloat(byAccount['1'].value)).toBe(1200);
          expect(byAccount['1'].movement).toBeNull();
          expect(parseFloat(byAccount['2'].value)).toBeCloseTo(110);
          // In euros, as the account keeps it.
          expect(parseFloat(byAccount['2'].movement)).toBe(-50);
          expect(byAccount['3'].movement).toBeNull();
        });

        it('counts only the target currency without conversion, and still says how the rest moved', async () => {
          const accounts = [
            { id: 1, currency: 'USD', balance: '1200' },
            { id: 2, currency: 'EUR', balance: '100' },
          ];
          queryAll.mockResolvedValue([
            { account_id: 1, type: 'income', amount: '10' },
            { account_id: 2, type: 'expense', amount: '50' },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18', { convert: false });

          expect(parseFloat(result.total)).toBe(1200);
          expect(parseFloat(result.change)).toBe(10);
          expect(result.unconvertible).toEqual([]);
          expect(result.byAccount['2'].value).toBeNull();
          expect(parseFloat(result.byAccount['2'].movement)).toBe(-50);
        });

        it('nets a same-currency transfer to zero', async () => {
          const accounts = [
            { id: 'a', currency: 'USD', balance: '400' },
            { id: 'b', currency: 'USD', balance: '600' },
          ];
          queryAll.mockResolvedValue([
            { account_id: 'a', to_account_id: 'b', type: 'transfer', amount: '100', destination_amount: null },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // Moving money between the user's own accounts is not a change in what
          // they own, so the two sides must cancel exactly.
          expect(parseFloat(result.change)).toBeCloseTo(0);
        });

        it('keeps the rate residue of a cross-currency transfer', async () => {
          const accounts = [
            { id: 'eur', currency: 'EUR', balance: '0' },
            { id: 'usd', currency: 'USD', balance: '120' },
          ];
          // 100 EUR left the source and 120 USD arrived. At the 1.1 rate the
          // source side is worth 110 USD, so the transfer really did add 10 USD
          // of net worth and the figure must show it.
          queryAll.mockResolvedValue([
            { account_id: 'eur', to_account_id: 'usd', type: 'transfer', amount: '100', destination_amount: '120' },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          expect(parseFloat(result.change)).toBeCloseTo(10);
        });

        // A cross-currency transfer whose destination_amount was lost (old schema,
        // CSV/SQLite import, or the UI bug that wrote NULL) must be re-derived
        // from its own exchange_rate, exactly as calculateBalanceChanges does when
        // it applies the transfer. Crediting the raw source amount would report a
        // movement no balance ever made.
        it('re-derives a legacy transfer credit from its exchange rate', async () => {
          const accounts = [
            { id: 'eur', currency: 'EUR', balance: '0' },
            { id: 'usd', currency: 'USD', balance: '110' },
          ];
          queryAll.mockResolvedValue([
            {
              account_id: 'eur',
              to_account_id: 'usd',
              type: 'transfer',
              amount: '100',
              destination_amount: null,
              exchange_rate: '1.1',
            },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // −100 EUR (= −110 USD at the display rate) + 110 USD credited = 0.
          // Crediting the bare "100" would have read as a 10 USD loss.
          expect(parseFloat(result.change)).toBeCloseTo(0);
        });

        it('drops both sides of a transfer it cannot price', async () => {
          const accounts = [
            { id: 'eur', currency: 'EUR', balance: '0' },
            { id: 'usd', currency: 'USD', balance: '0' },
          ];
          queryAll.mockResolvedValue([
            {
              account_id: 'eur',
              to_account_id: 'usd',
              type: 'transfer',
              amount: '100',
              destination_amount: null,
              exchange_rate: null, // unknowable
            },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // Debiting the source alone would report a 110 USD loss the portfolio
          // never took, so the whole row is skipped.
          expect(parseFloat(result.change)).toBeCloseTo(0);
        });

        it('keeps the total when the movement query fails', async () => {
          const accounts = [{ id: 'a1', currency: 'USD', balance: '500' }];
          queryAll.mockRejectedValue(new Error('database is locked'));

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          // The total is the card's primary figure: a comparison that could not
          // be computed must not take it down with it.
          expect(parseFloat(result.total)).toBeCloseTo(500);
          expect(parseFloat(result.change)).toBeCloseTo(0);
        });

        it('does not scan operations before the accounts have loaded', async () => {
          const result = await OperationsDB.computeNetWorthSummary([], 'USD', '2025-11-18');

          expect(parseFloat(result.total)).toBeCloseTo(0);
          expect(queryAll).not.toHaveBeenCalled();
        });

        // The predicate is doubled so idx_operations_date can seek on the plain
        // string compare while date() still trims the boundary day — including the
        // rows an import leaves a timestamp on (#773).
        it('bounds the scan with an index-seekable compare as well as date()', async () => {
          await OperationsDB.computeNetWorthSummary(
            [{ id: 'a1', currency: 'USD', balance: '1' }], 'USD', '2025-11-18',
          );

          const [sql, params] = queryAll.mock.calls[0];
          expect(sql).toContain('date >= ?');
          expect(sql).toContain('date(date) > date(?)');
          expect(params).toEqual(['2025-11-18', '2025-11-18']);
        });

        it('reports no change for an account with no operations since the date', async () => {
          // A newly added account has nothing to reverse, so its opening balance
          // counts as money that was already there rather than as growth — the
          // snapshot-based reading on the Graphs chart is what jumps here.
          const accounts = [{ id: 'new', currency: 'USD', balance: '338000' }];
          queryAll.mockResolvedValue([
            { account_id: 'other', type: 'income', amount: '999' }, // not in the list
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          expect(parseFloat(result.total)).toBeCloseTo(338000);
          expect(parseFloat(result.change)).toBeCloseTo(0);
        });

        it('skips the movement query entirely without a comparison date', async () => {
          const accounts = [{ id: 'a1', currency: 'USD', balance: '500' }];

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD');

          expect(parseFloat(result.total)).toBeCloseTo(500);
          expect(parseFloat(result.change)).toBeCloseTo(0);
          expect(queryAll).not.toHaveBeenCalled();
        });

        it('excludes accounts whose currency has no rate and reports them', async () => {
          const accounts = [
            { id: 'a1', currency: 'USD', balance: '500' },
            { id: 'a2', currency: 'XYZ', balance: '999' }, // no offline/live rate
          ];
          // The unpriceable account's own movement must drop out with its balance,
          // or the change would describe a portfolio the total does not.
          queryAll.mockResolvedValue([
            { account_id: 'a2', type: 'income', amount: '999' },
          ]);

          const result = await OperationsDB.computeNetWorthSummary(accounts, 'USD', '2025-11-18');

          expect(parseFloat(result.total)).toBeCloseTo(500);
          expect(parseFloat(result.change)).toBeCloseTo(0);
          expect(result.unconvertible).toEqual(['XYZ']);
        });
      });

      it('category operations: converts foreign ops, tags account currency, drops unrateable', async () => {
        queryAll.mockResolvedValue([
          { id: '1', type: 'expense', amount: '100', category_id: 'cat1', date: '2025-12-05', account_currency: 'USD' },
          { id: '2', type: 'expense', amount: '4000', category_id: 'cat1', date: '2025-12-06', account_currency: 'AMD' }, // 4000 * 0.0025 = 10.00
          { id: '3', type: 'expense', amount: '999', category_id: 'cat1', date: '2025-12-07', account_currency: 'XYZ' }, // no rate → dropped
        ]);

        const result = await OperationsDB.getOperationsByCategoryAndCurrency('cat1', 'USD', '2025-12-01', '2025-12-31', 'expense', true);

        const sql = queryAll.mock.calls[0][0];
        expect(sql).not.toContain('a.currency = ?');
        expect(sql).toContain('a.currency as account_currency');
        expect(result).toHaveLength(2);
        expect(result[0]).toMatchObject({ id: '1', amount: '100', accountCurrency: 'USD', convertedAmount: null });
        expect(result[1]).toMatchObject({ id: '2', amount: '4000', accountCurrency: 'AMD', convertedAmount: '10.00' });
      });

      it('category operations: keeps the currency filter and plain shape when convertAll is off', async () => {
        queryAll.mockResolvedValue([
          { id: '1', type: 'expense', amount: '100', category_id: 'cat1', date: '2025-12-05', account_currency: 'USD' },
        ]);

        const result = await OperationsDB.getOperationsByCategoryAndCurrency('cat1', 'USD', '2025-12-01', '2025-12-31', 'expense', false);

        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).toContain('a.currency = ?');
        expect(params).toContain('USD');
        expect(result[0].convertedAmount).toBeUndefined();
        expect(result[0].accountCurrency).toBeUndefined();
      });
    });

    describe('getRecentCategoryUsage', () => {
      it('maps one row per account, category and type', async () => {
        queryAll.mockResolvedValue([
          { account_id: 1, category_id: 'food', type: 'expense', count: 15, last_date: '2026-09-02' },
          { account_id: 2, category_id: 'salary', type: 'income', count: 2, last_date: '2026-09-01' },
        ]);

        const result = await OperationsDB.getRecentCategoryUsage();

        expect(result).toEqual([
          { accountId: 1, categoryId: 'food', type: 'expense', count: 15, lastDate: '2026-09-02' },
          { accountId: 2, categoryId: 'salary', type: 'income', count: 2, lastDate: '2026-09-01' },
        ]);
      });

      it('groups by account so the quick-add form can rank by the account it books from', async () => {
        queryAll.mockResolvedValue([]);
        await OperationsDB.getRecentCategoryUsage();

        const [sql] = queryAll.mock.calls[0];
        expect(sql).toContain('GROUP BY account_id, category_id, type');
        expect(sql).toContain('category_id IS NOT NULL');
        expect(sql).toContain("type IN ('expense', 'income')");
        expect(sql).toContain('MAX(date) as last_date');
        // Unlimited: per-account ranking happens in JS, and a SQL limit would cut
        // an account's own history off before it was ranked.
        expect(sql).not.toContain('LIMIT');
      });

      it('returns [] when there are no operations in the window', async () => {
        queryAll.mockResolvedValue([]);
        expect(await OperationsDB.getRecentCategoryUsage()).toEqual([]);
      });

      it('rethrows a query failure', async () => {
        queryAll.mockRejectedValue(new Error('db down'));
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        await expect(OperationsDB.getRecentCategoryUsage()).rejects.toThrow('db down');
        spy.mockRestore();
      });

      it('queries the last 90 days including today', async () => {
        queryAll.mockResolvedValue([]);

        await OperationsDB.getRecentCategoryUsage();

        const [, params] = queryAll.mock.calls[0];
        const now = new Date();
        const ninetyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90);
        const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

        expect(params).toEqual([fmt(ninetyDaysAgo), fmt(now)]);
      });
    });

    describe('getCategoryIdsForPayees', () => {
      it('ranks categories by how often the payee was booked under them', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'cafe', description: 'Ameriabank Api Gate', date: '2026-09-01' },
          { category_id: 'taxi', description: 'Ameriabank Api Gate', date: '2026-09-02' },
          { category_id: 'taxi', description: 'ameriabank api gate', date: '2026-09-03' },
        ]);

        const result = await OperationsDB.getCategoryIdsForPayees(
          'expense', ['AMERIABANK API GATE', 'Ameriabank Api Gate'],
        );

        expect(result).toEqual(['taxi', 'cafe']);
        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).toContain('category_id IS NOT NULL');
        expect(params[0]).toBe('expense');
      });

      it('breaks ties by the most recently used category', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'old', description: 'Shop', date: '2026-01-01' },
          { category_id: 'new', description: 'Shop', date: '2026-09-01' },
        ]);

        expect(await OperationsDB.getCategoryIdsForPayees('expense', ['Shop']))
          .toEqual(['new', 'old']);
      });

      it('ignores rows whose labels only contain the payee as a substring', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'c1', description: 'Shop Plus | Gift', date: '2026-09-01' },
          { category_id: 'c2', description: 'Gift | Shop', date: '2026-09-02' },
        ]);

        expect(await OperationsDB.getCategoryIdsForPayees('expense', ['Shop'])).toEqual(['c2']);
      });

      it('escapes LIKE wildcards in the payee name', async () => {
        queryAll.mockResolvedValue([]);
        await OperationsDB.getCategoryIdsForPayees('expense', ['100%_shop']);
        expect(queryAll.mock.calls[0][1]).toContain('%100\\%\\_shop%');
      });

      it('narrows with the folded search expression so Cyrillic case does not matter', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'food', description: 'МАГНИТ', date: '2026-09-01' },
        ]);

        const result = await OperationsDB.getCategoryIdsForPayees('expense', ['Магнит']);

        expect(result).toEqual(['food']);
        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).toMatch(/LIKE \? ESCAPE/);
        expect(sql).not.toMatch(/description LIKE/);
        expect(params[1]).toBe('%магнит%');
      });

      it('reports how often and how lately each category was used', async () => {
        queryAll.mockResolvedValue([
          { category_id: 'groceries', description: 'Yandex Eda', date: '2026-11-01' },
          { category_id: 'groceries', description: 'Yandex Eda', date: '2026-11-20' },
          { category_id: 'restaurants', description: 'Yandex Eda | Gift', date: '2026-12-01' },
        ]);

        expect(await OperationsDB.getCategoryUsageForPayees('expense', ['Yandex Eda'])).toEqual([
          { categoryId: 'groceries', count: 2, lastDate: '2026-11-20' },
          { categoryId: 'restaurants', count: 1, lastDate: '2026-12-01' },
        ]);
      });

      it('reads only operations from `since` on, when given', async () => {
        queryAll.mockResolvedValue([]);

        await OperationsDB.getCategoryUsageForPayees('expense', ['Shop'], { since: '2026-06-14' });

        const [sql, params] = queryAll.mock.calls[0];
        expect(sql).toContain('date >= ?');
        expect(params[params.length - 1]).toBe('2026-06-14');
        // Without it, no date bound at all.
        queryAll.mockClear();
        await OperationsDB.getCategoryUsageForPayees('expense', ['Shop']);
        expect(queryAll.mock.calls[0][0]).not.toContain('date >= ?');
      });

      it('skips the query without a usable payee and degrades to [] on error', async () => {
        expect(await OperationsDB.getCategoryIdsForPayees('expense', ['', null])).toEqual([]);
        expect(queryAll).not.toHaveBeenCalled();

        queryAll.mockRejectedValue(new Error('db down'));
        const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
        expect(await OperationsDB.getCategoryIdsForPayees('expense', ['Shop'])).toEqual([]);
        spy.mockRestore();
      });
    });

  });

  describe('Utility Functions', () => {
    it('checks if operation exists', async () => {
      queryFirst.mockResolvedValue({ 1: 1 });

      const exists = await OperationsDB.operationExists(1);

      expect(exists).toBe(true);
      expect(queryFirst).toHaveBeenCalledWith(
        'SELECT 1 FROM operations WHERE id = ? LIMIT 1',
        [1],
      );
    });

    it('returns false for non-existent operation', async () => {
      queryFirst.mockResolvedValue(null);

      const exists = await OperationsDB.operationExists('non-existent');

      expect(exists).toBe(false);
    });

    it('gets today adjustment operation', async () => {
      const mockOp = {
        id: 1,
        type: 'income',
        amount: '50',
        account_id: 'acc1',
        category_id: 'shadow-cat',
        date: new Date().toISOString().split('T')[0],
      };
      queryFirst.mockResolvedValue(mockOp);

      const result = await OperationsDB.getTodayAdjustmentOperation('acc1');

      expect(result.accountId).toBe('acc1');
      expect(queryFirst).toHaveBeenCalledWith(
        expect.stringContaining('c.is_shadow = 1'),
        expect.any(Array),
      );
    });

    it('gets available months', async () => {
      queryAll.mockResolvedValue([
        { year: 2025, month: 12 },
        { year: 2025, month: 11 },
      ]);

      const result = await OperationsDB.getAvailableMonths();

      expect(result).toEqual([
        { year: 2025, month: 11 }, // Converted to 0-based
        { year: 2025, month: 10 },
      ]);
    });
  });

  describe('Pagination Queries', () => {
    it('gets operations by week offset', async () => {
      const mockOps = [
        { id: 1, type: 'expense', date: '2025-12-05', account_id: 'acc1' },
      ];
      queryAll.mockResolvedValue(mockOps);

      const result = await OperationsDB.getOperationsByWeekOffset(1);

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining('WHERE date >= ? AND date <= ?'),
        expect.any(Array),
      );
      expect(result).toHaveLength(1);
      expect(result[0].accountId).toBe('acc1');
    });

    // An operation dated ahead (rent for next Monday) used to be cut off by a
    // `date <= today` bound on the first page: it showed until the next reload,
    // then disappeared although the balance already counted it.
    it('loads the current week with no upper bound, so future-dated operations stay listed', async () => {
      queryAll.mockResolvedValue([
        { id: 2, type: 'expense', date: '2999-01-01', account_id: 'acc1' },
        { id: 1, type: 'expense', date: '2025-12-05', account_id: 'acc1' },
      ]);

      const result = await OperationsDB.getOperationsByWeekOffset(0);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('WHERE date >= ?');
      expect(sql).not.toContain('date <= ?');
      // Newest first, so a future-dated operation heads the list.
      expect(sql).toContain('ORDER BY date DESC');
      expect(params).toHaveLength(1);
      expect(result.map(op => op.id)).toEqual([2, 1]);
    });

    it('gets next oldest operation before date', async () => {
      const mockOp = {
        id: 1,
        type: 'expense',
        date: '2025-11-28',
        account_id: 'acc1',
      };
      queryFirst.mockResolvedValue(mockOp);

      const result = await OperationsDB.getNextOldestOperation('2025-12-01');

      expect(queryFirst).toHaveBeenCalledWith(
        'SELECT * FROM operations WHERE date < ? ORDER BY date DESC, created_at DESC LIMIT 1',
        ['2025-12-01'],
      );
      expect(result.accountId).toBe('acc1');
    });

    it('gets operations by week from date', async () => {
      const mockOps = [
        { id: 1, type: 'expense', date: '2025-12-05', account_id: 'acc1' },
        { id: 2, type: 'income', date: '2025-11-30', account_id: 'acc2' },
      ];
      queryAll.mockResolvedValue(mockOps);

      const result = await OperationsDB.getOperationsByWeekFromDate('2025-12-05');

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining('WHERE date >= ? AND date <= ?'),
        expect.any(Array),
      );
      expect(result).toHaveLength(2);
    });

    // The anchor comes from the oldest loaded row. A timestamped one built
    // `new Date('…ZT00:00:00')` — Invalid Date, a NaN window, zero rows, and a
    // load-more that never advanced again.
    it('builds a valid week window from a timestamped anchor', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getOperationsByWeekFromDate('2025-12-05T09:00:00.000Z');

      expect(queryAll).toHaveBeenLastCalledWith(
        expect.stringContaining('WHERE date >= ? AND date <= ?'),
        ['2025-11-29', '2025-12-05'],
      );
    });
  });

  describe('Field Mapping', () => {
    it('maps database snake_case to camelCase', async () => {
      const dbOperation = {
        id: 1,
        type: 'transfer',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        to_account_id: 'acc2',
        date: '2025-12-05',
        description: 'Test',
        created_at: '2025-12-05T10:00:00Z',
        exchange_rate: '1.5',
        destination_amount: '150',
        source_currency: 'USD',
        destination_currency: 'EUR',
      };

      queryFirst.mockResolvedValue(dbOperation);

      const result = await OperationsDB.getOperationById(1);

      expect(result.accountId).toBe('acc1');
      expect(result.categoryId).toBe('cat1');
      expect(result.toAccountId).toBe('acc2');
      expect(result.createdAt).toBe('2025-12-05T10:00:00Z');
      expect(result.exchangeRate).toBe('1.5');
      expect(result.destinationAmount).toBe('150');
      expect(result.sourceCurrency).toBe('USD');
      expect(result.destinationCurrency).toBe('EUR');
    });

    it('handles null values in mapping', async () => {
      const dbOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        to_account_id: null,
        date: '2025-12-05',
        description: null,
        created_at: '2025-12-05T10:00:00Z',
      };

      queryFirst.mockResolvedValue(dbOperation);

      const result = await OperationsDB.getOperationById(1);

      expect(result.toAccountId).toBeNull();
      expect(result.description).toBeNull();
    });
  });

  describe('Error Handling', () => {
    it('throws error on getAllOperations failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getAllOperations()).rejects.toThrow('Query failed');
    });

    it('throws error on getOperationById failure', async () => {
      queryFirst.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getOperationById(1)).rejects.toThrow();
    });

    it('throws error on createOperation failure', async () => {
      mockDb.runAsync.mockRejectedValue(new Error('Insert failed'));

      await expect(
        OperationsDB.createOperation({
          id: 1,
          type: 'expense',
          amount: '100',
          accountId: 'acc1',
          categoryId: 'cat1',
          date: '2025-12-05',
        }),
      ).rejects.toThrow();
    });

    it('throws error on updateOperation failure', async () => {
      mockDb.getFirstAsync.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.updateOperation(1, { amount: '200' }),
      ).rejects.toThrow();
    });

    it('throws error on deleteOperation failure', async () => {
      mockDb.getFirstAsync.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.deleteOperation(1)).rejects.toThrow();
    });
  });

  describe('Regression Tests', () => {
    it('handles zero amount operation', async () => {
      const operation = {
        id: 1,
        type: 'expense',
        amount: '0',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation(operation);

      // Should not attempt balance update for zero amount
      const balanceUpdateCalls = mockDb.runAsync.mock.calls.filter(call =>
        call[0].includes('UPDATE accounts'),
      );
      expect(balanceUpdateCalls).toHaveLength(0);
    });

    it('preserves precision in currency calculations', async () => {
      const operation = {
        id: 1,
        type: 'expense',
        amount: '0.01',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '100.50' });

      await OperationsDB.createOperation(operation);

      // Currency module should handle precision
      expect(Currency.add).toHaveBeenCalledWith('100.50', '-0.01');
    });

    it('handles operations without optional fields', async () => {
      const operation = {
        id: 1,
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        // No description, no multi-currency fields
      };

      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.createOperation(operation);

      // Should insert with null values for optional fields
      const insertCall = mockDb.runAsync.mock.calls[0];
      expect(insertCall[1]).toContain(null); // description
    });

    it('maintains data integrity during concurrent updates', async () => {
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync.mockResolvedValue(oldOperation);

      // Simulate concurrent updates
      await Promise.all([
        OperationsDB.updateOperation(1, { amount: '150' }),
        OperationsDB.updateOperation(1, { description: 'Updated' }),
      ]);

      // Both should use transactions
      expect(executeTransaction).toHaveBeenCalledTimes(2);
    });

    it('uses exchange_rate to credit destination when destination_amount is null on cross-currency transfer', async () => {
      const operation = {
        type: 'transfer',
        amount: '100',
        accountId: 'acc-usd',
        toAccountId: 'acc-eur',
        exchangeRate: '0.9',
        date: '2025-12-05',
        // destination_amount intentionally omitted (simulates data-loss scenario)
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ currency: 'USD' }) // source account currency
        .mockResolvedValueOnce({ currency: 'EUR' }) // destination account currency
        .mockResolvedValueOnce({ balance: '1000.00' }) // source account balance
        .mockResolvedValueOnce({ balance: '500.00' });  // destination account balance

      await OperationsDB.createOperation(operation);

      // Source debited 100 USD
      expect(Currency.add).toHaveBeenCalledWith('1000.00', '-100');
      // Destination credited with convertAmount(100, USD, EUR, 0.9) = 90
      expect(Currency.convertAmount).toHaveBeenCalledWith('100', 'USD', 'EUR', '0.9');
      expect(Currency.add).toHaveBeenCalledWith('500.00', '90');
    });

    it('throws when destination_amount is null, currencies differ, and exchange_rate is missing', async () => {
      const operation = {
        type: 'transfer',
        amount: '100',
        accountId: 'acc-usd',
        toAccountId: 'acc-eur',
        // No exchangeRate and no destinationAmount
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ currency: 'USD' })
        .mockResolvedValueOnce({ currency: 'EUR' });

      await expect(OperationsDB.createOperation(operation)).rejects.toThrow(
        'missing destination_amount and exchange_rate',
      );
    });

    // A transfer booked between two same-currency accounts stores neither
    // destination_amount nor exchange_rate. Once one account's currency changed,
    // reversing it demanded a rate, so it could be neither deleted nor edited.
    describe('a booked transfer whose accounts no longer share a currency', () => {
      const booked = {
        id: 7, type: 'transfer', amount: '100', account_id: 'acc-usd', to_account_id: 'acc-eur',
        destination_amount: null, exchange_rate: null, date: '2025-12-05', description: null,
      };
      // Every lookup the transaction makes, keyed on the SQL it issues.
      const stubLookups = (operationAfterUpdate = booked) => {
        mockDb.getFirstAsync.mockImplementation(async (sql, params) => {
          if (sql.startsWith('SELECT * FROM operations WHERE id')) {
            stubLookups.reads = (stubLookups.reads || 0) + 1;
            return stubLookups.reads === 1 ? booked : operationAfterUpdate;
          }
          if (sql === 'SELECT currency FROM accounts WHERE id = ?') {
            return { currency: params[0] === 'acc-usd' ? 'USD' : 'EUR' };
          }
          if (sql === 'SELECT balance FROM accounts WHERE id = ?') return { balance: '1000' };
          return null;
        });
      };
      beforeEach(() => { stubLookups.reads = 0; });

      it('deletes it, reversing the amount it was credited', async () => {
        stubLookups();

        await OperationsDB.deleteOperation(7);

        expect(Currency.add).toHaveBeenCalledWith('1000', '100');   // source gets it back
        expect(Currency.add).toHaveBeenCalledWith('1000', '-100');  // destination gives it back
      });

      it('saves an edit that leaves the money alone', async () => {
        stubLookups({ ...booked, description: 'Rent' });

        await expect(OperationsDB.updateOperation(7, { description: 'Rent' })).resolves.not.toThrow();
      });

      it('still refuses an edit that re-books it across currencies without a rate', async () => {
        stubLookups({ ...booked, amount: '150' });

        await expect(OperationsDB.updateOperation(7, { amount: '150' }))
          .rejects.toThrow('missing destination_amount and exchange_rate');
      });
    });

    it('falls back to source amount for same-currency transfers missing destination_amount', async () => {
      const operation = {
        type: 'transfer',
        amount: '200',
        accountId: 'acc1',
        toAccountId: 'acc2',
        // No destinationAmount — both accounts share currency
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce({ currency: 'USD' }) // source
        .mockResolvedValueOnce({ currency: 'USD' }) // destination — same currency
        .mockResolvedValueOnce({ balance: '1000.00' })
        .mockResolvedValueOnce({ balance: '500.00' });

      await OperationsDB.createOperation(operation);

      // Destination receives the source amount unchanged
      expect(Currency.add).toHaveBeenCalledWith('1000.00', '-200');
      expect(Currency.add).toHaveBeenCalledWith('500.00', '200');
      expect(Currency.convertAmount).not.toHaveBeenCalled();
    });
  });

  describe('getFilteredOperationsByDateRange', () => {
    it('returns filtered operations by date range without filters', async () => {
      const mockOperations = [
        { id: 1, type: 'expense', amount: '100', account_id: 'acc1', category_id: 'cat1', date: '2025-12-05' },
      ];
      queryAll.mockResolvedValue(mockOperations);

      const result = await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {});

      expect(queryAll).toHaveBeenCalled();
      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('WHERE o.date >= ? AND o.date <= ?');
      expect(result).toHaveLength(1);
    });

    it('filters by operation types', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { types: ['expense', 'income'] };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('o.type IN (?,?)');
    });

    it('skips type filter when all 3 types selected', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { types: ['expense', 'income', 'transfer'] };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).not.toContain('o.type IN');
    });

    it('filters by account IDs', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { accountIds: ['acc1', 'acc2'] };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('o.account_id IN (?,?) OR o.to_account_id IN (?,?)');
    });

    it('filters by category IDs', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { categoryIds: ['cat1'] };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('o.category_id IN (?)');
    });

    it('filters by amount range (min only)', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { amountRange: { min: 50, max: null } };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
      expect(sqlCall).not.toContain('CAST(o.amount AS REAL) <= ?');
    });

    it('filters by amount range (max only)', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { amountRange: { min: null, max: 200 } };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).not.toContain('CAST(o.amount AS REAL) >= ?');
      expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
    });

    it('filters by additional date range', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { dateRange: { startDate: '2025-12-10', endDate: '2025-12-20' } };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      // Should have date range from main params AND from filters
      expect((sqlCall.match(/o\.date >=/g) || []).length).toBe(2);
      expect((sqlCall.match(/o\.date <=/g) || []).length).toBe(2);
    });

    it('filters by date range with startDate only', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { dateRange: { startDate: '2025-12-10' } };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      expect(queryAll).toHaveBeenCalled();
    });

    it('filters by date range with endDate only', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { dateRange: { endDate: '2025-12-20' } };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      expect(queryAll).toHaveBeenCalled();
    });

    it('filters by search text', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { searchText: 'grocery' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
      expect(sqlCall).toContain('SEARCH_NORM(a.name) LIKE ?');
      expect(sqlCall).toContain('SEARCH_NORM(to_a.name) LIKE ?');
      expect(sqlCall).toContain('SEARCH_NORM(c.name) LIKE ?');
      expect(sqlCall).toContain('SEARCH_NORM(pc.name) LIKE ?');
    });

    it('falls back to an inline LOWER()+REPLACE() Cyrillic-folding expression when SEARCH_NORM is unavailable', async () => {
      // On a real device expo-sqlite has no custom-function API, so isSearchNormAvailable()
      // is false. The SQL must still fold Cyrillic case + ё/е instead of bare SEARCH_NORM/LOWER.
      isSearchNormAvailable.mockReturnValue(false);
      queryAll.mockResolvedValue([]);

      const filters = { searchText: 'Самолёт' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-01-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      const params = queryAll.mock.calls[0][1];
      // No custom function is referenced...
      expect(sqlCall).not.toContain('SEARCH_NORM(');
      // ...and the inline expression wraps each searchable column in LOWER()+REPLACE().
      expect(sqlCall).toContain('LOWER(o.description)');
      expect(sqlCall).toContain('LOWER(c.name)');
      expect(sqlCall).toContain('REPLACE(');
      expect(sqlCall).toContain("'Ё', 'е'");
      // The query term is still normalized (ё → е) so both halves use the same alphabet.
      expect(params).toContain('%самолет%');
    });

    it('matches LIKE wildcards in the search text literally', async () => {
      // '%' and '_' are LIKE wildcards: unescaped, "50%" matched every amount
      // or name containing "50", and the in-memory pass then dropped those
      // rows, leaving short or empty pages.
      queryAll.mockResolvedValue([]);

      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: '50%_off\\',
      });

      const [sqlCall, params] = queryAll.mock.calls[0];
      expect(params).toContain('%50\\%\\_off\\\\%');
      // Every LIKE that takes the escaped term declares the escape character.
      const likes = sqlCall.match(/LIKE \?/g) || [];
      const escapedLikes = sqlCall.match(/LIKE \? ESCAPE '\\'/g) || [];
      expect(likes.length).toBeGreaterThan(0);
      expect(escapedLikes.length).toBe(likes.length);
    });

    it('leaves search text without wildcards unchanged', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: 'coffee 5.00',
      });

      expect(queryAll.mock.calls[0][1]).toContain('%coffee 5.00%');
    });

    it('trims search text before searching', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { searchText: '  coffee  ' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const params = queryAll.mock.calls[0][1];
      expect(params).toContain('%coffee%');
    });

    it('passes only the lowercased search term — SEARCH_NORM handles all scripts', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { searchText: 'GROCERY' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const params = queryAll.mock.calls[0][1];
      expect(params).toContain('%grocery%');
      // Only the lowercase variant is needed — SEARCH_NORM() on the DB side
      // converts stored values via JS toLowerCase(), which handles all Unicode.
      expect(params).not.toContain('%GROCERY%');
    });

    it('matches non-ASCII (Cyrillic) category names via SEARCH_NORM', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { searchText: 'Газ' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-01-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      const params = queryAll.mock.calls[0][1];
      // SEARCH_NORM on the DB side means we only need the lowercase JS-normalised term.
      expect(sqlCall).toContain('SEARCH_NORM(c.name) LIKE ?');
      expect(sqlCall).toContain('SEARCH_NORM(pc.name) LIKE ?');
      expect(params).toContain('%газ%');
      expect(params).not.toContain('%Газ%');
    });

    it('includes parent category JOIN for hierarchy-aware text search', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { searchText: 'transport' };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('LEFT JOIN categories c ON o.category_id = c.id');
      expect(sqlCall).toContain('LEFT JOIN categories pc ON c.parent_id = pc.id');
    });

    it('emits the name JOINs only when there is search text', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', { searchText: 'coffee' });

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('LEFT JOIN accounts a ON o.account_id = a.id');
      expect(sqlCall).toContain('LEFT JOIN accounts to_a ON o.to_account_id = to_a.id');
      expect(sqlCall).toContain('LEFT JOIN categories c ON o.category_id = c.id');
      expect(sqlCall).toContain('LEFT JOIN categories pc ON c.parent_id = pc.id');
    });

    it('matches operations whose localized type label was resolved by the caller', async () => {
      queryAll.mockResolvedValue([]);

      // A search for "перевод" cannot be folded in SQL — the label lives in the
      // translation files, so the caller resolves it to type values and passes
      // them as searchTypes.
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: 'перевод',
        searchTypes: ['transfer'],
      });

      const [sqlCall, params] = queryAll.mock.calls[0];
      expect(sqlCall).toContain('OR o.type IN (?)');
      expect(params).toContain('transfer');
    });

    it('matches operations under a category the caller resolved by ancestor name', async () => {
      queryAll.mockResolvedValue([]);

      // The joins reach the operation's category and its immediate parent only.
      // A grandparent folder's name is resolved by the caller, which walks the
      // whole ancestor chain and hands down the concrete category ids.
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: 'travel',
        searchCategoryIds: ['cat-flights', 'cat-hotels'],
      });

      const [sqlCall, params] = queryAll.mock.calls[0];
      expect(sqlCall).toContain('OR o.category_id IN (?,?)');
      expect(params).toContain('cat-flights');
      expect(params).toContain('cat-hotels');
    });

    it('keeps the locally-resolved matches inside the search group, not as an extra AND', async () => {
      queryAll.mockResolvedValue([]);

      // A type/category match must WIDEN the search, never narrow the other
      // filters: it belongs in the same OR group as the name and description
      // LIKEs, so a type filter applied alongside it still applies.
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        types: ['expense'],
        searchText: 'перевод',
        searchTypes: ['transfer'],
        searchCategoryIds: ['cat-1'],
      });

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('AND o.type IN (?)');
      // the widening disjuncts sit after an OR, inside the parenthesised group
      expect(sqlCall).toContain('OR o.type IN (?)');
      expect(sqlCall).toContain('OR o.category_id IN (?)');
    });

    it('does not add a category disjunct when the caller resolved no categories', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: 'coffee',
        searchCategoryIds: [],
      });

      expect(queryAll.mock.calls[0][0]).not.toContain('OR o.category_id IN');
    });

    it('does not add a type disjunct when the caller resolved no types', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {
        searchText: 'coffee',
        searchTypes: [],
      });

      expect(queryAll.mock.calls[0][0]).not.toContain('OR o.type IN');
    });

    it('omits the name JOINs when there is no search text', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { types: ['expense'] };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      // The four joins exist only so a search term can match an account or a
      // category name. Without one they are pure cost on every page load, so
      // they are no longer emitted (this test previously asserted the opposite,
      // "to support future use" — that future never arrived).
      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).not.toContain('LEFT JOIN categories pc ON c.parent_id = pc.id');
      expect(sqlCall).not.toContain('LEFT JOIN accounts a ON o.account_id = a.id');
    });

    it('combines all filters correctly', async () => {
      queryAll.mockResolvedValue([]);

      const filters = {
        types: ['expense'],
        accountIds: ['acc1'],
        categoryIds: ['cat1'],
        amountRange: { min: 10, max: 100 },
        dateRange: { startDate: '2025-12-10' },
        searchText: 'test',
      };
      await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('o.type IN');
      expect(sqlCall).toContain('o.account_id IN');
      expect(sqlCall).toContain('o.category_id IN');
      expect(sqlCall).toContain('CAST(o.amount AS REAL) >=');
      expect(sqlCall).toContain('CAST(o.amount AS REAL) <=');
      expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE');
    });

    it('handles null result from query', async () => {
      queryAll.mockResolvedValue(null);

      const result = await OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {});

      expect(result).toEqual([]);
    });

    it('throws error on query failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getFilteredOperationsByDateRange('2025-12-01', '2025-12-31', {}),
      ).rejects.toThrow('Query failed');
    });
  });

  describe('Forward Pagination Functions', () => {
    describe('getNextNewestOperation', () => {
      it('finds next operation after given date', async () => {
        const mockOperation = {
          id: 1,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          date: '2025-12-10',
          created_at: '2025-12-10T10:00:00Z',
        };
        queryFirst.mockResolvedValue(mockOperation);

        const result = await OperationsDB.getNextNewestOperation('2025-12-05');

        expect(queryFirst).toHaveBeenCalledWith(
          'SELECT * FROM operations WHERE date > ? ORDER BY date ASC, created_at ASC LIMIT 1',
          ['2025-12-05'],
        );
        expect(result.id).toBe(1);
        expect(result.accountId).toBe('acc1');
      });

      it('returns null when no newer operations exist', async () => {
        queryFirst.mockResolvedValue(null);

        const result = await OperationsDB.getNextNewestOperation('2025-12-31');

        expect(result).toBeNull();
      });

      it('throws error on query failure', async () => {
        queryFirst.mockRejectedValue(new Error('Query failed'));

        await expect(
          OperationsDB.getNextNewestOperation('2025-12-05'),
        ).rejects.toThrow('Query failed');
      });
    });

    describe('getOperationsByWeekToDate', () => {
      it('gets operations for a week starting from date going forward', async () => {
        const mockOperations = [
          { id: 1, type: 'expense', amount: '100', account_id: 'acc1', date: '2025-12-05' },
          { id: 2, type: 'income', amount: '200', account_id: 'acc2', date: '2025-12-10' },
        ];
        queryAll.mockResolvedValue(mockOperations);

        const result = await OperationsDB.getOperationsByWeekToDate('2025-12-05');

        expect(queryAll).toHaveBeenCalledWith(
          expect.stringContaining('WHERE date >= ? AND date <= ?'),
          expect.any(Array),
        );
        // Start date should be 2025-12-05, end date should be 2025-12-11 (6 days later)
        const params = queryAll.mock.calls[0][1];
        expect(params[0]).toBe('2025-12-05');
        expect(params[1]).toBe('2025-12-11');
        expect(result).toHaveLength(2);
      });

      it('returns empty array when no operations', async () => {
        queryAll.mockResolvedValue([]);

        const result = await OperationsDB.getOperationsByWeekToDate('2025-12-05');

        expect(result).toEqual([]);
      });

      it('handles null result from query', async () => {
        queryAll.mockResolvedValue(null);

        const result = await OperationsDB.getOperationsByWeekToDate('2025-12-05');

        expect(result).toEqual([]);
      });

      it('throws error on query failure', async () => {
        queryAll.mockRejectedValue(new Error('Query failed'));

        await expect(
          OperationsDB.getOperationsByWeekToDate('2025-12-05'),
        ).rejects.toThrow('Query failed');
      });
    });

    describe('getNextNewestFilteredOperation', () => {
      it('finds next operation after date matching filters', async () => {
        const mockOperation = {
          id: 1,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          date: '2025-12-10',
          created_at: '2025-12-10T10:00:00Z',
        };
        queryFirst.mockResolvedValue(mockOperation);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        expect(queryFirst).toHaveBeenCalled();
        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('WHERE o.date > ?');
        expect(sqlCall).toContain('o.type IN (?)');
        expect(sqlCall).toContain('ORDER BY o.date ASC, o.created_at ASC LIMIT 1');
        expect(result.id).toBe(1);
      });

      it('returns null when no matching operations exist', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getNextNewestFilteredOperation('2025-12-31', filters);

        expect(result).toBeNull();
      });

      it('applies account filters', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { accountIds: ['acc1', 'acc2'] };
        await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('o.account_id IN (?,?) OR o.to_account_id IN (?,?)');
      });

      it('applies category filters', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { categoryIds: ['cat1'] };
        await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('o.category_id IN (?)');
      });

      it('applies amount range filters', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { amountRange: { min: 10, max: 100 } };
        await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
        expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
      });

      it('applies date range filters', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { dateRange: { startDate: '2025-12-01', endDate: '2025-12-31' } };
        await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('o.date >= ?');
        expect(sqlCall).toContain('o.date <= ?');
      });

      it('applies search text filter', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { searchText: 'grocery' };
        await OperationsDB.getNextNewestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
      });

      it('throws error on query failure', async () => {
        queryFirst.mockRejectedValue(new Error('Query failed'));

        await expect(
          OperationsDB.getNextNewestFilteredOperation('2025-12-05', {}),
        ).rejects.toThrow('Query failed');
      });
    });

    describe('getFilteredOperationsByWeekToDate', () => {
      it('gets filtered operations for a week starting from date', async () => {
        const mockOperations = [
          { id: 1, type: 'expense', amount: '100', account_id: 'acc1', date: '2025-12-05' },
        ];
        queryAll.mockResolvedValue(mockOperations);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        expect(queryAll).toHaveBeenCalled();
        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('WHERE o.date >= ? AND o.date <= ?');
        expect(sqlCall).toContain('o.type IN (?)');
        expect(result).toHaveLength(1);
      });

      it('calculates correct week range (6 days forward)', async () => {
        queryAll.mockResolvedValue([]);

        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', {});

        const params = queryAll.mock.calls[0][1];
        expect(params[0]).toBe('2025-12-05');
        expect(params[1]).toBe('2025-12-11');
      });

      it('applies account filters', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { accountIds: ['acc1'] };
        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.account_id IN (?)');
      });

      it('applies category filters', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { categoryIds: ['cat1', 'cat2'] };
        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.category_id IN (?,?)');
      });

      it('applies amount range filters', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { amountRange: { min: 50, max: null } };
        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
      });

      it('applies date range filters', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { dateRange: { startDate: '2025-12-06' } };
        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect((sqlCall.match(/o\.date >=/g) || []).length).toBe(2);
      });

      it('applies search text filter', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: 'test' };
        await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
      });

      it('returns empty array when no operations match', async () => {
        queryAll.mockResolvedValue([]);

        const result = await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', {});

        expect(result).toEqual([]);
      });

      it('handles null result from query', async () => {
        queryAll.mockResolvedValue(null);

        const result = await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', {});

        expect(result).toEqual([]);
      });

      it('throws error on query failure', async () => {
        queryAll.mockRejectedValue(new Error('Query failed'));

        await expect(
          OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', {}),
        ).rejects.toThrow('Query failed');
      });
    });
  });

  describe('Additional Error Handling', () => {
    it('getOperationsByAccount throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getOperationsByAccount('acc1')).rejects.toThrow('Query failed');
    });

    it('getOperationsByCategory throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getOperationsByCategory('cat1')).rejects.toThrow('Query failed');
    });

    it('getOperationsByDateRange throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getOperationsByDateRange('2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getOperationsByType throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getOperationsByType('expense')).rejects.toThrow('Query failed');
    });

    it('getTotalExpenses throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getTotalExpenses('acc1', '2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getTotalIncome throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getTotalIncome('acc1', '2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getSpendingByCategory throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getSpendingByCategory('2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getIncomeByCategory throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getIncomeByCategory('2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getSpendingByCategoryAndCurrency throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getSpendingByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('getIncomeByCategoryAndCurrency throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getIncomeByCategoryAndCurrency('USD', '2025-12-01', '2025-12-31'),
      ).rejects.toThrow('Query failed');
    });

    it('operationExists throws error on failure', async () => {
      queryFirst.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.operationExists(1)).rejects.toThrow('Query failed');
    });

    it('getTodayAdjustmentOperation throws error on failure', async () => {
      queryFirst.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getTodayAdjustmentOperation('acc1'),
      ).rejects.toThrow('Query failed');
    });

    it('getAvailableMonths throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getAvailableMonths()).rejects.toThrow('Query failed');
    });

    it('getOperationsByWeekOffset throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(OperationsDB.getOperationsByWeekOffset(0)).rejects.toThrow('Query failed');
    });

    it('getNextOldestOperation throws error on failure', async () => {
      queryFirst.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getNextOldestOperation('2025-12-05'),
      ).rejects.toThrow('Query failed');
    });

    it('getOperationsByWeekFromDate throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getOperationsByWeekFromDate('2025-12-05'),
      ).rejects.toThrow('Query failed');
    });

    it('getFilteredOperationsByWeekFromDate throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', {}),
      ).rejects.toThrow('Query failed');
    });

    it('getNextOldestFilteredOperation throws error on failure', async () => {
      queryFirst.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getNextOldestFilteredOperation('2025-12-05', {}),
      ).rejects.toThrow('Query failed');
    });

    it('getFilteredOperationsByWeekOffset throws error on failure', async () => {
      queryAll.mockRejectedValue(new Error('Query failed'));

      await expect(
        OperationsDB.getFilteredOperationsByWeekOffset(0, {}),
      ).rejects.toThrow('Query failed');
    });
  });

  describe('Update Operation - Additional Cases', () => {
    it('updates toAccountId field', async () => {
      const oldOperation = {
        id: 1,
        type: 'transfer',
        amount: '100',
        account_id: 'acc1',
        to_account_id: 'acc2',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        to_account_id: 'acc3',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)
        .mockResolvedValueOnce(updatedOperation)
        .mockResolvedValueOnce({ currency: null }) // old op acc1 currency (same-currency)
        .mockResolvedValueOnce({ currency: null }) // old op acc2 currency
        .mockResolvedValueOnce({ currency: null }) // new op acc1 currency
        .mockResolvedValueOnce({ currency: null }) // new op acc3 currency
        .mockResolvedValueOnce({ balance: '500' })  // acc2 balance (acc1 delta is zero, skipped)
        .mockResolvedValueOnce({ balance: '800' }); // acc3 balance

      await OperationsDB.updateOperation(1, { toAccountId: 'acc3' });

      // Should update the operation
      expect(mockDb.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('to_account_id = ?'),
        expect.arrayContaining(['acc3', 1]),
      );
      expect(mockDb.getFirstAsync).toHaveBeenCalledTimes(8);
    });

    it('extracts ID from object for toAccountId', async () => {
      const oldOperation = {
        id: 1,
        type: 'transfer',
        amount: '100',
        account_id: 'acc1',
        to_account_id: 'acc2',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        to_account_id: 'acc3',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)             // get old operation
        .mockResolvedValueOnce(updatedOperation)         // get updated operation
        // calculateBalanceChanges currency queries (same-currency path for both old and new)
        .mockResolvedValueOnce({ currency: null })       // old op: acc1 currency
        .mockResolvedValueOnce({ currency: null })       // old op: acc2 currency
        .mockResolvedValueOnce({ currency: null })       // new op: acc1 currency
        .mockResolvedValueOnce({ currency: null })       // new op: acc3 currency
        // balance lookups (acc1 net delta=0 skipped; acc2 old-only; acc3 new-required)
        .mockResolvedValueOnce({ balance: '500' })       // acc2 balance (old-only account)
        .mockResolvedValueOnce({ balance: '300' });      // acc3 balance (new operation account)

      await OperationsDB.updateOperation(1, { toAccountId: { id: 'acc3' } });

      expect(mockDb.runAsync).toHaveBeenCalledWith(
        expect.stringContaining('to_account_id = ?'),
        expect.arrayContaining(['acc3', 1]),
      );
    });
  });

  describe('Delete Operation - Additional Cases', () => {
    it('throws and rolls back when account not found during balance reversal (#746)', async () => {
      // Regression test: deleteOperation must not commit the DELETE when the
      // subsequent balance-update step fails due to a missing account. The whole
      // transaction must be atomic — a missing account should abort via throw,
      // not silently skip.
      const operation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        date: '2025-12-05',
      };

      mockDb.getFirstAsync
        .mockResolvedValueOnce(operation)  // Get operation
        .mockResolvedValueOnce(null);      // Account not found during balance update

      await expect(OperationsDB.deleteOperation(1)).rejects.toThrow(
        'Account acc1 not found',
      );
    });
  });

  describe('Update Operation - Atomicity Guard (#746)', () => {
    it('throws and rolls back when account not found during balance update', async () => {
      // Regression test: updateOperation must not commit the UPDATE when the
      // balance-update step fails due to a missing account. Both must be atomic.
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        amount: '200',
      };

      // For expense type, calculateBalanceChanges makes no getFirstAsync calls.
      // Sequence: fetch old op, fetch updated op, then account balance lookup (missing → throw).
      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)     // Fetch old operation
        .mockResolvedValueOnce(updatedOperation) // Fetch updated operation after UPDATE
        .mockResolvedValueOnce(null);            // Account balance lookup → missing → throw

      await expect(OperationsDB.updateOperation(1, { amount: '200' })).rejects.toThrow(
        'Account acc1 not found',
      );
    });
  });

  describe('Split Operation - Atomicity Guard (#746)', () => {
    it('throws and rolls back when account not found during balance update', async () => {
      // Regression test: splitOperation must not commit either the UPDATE or the
      // INSERT when the balance-update step fails due to a missing account.
      //
      // Amounts are chosen so the net delta is non-zero (old=100 reversed=+100,
      // updated=-60, new=-80 → net=-40) so the balance loop body is reached and
      // the missing-account throw fires.
      const oldOperation = {
        id: 1,
        type: 'expense',
        amount: '100',
        account_id: 'acc1',
        category_id: 'cat1',
        date: '2025-12-05',
      };

      const updatedOperation = {
        ...oldOperation,
        amount: '60',
      };

      // For expense type, calculateBalanceChanges makes no getFirstAsync calls.
      // Sequence: fetch old op, fetch updated op, then account balance lookup (missing → throw).
      mockDb.getFirstAsync
        .mockResolvedValueOnce(oldOperation)     // Fetch old operation (step 1)
        .mockResolvedValueOnce(updatedOperation) // Fetch updated operation after UPDATE (step 2)
        .mockResolvedValueOnce(null);            // Account balance lookup → missing → throw

      mockDb.runAsync
        .mockResolvedValueOnce(undefined)                // UPDATE original operation
        .mockResolvedValueOnce({ lastInsertRowId: 42 }); // INSERT new split operation

      const newOperationData = {
        type: 'expense',
        amount: '80',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      await expect(
        OperationsDB.splitOperation(1, { amount: '60' }, newOperationData),
      ).rejects.toThrow('Account acc1 not found');
    });
  });

  describe('getNextOldestFilteredOperation - Additional Filters', () => {
    it('applies amount range min filter', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { amountRange: { min: 50, max: null } };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
    });

    it('applies amount range max filter', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { amountRange: { min: null, max: 200 } };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
    });

    it('applies date range startDate filter', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { dateRange: { startDate: '2025-11-01' } };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('o.date >= ?');
    });

    it('applies date range endDate filter', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { dateRange: { endDate: '2025-12-31' } };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('o.date <= ?');
    });

    it('applies search text filter', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { searchText: 'coffee' };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
    });

    it('applies category filters to getNextOldestFilteredOperation', async () => {
      queryFirst.mockResolvedValue(null);

      const filters = { categoryIds: ['cat1', 'cat2'] };
      await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

      const sqlCall = queryFirst.mock.calls[0][0];
      expect(sqlCall).toContain('o.category_id IN (?,?)');
      const params = queryFirst.mock.calls[0][1];
      expect(params).toContain('cat1');
      expect(params).toContain('cat2');
    });
  });

  describe('getFilteredOperationsByWeekToDate - Additional Filters', () => {
    it('applies amount range max filter', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { amountRange: { min: null, max: 500 } };
      await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
      const params = queryAll.mock.calls[0][1];
      expect(params).toContain(500);
    });

    it('applies amount range with both min and max', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { amountRange: { min: 10, max: 100 } };
      await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
      expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
    });

    it('applies date range endDate filter', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { dateRange: { endDate: '2025-12-10' } };
      await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect(sqlCall).toContain('o.date <= ?');
      const params = queryAll.mock.calls[0][1];
      expect(params).toContain('2025-12-10');
    });

    it('applies date range with both startDate and endDate', async () => {
      queryAll.mockResolvedValue([]);

      const filters = { dateRange: { startDate: '2025-12-06', endDate: '2025-12-09' } };
      await OperationsDB.getFilteredOperationsByWeekToDate('2025-12-05', filters);

      const sqlCall = queryAll.mock.calls[0][0];
      expect((sqlCall.match(/o\.date >=/g) || []).length).toBe(2);
      expect((sqlCall.match(/o\.date <=/g) || []).length).toBe(2);
    });
  });

  describe('Filtered Query Operations', () => {
    describe('getFilteredOperationsByWeekFromDate', () => {
      it('filters operations by type', async () => {
        const mockOperations = [
          {
            id: 1,
            type: 'expense',
            amount: '100',
            account_id: 'acc1',
            category_id: 'cat1',
            date: '2025-12-05',
            created_at: '2025-12-05T10:00:00Z',
          },
        ];
        queryAll.mockResolvedValue(mockOperations);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        expect(queryAll).toHaveBeenCalled();
        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.type IN (?)');
        expect(result).toHaveLength(1);
        expect(result[0].type).toBe('expense');
      });

      it('filters by multiple account IDs', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { accountIds: ['acc1', 'acc2'] };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.account_id IN (?,?) OR o.to_account_id IN (?,?)');
      });

      it('filters by category IDs', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { categoryIds: ['cat1', 'cat2'] };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.category_id IN (?,?)');
      });

      it('filters by search text across multiple fields', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: 'grocery' };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
        expect(sqlCall).toContain('o.amount LIKE ?');
        expect(sqlCall).toContain('SEARCH_NORM(a.name) LIKE ?');
        expect(sqlCall).toContain('SEARCH_NORM(c.name) LIKE ?');
        expect(sqlCall).toContain('SEARCH_NORM(pc.name) LIKE ?');
      });

      it('filters by amount range (min and max)', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { amountRange: { min: 10, max: 100 } };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
        expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
      });

      it('filters by amount range (min only)', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { amountRange: { min: 10, max: null } };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
        expect(sqlCall).not.toContain('CAST(o.amount AS REAL) <= ?');
      });

      it('filters by date range', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { dateRange: { startDate: '2025-12-01', endDate: '2025-12-31' } };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.date >= ?');
        expect(sqlCall).toContain('o.date <= ?');
      });

      it('combines multiple filters correctly', async () => {
        queryAll.mockResolvedValue([]);

        const filters = {
          types: ['expense'],
          accountIds: ['acc1'],
          searchText: 'test',
          amountRange: { min: 10, max: 100 },
        };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('o.type IN (?)');
        expect(sqlCall).toContain('o.account_id IN (?)');
        expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
        expect(sqlCall).toContain('CAST(o.amount AS REAL) >= ?');
        expect(sqlCall).toContain('CAST(o.amount AS REAL) <= ?');
      });

      it('returns empty array when no operations match', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        expect(result).toEqual([]);
      });

      it('handles special characters in search text safely', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: "'; DROP TABLE operations; --" };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        // Should use parameterized query, not string interpolation
        const params = queryAll.mock.calls[0][1];
        expect(params).toContain("%'; drop table operations; --%");
      });

      it('does not use DISTINCT — the JOINs cannot duplicate a row', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: 'test' };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        // All four joins are LEFT JOINs onto a primary key (accounts.id,
        // categories.id), so each matches at most one row and no operation can
        // be duplicated. The DISTINCT this test used to assert removed nothing
        // and cost a temp b-tree over every column of every result row.
        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).not.toContain('DISTINCT');
        expect(sqlCall).toContain('SELECT o.*');
      });

      it('includes parent category JOIN for hierarchy-aware text search', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: 'путешествия' };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('LEFT JOIN categories c ON o.category_id = c.id');
        expect(sqlCall).toContain('LEFT JOIN categories pc ON c.parent_id = pc.id');
      });

      it('Cyrillic parent category name search passes lowercase term to SEARCH_NORM', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: 'Транспорт' };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const params = queryAll.mock.calls[0][1];
        expect(params).toContain('%транспорт%');
        expect(params).not.toContain('%Транспорт%');
      });

      it('orders results by date DESC and created_at DESC', async () => {
        queryAll.mockResolvedValue([]);

        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', {});

        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).toContain('ORDER BY o.date DESC, o.created_at DESC');
      });
    });

    describe('getNextOldestFilteredOperation', () => {
      it('finds next operation before given date matching filters', async () => {
        const mockOperation = {
          id: 1,
          type: 'expense',
          amount: '100',
          account_id: 'acc1',
          date: '2025-12-01',
          created_at: '2025-12-01T10:00:00Z',
        };
        queryFirst.mockResolvedValue(mockOperation);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

        expect(queryFirst).toHaveBeenCalled();
        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('WHERE o.date < ?');
        expect(sqlCall).toContain('LIMIT 1');
        expect(result.id).toBe(1);
      });

      it('returns null when no older operations match filters', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = { types: ['expense'] };
        const result = await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

        expect(result).toBeNull();
      });

      it('applies same filters as getFilteredOperationsByWeekFromDate', async () => {
        queryFirst.mockResolvedValue(null);

        const filters = {
          types: ['expense'],
          accountIds: ['acc1'],
          searchText: 'test',
        };
        await OperationsDB.getNextOldestFilteredOperation('2025-12-05', filters);

        const sqlCall = queryFirst.mock.calls[0][0];
        expect(sqlCall).toContain('o.type IN (?)');
        expect(sqlCall).toContain('o.account_id IN (?)');
        expect(sqlCall).toContain('SEARCH_NORM(o.description) LIKE ?');
      });
    });

    describe('getFilteredOperationsByWeekOffset', () => {
      it('calculates date from week offset and calls getFilteredOperationsByWeekFromDate', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { types: ['expense'] };
        await OperationsDB.getFilteredOperationsByWeekOffset(0, filters);

        expect(queryAll).toHaveBeenCalled();
      });

      it('handles week offset 0 (current week)', async () => {
        queryAll.mockResolvedValue([]);

        const filters = {};
        await OperationsDB.getFilteredOperationsByWeekOffset(0, filters);

        expect(queryAll).toHaveBeenCalled();
        const params = queryAll.mock.calls[0][1];
        expect(params).toHaveLength(2); // startDate and endDate
      });

      it('handles week offset 1 (previous week)', async () => {
        queryAll.mockResolvedValue([]);

        const filters = {};
        await OperationsDB.getFilteredOperationsByWeekOffset(1, filters);

        expect(queryAll).toHaveBeenCalled();
      });
    });

    describe('Regression Tests', () => {
      it('handles empty filters object gracefully', async () => {
        queryAll.mockResolvedValue([]);

        const result = await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', {});

        expect(result).toEqual([]);
        expect(queryAll).toHaveBeenCalled();
      });

      it('handles null/undefined filter values', async () => {
        queryAll.mockResolvedValue([]);

        const filters = {
          types: null,
          accountIds: undefined,
          searchText: null,
          amountRange: { min: null, max: null },
        };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        expect(queryAll).toHaveBeenCalled();
      });

      it('handles empty arrays in filters', async () => {
        queryAll.mockResolvedValue([]);

        const filters = {
          types: [],
          accountIds: [],
          categoryIds: [],
        };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        const sqlCall = queryAll.mock.calls[0][0];
        // Empty arrays should not add WHERE clauses
        expect(sqlCall).not.toContain('o.type IN ()');
      });

      it('handles whitespace-only search text', async () => {
        queryAll.mockResolvedValue([]);

        const filters = { searchText: '   ' };
        await OperationsDB.getFilteredOperationsByWeekFromDate('2025-12-05', filters);

        // Should trim and skip search
        const sqlCall = queryAll.mock.calls[0][0];
        expect(sqlCall).not.toContain('o.description LIKE ?');
      });
    });
  });

  describe('getMonthlySpendingByCategories', () => {
    it('returns monthly totals as Decimal-safe strings, aggregated in app code', async () => {
      // DB returns individual rows with month + amount (no SQL-level GROUP BY/SUM)
      const mockResults = [
        { month: 1, amount: '100.25' },
        { month: 1, amount: '50.25' },
        { month: 3, amount: '200.0' },
        { month: 6, amount: '75.25' },
      ];
      queryAll.mockResolvedValue(mockResults);

      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1', 'cat2']);

      expect(queryAll).toHaveBeenCalled();
      expect(result).toEqual([
        { month: 1, total: '150.5' },
        { month: 3, total: '200' },
        { month: 6, total: '75.25' },
      ]);
    });

    it('filters by currency correctly', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlySpendingByCategories('EUR', 2024, ['cat1']);

      const params = queryAll.mock.calls[0][1];
      expect(params[0]).toBe('EUR');
    });

    it('filters by year correctly', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlySpendingByCategories('USD', 2023, ['cat1']);

      const params = queryAll.mock.calls[0][1];
      expect(params[1]).toBe('2023-01-01');
      expect(params[2]).toBe('2023-12-31');
    });

    it('returns empty array when no matches', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1']);

      expect(result).toEqual([]);
    });

    it('handles multiple category IDs', async () => {
      queryAll.mockResolvedValue([{ month: 5, amount: '100' }]);

      await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1', 'cat2', 'cat3']);

      const sql = queryAll.mock.calls[0][0];
      expect(sql).toContain('IN (?,?,?)');
      const params = queryAll.mock.calls[0][1];
      expect(params).toContain('cat1');
      expect(params).toContain('cat2');
      expect(params).toContain('cat3');
    });

    it('groups by month correctly using app-side accumulation', async () => {
      const mockResults = [
        { month: 1, amount: '100' },
        { month: 2, amount: '200' },
        { month: 12, amount: '300' },
      ];
      queryAll.mockResolvedValue(mockResults);

      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1']);

      expect(result).toHaveLength(3);
      expect(result[0].month).toBe(1);
      expect(result[1].month).toBe(2);
      expect(result[2].month).toBe(12);
    });

    it('returns empty array when categoryIds is empty', async () => {
      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, []);

      expect(queryAll).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });

    it('returns empty array when categoryIds is null', async () => {
      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, null);

      expect(queryAll).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });

    it('returns empty array when categoryIds is undefined', async () => {
      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, undefined);

      expect(queryAll).not.toHaveBeenCalled();
      expect(result).toEqual([]);
    });

    it('handles database errors gracefully', async () => {
      queryAll.mockRejectedValue(new Error('Database error'));

      await expect(
        OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1']),
      ).rejects.toThrow('Database error');
    });

    it('accumulates per-month totals using Currency.add for Decimal-safe arithmetic', async () => {
      queryAll.mockResolvedValue([
        { month: 1, amount: '100' },
        { month: 1, amount: '50.5' },
        { month: 2, amount: '200' },
      ]);

      const result = await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1']);

      // Two rows for month 1 are accumulated; month 2 stays separate
      expect(result).toHaveLength(2);
      expect(result[0].month).toBe(1);
      expect(result[1].month).toBe(2);
      // Verify Currency.add was called for accumulation (precision comes from real Decimal.js impl)
      expect(Currency.add).toHaveBeenCalled();
    });

    it('uses correct SQL query structure', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlySpendingByCategories('USD', 2024, ['cat1']);

      const sql = queryAll.mock.calls[0][0];
      expect(sql).toContain("o.type = 'expense'");
      expect(sql).toContain('a.currency = ?');
      expect(sql).toContain('o.category_id IN');
      expect(sql).toContain('ORDER BY month ASC');
    });
  });

  describe('initializeDefaultOperationsInTx', () => {
    beforeEach(() => {
      // Reset mocks for these tests
      AccountsDB.getAllAccounts.mockReset();
      getDefaultOperations.mockReset();

      // Mock balance history update (called within transaction)
      mockDb.getFirstAsync.mockImplementation(async (sql, params) => {
        if (sql.includes('SELECT balance FROM accounts')) {
          return { balance: '1000' };
        }
        return null;
      });
    });

    it('skips initialization when no accounts exist', async () => {
      AccountsDB.getAllAccounts.mockResolvedValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(AccountsDB.getAllAccounts).toHaveBeenCalled();
      expect(getDefaultOperations).not.toHaveBeenCalled();
    });

    it('skips initialization when accounts is null', async () => {
      AccountsDB.getAllAccounts.mockResolvedValue(null);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(getDefaultOperations).not.toHaveBeenCalled();
    });

    it('uses first visible account as primary', async () => {
      const accounts = [
        { id: 1, name: 'First', hidden: 0 },
        { id: 2, name: 'Second', hidden: 0 },
      ];
      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(getDefaultOperations).toHaveBeenCalledWith(1, 2);
    });

    it('uses second visible account for transfers', async () => {
      const accounts = [
        { id: 1, name: 'First', hidden: 0 },
        { id: 2, name: 'Second', hidden: 0 },
        { id: 3, name: 'Third', hidden: 0 },
      ];
      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(getDefaultOperations).toHaveBeenCalledWith(1, 2);
    });

    it('passes null as secondary when only one visible account', async () => {
      const accounts = [
        { id: 1, name: 'First', hidden: 0 },
      ];
      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(getDefaultOperations).toHaveBeenCalledWith(1, null);
    });

    it('skips hidden accounts when selecting primary', async () => {
      const accounts = [
        { id: 1, name: 'Hidden', hidden: 1 },
        { id: 2, name: 'Visible', hidden: 0 },
      ];
      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      expect(getDefaultOperations).toHaveBeenCalledWith(2, null);
    });

    it('falls back to first account when all accounts are hidden', async () => {
      const accounts = [
        { id: 1, name: 'Hidden1', hidden: 1 },
        { id: 2, name: 'Hidden2', hidden: 1 },
      ];
      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue([]);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      // Falls back to first account when no visible accounts
      expect(getDefaultOperations).toHaveBeenCalledWith(1, null);
    });

    it('creates operations for each default operation', async () => {
      const accounts = [
        { id: 1, name: 'Main', hidden: 0 },
        { id: 2, name: 'Savings', hidden: 0 },
      ];
      const defaultOps = [
        { type: 'income', amount: '2500', accountId: 1, categoryId: 'income-salary', date: '2025-01-15' },
        { type: 'expense', amount: '25.50', accountId: 1, categoryId: 'expense-food', date: '2025-01-15' },
        { type: 'transfer', amount: '100', accountId: 1, toAccountId: 2, categoryId: null, date: '2025-01-15' },
      ];

      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue(defaultOps);

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      // All of them in the transaction of the caller, none in one of its own
      const inserts = mockDb.runAsync.mock.calls.filter(([sql]) => sql.includes('INSERT INTO operations'));
      expect(inserts.map(([, [type]]) => type)).toEqual(['income', 'expense', 'transfer']);
      expect(executeTransaction).not.toHaveBeenCalled();
    });

    it('throws error on database failure', async () => {
      AccountsDB.getAllAccounts.mockRejectedValue(new Error('Database error'));

      await expect(OperationsDB.initializeDefaultOperationsInTx(mockDb)).rejects.toThrow('Database error');
    });

    it('handles operation creation failure', async () => {
      const accounts = [{ id: 1, name: 'Main', hidden: 0 }];
      const defaultOps = [{ type: 'expense', amount: '25', accountId: 1, categoryId: 'cat1', date: '2025-01-15' }];

      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue(defaultOps);
      mockDb.runAsync.mockRejectedValue(new Error('Insert failed'));

      await expect(OperationsDB.initializeDefaultOperationsInTx(mockDb)).rejects.toThrow('Insert failed');
    });

    it('updates account balances via createOperationInTx', async () => {
      const accounts = [{ id: 1, name: 'Main', hidden: 0, balance: '1000' }];
      const defaultOps = [
        { type: 'income', amount: '500', accountId: 1, categoryId: 'income-salary', date: '2025-01-15' },
      ];

      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue(defaultOps);

      // Mock for balance lookup and update within transaction
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      const balanceUpdate = mockDb.runAsync.mock.calls.find(([sql]) => sql.startsWith('UPDATE accounts SET balance'));
      expect(balanceUpdate[1]).toEqual(['1500', expect.any(String), 1]);
    });

    it('updates balance history via createOperationInTx', async () => {
      const accounts = [{ id: 1, name: 'Main', hidden: 0 }];
      const defaultOps = [
        { type: 'expense', amount: '50', accountId: 1, categoryId: 'expense-food', date: '2025-01-15' },
      ];

      AccountsDB.getAllAccounts.mockResolvedValue(accounts);
      getDefaultOperations.mockReturnValue(defaultOps);
      mockDb.getFirstAsync.mockResolvedValue({ balance: '1000' });

      await OperationsDB.initializeDefaultOperationsInTx(mockDb);

      // createOperationInTx updates balance history via updateTodayBalance
      expect(mockDb.runAsync).toHaveBeenCalled();
      // Check that INSERT OR REPLACE for balance history was called
      const calls = mockDb.runAsync.mock.calls;
      const balanceHistoryCall = calls.find(call =>
        call[0].includes('accounts_balance_history'),
      );
      expect(balanceHistoryCall).toBeDefined();
    });
  });

  describe('getTopTransferTargetAccounts', () => {
    it('returns top transfer target accounts ordered by frequency', async () => {
      queryAll.mockResolvedValue([
        { to_account_id: 'acc-2', count: 5 },
        { to_account_id: 'acc-3', count: 3 },
      ]);

      const result = await OperationsDB.getTopTransferTargetAccounts(3);

      expect(queryAll).toHaveBeenCalledWith(
        expect.stringContaining("type = 'transfer'"),
        expect.arrayContaining([3]),
      );
      expect(result).toEqual([
        { accountId: 'acc-2', count: 5 },
        { accountId: 'acc-3', count: 3 },
      ]);
    });

    it('returns empty array when no transfer history', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getTopTransferTargetAccounts(3);

      expect(result).toEqual([]);
    });

    it('returns empty array when queryAll returns null', async () => {
      queryAll.mockResolvedValue(null);

      const result = await OperationsDB.getTopTransferTargetAccounts(3);

      expect(result).toEqual([]);
    });

    it('uses default limit of 3', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getTopTransferTargetAccounts();

      expect(queryAll).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([3]),
      );
    });

    it('queries last 90 days', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getTopTransferTargetAccounts(3);

      const callArgs = queryAll.mock.calls[0];
      const sql = callArgs[0];
      expect(sql).toContain('date >= ?');
      expect(sql).toContain('date <= ?');
      expect(sql).toContain('to_account_id IS NOT NULL');
    });

    it('throws on database error', async () => {
      queryAll.mockRejectedValue(new Error('DB error'));

      await expect(OperationsDB.getTopTransferTargetAccounts(3)).rejects.toThrow('DB error');
    });
  });

  describe('getDistinctDescriptions', () => {
    it('returns descriptions ordered by frequency', async () => {
      queryAll.mockResolvedValue([
        { description: 'Coffee' },
        { description: 'Groceries' },
        { description: 'Rent' },
      ]);

      const result = await OperationsDB.getDistinctDescriptions();

      expect(result).toEqual(['Coffee', 'Groceries', 'Rent']);
    });

    it('returns empty array when no descriptions exist', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getDistinctDescriptions();

      expect(result).toEqual([]);
    });

    it('queries with GROUP BY, ORDER BY COUNT and applies limit', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getDistinctDescriptions(50);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('GROUP BY description');
      expect(sql).toContain('COUNT(*)');
      expect(sql).toContain('LIMIT ?');
      expect(sql).toContain("description IS NOT NULL AND description != ''");
      expect(sql).toContain("description NOT LIKE '[MoneyOK]%'");
      expect(params).toEqual([50]);
    });

    it('uses default limit of 100', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getDistinctDescriptions();

      const [, params] = queryAll.mock.calls[0];
      expect(params).toEqual([100]);
    });

    it('throws on database error', async () => {
      queryAll.mockRejectedValue(new Error('DB error'));

      await expect(OperationsDB.getDistinctDescriptions()).rejects.toThrow('DB error');
    });

    it('prioritises same-category descriptions when categoryId is provided', async () => {
      queryAll.mockResolvedValue([
        { description: 'Coffee' },
        { description: 'Groceries' },
      ]);

      const result = await OperationsDB.getDistinctDescriptions(100, 'cat-1');

      expect(result).toEqual(['Coffee', 'Groceries']);
      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('CASE WHEN category_id = ?');
      expect(params).toEqual(['cat-1', 100]);
    });

    it('sorts same-category descriptions by closest amount when both categoryId and amount are provided', async () => {
      queryAll.mockResolvedValue([
        { description: 'Coffee' },
        { description: 'Groceries' },
      ]);

      const result = await OperationsDB.getDistinctDescriptions(100, 'cat-1', 25.5);

      expect(result).toEqual(['Coffee', 'Groceries']);
      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('ABS(CAST(amount AS REAL) - ?)');
      expect(params).toEqual(['cat-1', 'cat-1', 25.5, 100]);
    });

    it('skips amount sort when amount is null even if categoryId is set', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getDistinctDescriptions(100, 'cat-1', null);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).not.toContain('ABS(CAST(amount AS REAL)');
      expect(params).toEqual(['cat-1', 100]);
    });

    it('uses frequency-only ordering when no categoryId is provided', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getDistinctDescriptions(100, null);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).not.toContain('CASE WHEN');
      expect(params).toEqual([100]);
    });
  });

  describe('Enum validation in mapOperationFields', () => {
    const validRow = (overrides = {}) => ({
      id: 1,
      type: 'expense',
      amount: '50',
      account_id: 10,
      category_id: 'cat-1',
      to_account_id: null,
      date: '2026-01-01',
      created_at: '2026-01-01T00:00:00Z',
      description: null,
      exchange_rate: null,
      destination_amount: null,
      source_currency: null,
      destination_currency: null,
      ...overrides,
    });

    it('returns mapped operation for each valid type', async () => {
      for (const type of ['expense', 'income', 'transfer']) {
        queryAll.mockResolvedValue([validRow({ type })]);
        const result = await OperationsDB.getAllOperations();
        expect(result).toHaveLength(1);
        expect(result[0].type).toBe(type);
      }
    });

    it('filters out operations with an invalid type from array results', async () => {
      queryAll.mockResolvedValue([
        validRow({ id: 1, type: 'expense' }),
        validRow({ id: 2, type: 'invalid_type' }),
        validRow({ id: 3, type: 'income' }),
      ]);

      const result = await OperationsDB.getAllOperations();

      expect(result).toHaveLength(2);
      expect(result.map(op => op.id)).toEqual([1, 3]);
    });

    it('returns null for a single operation with an invalid type', async () => {
      queryFirst.mockResolvedValue(validRow({ type: 'bad_type' }));

      const result = await OperationsDB.getOperationById(99);

      expect(result).toBeNull();
    });

    it('filters out all operations when all have invalid types', async () => {
      queryAll.mockResolvedValue([
        validRow({ id: 1, type: '' }),
        validRow({ id: 2, type: 'EXPENSE' }),
        validRow({ id: 3, type: null }),
      ]);

      const result = await OperationsDB.getAllOperations();

      expect(result).toHaveLength(0);
    });

    it('preserves all operations when all have valid types', async () => {
      queryAll.mockResolvedValue([
        validRow({ id: 1, type: 'expense' }),
        validRow({ id: 2, type: 'income' }),
        validRow({ id: 3, type: 'transfer' }),
      ]);

      const result = await OperationsDB.getAllOperations();

      expect(result).toHaveLength(3);
    });
  });

  describe('getMonthlyTotalsHistoryByCategories', () => {
    it('filters by the given category ids', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', ['cat-food', 'cat-groceries']);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('o.category_id IN (?,?)');
      expect(params).toEqual(['expense', 'USD', expect.any(String), expect.any(String), 'cat-food', 'cat-groceries']);
    });

    it('drops the category filter entirely when categoryIds is null', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null);

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).not.toContain('category_id');
      expect(params).toEqual(['expense', 'USD', expect.any(String), expect.any(String)]);
    });

    it('sums every expense, including uncategorised ones, when categoryIds is null', async () => {
      queryAll.mockResolvedValue([
        { year_month: '2026-07', amount: '10', currency: 'USD' },
        { year_month: '2026-07', amount: '5.50', currency: 'USD' },
        { year_month: '2026-06', amount: '3', currency: 'USD' },
      ]);

      const result = await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null);

      expect(result).toEqual([
        { yearMonth: '2026-06', total: '3' },
        { yearMonth: '2026-07', total: '15.5' },
      ]);
    });

    it('returns an empty result for an empty category list without querying', async () => {
      queryAll.mockResolvedValue([]);

      const result = await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', []);

      expect(result).toEqual([]);
      expect(queryAll).not.toHaveBeenCalled();
    });

    it('starts at the given month so the chart can reach back past a year', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null, false, '2019-03');

      const [, params] = queryAll.mock.calls[0];
      expect(params[2]).toBe('2019-03-01');
    });

    it('falls back to the rolling 12-month window when no start month is given', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null);

      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      const [, params] = queryAll.mock.calls[0];
      expect(params[2]).toBe(
        `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`,
      );
    });

    it('sums the income side when asked for it', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null, false, null, 'income');

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('o.type = ?');
      expect(params[0]).toBe('income');
    });

    it('falls back to expenses for an unrecognised operation type', async () => {
      queryAll.mockResolvedValue([]);

      await OperationsDB.getMonthlyTotalsHistoryByCategories('USD', null, false, null, 'transfer');

      const [, params] = queryAll.mock.calls[0];
      expect(params[0]).toBe('expense');
    });
  });

  describe('getEarliestTrendMonth', () => {
    it('returns the month of the oldest chart-visible expense or income', async () => {
      queryAll.mockResolvedValue([{ year_month: '2021-04' }]);

      const result = await OperationsDB.getEarliestTrendMonth();

      const [sql] = queryAll.mock.calls[0];
      expect(sql).toContain("o.type IN ('expense', 'income')");
      // No category, currency or type filter: every trend series has to be built
      // over the same window or they cannot be compared month against month.
      expect(sql).not.toContain('category_id');
      expect(sql).not.toContain('a.currency = ?');
      expect(result).toBe('2021-04');
    });

    it('returns null when the ledger holds nothing at all', async () => {
      queryAll.mockResolvedValue([{ year_month: null }]);

      expect(await OperationsDB.getEarliestTrendMonth()).toBeNull();
    });
  });

  describe('getDailyExpenseTotals', () => {
    it('sums each day, with getTotalExpenses’ filters', async () => {
      queryAll.mockResolvedValue([
        { day: '2025-12-01', amount: '10.50' },
        { day: '2025-12-01', amount: '20.25' },
        { day: '2025-12-03', amount: '50' },
      ]);

      const result = await OperationsDB.getDailyExpenseTotals('acc1', '2025-12-01', '2025-12-31');

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain("type = 'expense'");
      expect(sql).toContain('is_shadow');
      expect(sql).toContain('exclude_from_avg');
      // date() trims an imported timestamp to its day (#773).
      expect(sql).toContain('date(o.date) AS day');
      expect(params).toEqual(['acc1', '2025-12-01', '2025-12-31']);
      expect(result).toEqual({ '2025-12-01': '30.75', '2025-12-03': '50' });
    });

    it('is empty with nothing spent, and passes a failed read on', async () => {
      queryAll.mockResolvedValue(null);
      expect(await OperationsDB.getDailyExpenseTotals('acc1', '2025-12-01', '2025-12-31')).toEqual({});

      queryAll.mockRejectedValue(new Error('locked'));
      await expect(OperationsDB.getDailyExpenseTotals('acc1', '2025-12-01', '2025-12-31')).rejects.toThrow('locked');
    });
  });

  describe('getFirstOperationDate', () => {
    it('returns the day of the account\'s first operation, either side of a transfer', async () => {
      queryAll.mockResolvedValue([{ first_date: '2024-05-10' }]);

      const result = await OperationsDB.getFirstOperationDate('acc1');

      const [sql, params] = queryAll.mock.calls[0];
      expect(sql).toContain('account_id = ? OR to_account_id = ?');
      // date() trims an imported timestamp to its day before MIN compares (#773).
      expect(sql).toContain('MIN(date(date))');
      expect(params).toEqual(['acc1', 'acc1']);
      expect(result).toBe('2024-05-10');
    });

    it('returns null for an account with no operations', async () => {
      queryAll.mockResolvedValue([{ first_date: null }]);

      expect(await OperationsDB.getFirstOperationDate('acc1')).toBeNull();
    });
  });
});

// A label filter is matched exactly in JS (OperationsDataContext); SQL narrows
// the scan by the label's words and must never drop a row the JS match keeps.
describe('OperationsDB - label filter prefilter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    isSearchNormAvailable.mockReturnValue(true);
    queryAll.mockResolvedValue([]);
  });

  const likesOn = (sql) => (sql.match(/SEARCH_NORM\(o\.description\) LIKE \? ESCAPE '\\'/g) || []).length;

  it('narrows by every word of the label, folded like the text search', async () => {
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['Кофе  Зёрна'] });

    const [sql, params] = queryAll.mock.calls[0];
    expect(likesOn(sql)).toBe(2);
    expect(params).toEqual(['%кофе%', '%зерна%']);
  });

  it('takes the words of any one label (labels combine with OR)', async () => {
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['coffee beans', 'Starbucks'] });

    const [sql, params] = queryAll.mock.calls[0];
    const like = "SEARCH_NORM(o.description) LIKE ? ESCAPE '\\'";
    expect(sql).toContain(`AND ((${like} AND ${like}) OR (${like}))`);
    expect(params).toEqual(['%coffee%', '%beans%', '%starbucks%']);
  });

  it('asks for a repeated word once', async () => {
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['coffee beans Coffee'] });
    expect(queryAll.mock.calls[0][1]).toEqual(['%coffee%', '%beans%']);
  });

  it('matches LIKE wildcards in a label literally', async () => {
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['50%_off'] });
    expect(queryAll.mock.calls[0][1]).toEqual(['%50\\%\\_off%']);
  });

  it('leaves a word SQL cannot fold like JS to the JS pass', async () => {
    // SQL's LOWER() folds ASCII only, and the REPLACE chain the Russian alphabet:
    // "Ärzte" stored as "ÄRZTE" would not match "%ärzte%", so it narrows nothing.
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['Ärzte Berlin'] });

    const [sql, params] = queryAll.mock.calls[0];
    expect(likesOn(sql)).toBe(1);
    expect(params).toEqual(['%berlin%']);
  });

  it('narrows nothing when one of the labels has no word SQL can fold', async () => {
    // A row carrying only "Սուրճ" would be lost if the other label narrowed the scan.
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['Berlin', 'Սուրճ'] });

    const [sql, params] = queryAll.mock.calls[0];
    expect(likesOn(sql)).toBe(0);
    expect(params).toEqual([]);
  });

  it('narrows nothing without labels', async () => {
    await OperationsDB.getFilteredOperationsAllDates({ labels: [] });
    const [sql, params] = queryAll.mock.calls[0];
    expect(likesOn(sql)).toBe(0);
    expect(params).toEqual([]);
  });

  it('uses the inline fold where SEARCH_NORM is not registered', async () => {
    isSearchNormAvailable.mockReturnValue(false);
    await OperationsDB.getFilteredOperationsAllDates({ labels: ['Кофе'] });

    const [sql, params] = queryAll.mock.calls[0];
    expect(sql).not.toContain('SEARCH_NORM(');
    expect(sql).toContain('LOWER(o.description)');
    expect(params).toEqual(['%кофе%']);
  });
});
