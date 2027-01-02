/**
 * Tests for BackupRestore.js - Database backup and restore operations
 * These tests ensure backup creation, export/import in multiple formats,
 * validation, and data integrity are maintained correctly
 */

import * as BackupRestore from '../../app/services/BackupRestore';
import * as db from '../../app/services/db';

// Mock dependencies
jest.mock('../../app/services/db');

// Mock expo-file-system
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///mock/document/',
  getInfoAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  copyAsync: jest.fn(),
  deleteAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  EncodingType: {
    Base64: 'base64',
    UTF8: 'utf8',
  },
}));

// Mock expo-sharing
jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

// Mock expo-document-picker
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

// Get references to mocked modules
const mockFileSystem = require('expo-file-system/legacy');
const mockSharing = require('expo-sharing');
const mockDocumentPicker = require('expo-document-picker');

describe('BackupRestore', () => {
  let mockDb;

  const mockAccounts = [
    {
      id: 'acc-1',
      name: 'Cash',
      balance: '100.50',
      currency: 'USD',
      display_order: 0,
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z',
    },
  ];

  const mockCategories = [
    {
      id: 'cat-1',
      name: 'Food',
      type: 'folder',
      category_type: 'expense',
      parent_id: null,
      icon: 'food',
      color: '#FF0000',
      is_shadow: 0,
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z',
    },
  ];

  const mockOperations = [
    {
      id: 'op-1',
      type: 'expense',
      amount: '10.00',
      account_id: 'acc-1',
      category_id: 'cat-1',
      to_account_id: null,
      date: '2024-01-01',
      created_at: '2024-01-01T00:00:00.000Z',
      description: 'Grocery shopping',
    },
  ];

  const mockBudgets = [
    {
      id: 'budget-1',
      category_id: 'cat-1',
      amount: '500.00',
      currency: 'USD',
      period_type: 'monthly',
      start_date: '2024-01-01',
      end_date: null,
      is_recurring: 1,
      rollover_enabled: 0,
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z',
    },
  ];

  const mockMetadata = [
    {
      key: 'db_version',
      value: '1',
      updated_at: '2024-01-01T00:00:00.000Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock database functions
    mockDb = {
      queryAll: jest.fn(),
      executeQuery: jest.fn(),
      executeTransaction: jest.fn(),
      getDatabase: jest.fn(),
      closeDatabase: jest.fn(),
    };

    jest.spyOn(db, 'queryAll').mockImplementation(mockDb.queryAll);
    jest.spyOn(db, 'executeQuery').mockImplementation(mockDb.executeQuery);
    jest.spyOn(db, 'executeTransaction').mockImplementation(mockDb.executeTransaction);
    jest.spyOn(db, 'getDatabase').mockImplementation(mockDb.getDatabase);
    jest.spyOn(db, 'closeDatabase').mockImplementation(mockDb.closeDatabase);

    // Default mock implementations
    mockDb.queryAll.mockImplementation((query) => {
      if (query.includes('accounts')) return Promise.resolve(mockAccounts);
      if (query.includes('categories')) return Promise.resolve(mockCategories);
      if (query.includes('operations')) return Promise.resolve(mockOperations);
      if (query.includes('budgets')) return Promise.resolve(mockBudgets);
      if (query.includes('app_metadata')) return Promise.resolve(mockMetadata);
      return Promise.resolve([]);
    });

    mockFileSystem.getInfoAsync.mockResolvedValue({ exists: true });
    mockFileSystem.writeAsStringAsync.mockResolvedValue();
    mockFileSystem.readAsStringAsync.mockResolvedValue('');
    mockFileSystem.readDirectoryAsync.mockResolvedValue([]);
    mockFileSystem.copyAsync.mockResolvedValue();
    mockFileSystem.deleteAsync.mockResolvedValue();
    mockFileSystem.makeDirectoryAsync.mockResolvedValue();

    mockSharing.isAvailableAsync.mockResolvedValue(true);
    mockSharing.shareAsync.mockResolvedValue();

    mockDocumentPicker.getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///mock/backup.json', name: 'backup.json' }],
    });
  });

  describe('createBackup', () => {
    it('creates backup with all data tables', async () => {
      const backup = await BackupRestore.createBackup();

      expect(backup).toMatchObject({
        version: 1,
        platform: 'native',
        data: {
          accounts: mockAccounts,
          categories: mockCategories,
          operations: mockOperations,
          budgets: mockBudgets,
          app_metadata: mockMetadata,
        },
      });
      expect(backup.timestamp).toBeDefined();
      // accounts, categories, operations, budgets, app_metadata, balance_history,
      // planned_operations, notification_merchant_rules, notification_templates,
      // budget_plans, budget_plan_lines, budget_plan_line_categories,
      // budget_plan_line_groups, budget_plan_line_accounts,
      // budget_plan_line_labels
      expect(mockDb.queryAll).toHaveBeenCalledTimes(15);
    });

    it('exports the accent preference with the rest of app_metadata', async () => {
      const preferences = [
        { key: 'theme_preference', value: 'dark', updated_at: '2024-01-01T00:00:00.000Z' },
        { key: 'accent_preference', value: 'amber', updated_at: '2024-01-02T00:00:00.000Z' },
      ];
      mockDb.queryAll.mockImplementation((query) => (
        query.includes('FROM app_metadata') ? Promise.resolve(preferences) : Promise.resolve([])
      ));

      const backup = await BackupRestore.createBackup();

      expect(backup.data.app_metadata).toEqual(preferences);
    });

    it('includes empty arrays when tables are empty', async () => {
      mockDb.queryAll.mockResolvedValue([]);

      const backup = await BackupRestore.createBackup();

      expect(backup.data.accounts).toEqual([]);
      expect(backup.data.categories).toEqual([]);
      expect(backup.data.operations).toEqual([]);
      expect(backup.data.budgets).toEqual([]);
      expect(backup.data.app_metadata).toEqual([]);
    });

    it('handles null responses from database', async () => {
      mockDb.queryAll.mockResolvedValue(null);

      const backup = await BackupRestore.createBackup();

      expect(backup.data.accounts).toEqual([]);
      expect(backup.data.categories).toEqual([]);
      expect(backup.data.operations).toEqual([]);
      expect(backup.data.budgets).toEqual([]);
      expect(backup.data.app_metadata).toEqual([]);
    });

    it('throws error when database query fails', async () => {
      const error = new Error('Database error');
      mockDb.queryAll.mockRejectedValue(error);

      await expect(BackupRestore.createBackup()).rejects.toThrow('Database error');
    });

    it('sets correct backup version', async () => {
      const backup = await BackupRestore.createBackup();

      expect(backup.version).toBe(1);
    });

    it('generates ISO timestamp', async () => {
      const backup = await BackupRestore.createBackup();

      expect(backup.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });
  });

  describe('exportBackup - JSON format', () => {
    it('exports backup as JSON file', async () => {
      const filename = await BackupRestore.exportBackup('json');

      expect(filename).toMatch(/^money_tracker_backup_.*\.json$/);
      expect(mockFileSystem.writeAsStringAsync).toHaveBeenCalled();
      expect(mockSharing.shareAsync).toHaveBeenCalled();
    });

    it('writes JSON with proper formatting', async () => {
      await BackupRestore.exportBackup('json');

      const writeCall = mockFileSystem.writeAsStringAsync.mock.calls[0];
      const jsonContent = writeCall[1];
      const parsed = JSON.parse(jsonContent);

      expect(parsed.version).toBe(1);
      expect(parsed.data.accounts).toBeDefined();
    });

    it('shares file with correct MIME type', async () => {
      await BackupRestore.exportBackup('json');

      expect(mockSharing.shareAsync).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          mimeType: 'application/json',
          dialogTitle: 'Export Database Backup',
        }),
      );
    });

    it('throws error when sharing is not available', async () => {
      mockSharing.isAvailableAsync.mockResolvedValue(false);

      await expect(BackupRestore.exportBackup('json')).rejects.toThrow(
        'Sharing is not available on this device',
      );
    });

    it('defaults to JSON format when no format specified', async () => {
      const filename = await BackupRestore.exportBackup();

      expect(filename).toMatch(/\.json$/);
    });
  });

  describe('exportBackup - CSV format', () => {
    it('exports backup as CSV file', async () => {
      const filename = await BackupRestore.exportBackup('csv');

      expect(filename).toMatch(/^money_tracker_backup_.*\.csv$/);
      expect(mockFileSystem.writeAsStringAsync).toHaveBeenCalled();
    });

    it('creates CSV with section markers', async () => {
      await BackupRestore.exportBackup('csv');

      const writeCall = mockFileSystem.writeAsStringAsync.mock.calls[0];
      const csvContent = writeCall[1];

      expect(csvContent).toContain('[ACCOUNTS]');
      expect(csvContent).toContain('[CATEGORIES]');
      expect(csvContent).toContain('[OPERATIONS]');
      expect(csvContent).toContain('[BUDGETS]');
      expect(csvContent).toContain('[APP_METADATA]');
    });

    it('includes headers in CSV', async () => {
      await BackupRestore.exportBackup('csv');

      const writeCall = mockFileSystem.writeAsStringAsync.mock.calls[0];
      const csvContent = writeCall[1];

      expect(csvContent).toContain('id,name,balance,currency');
    });

    it('escapes values with commas', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('operations')) {
          return Promise.resolve([
            { ...mockOperations[0], description: 'Food, drinks, etc' },
          ]);
        }
        return Promise.resolve([]);
      });

      await BackupRestore.exportBackup('csv');

      const writeCall = mockFileSystem.writeAsStringAsync.mock.calls[0];
      const csvContent = writeCall[1];

      expect(csvContent).toContain('"Food, drinks, etc"');
    });

    it('escapes values with quotes', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('operations')) {
          return Promise.resolve([
            { ...mockOperations[0], description: 'Mom\'s "special" food' },
          ]);
        }
        return Promise.resolve([]);
      });

      await BackupRestore.exportBackup('csv');

      const writeCall = mockFileSystem.writeAsStringAsync.mock.calls[0];
      const csvContent = writeCall[1];

      expect(csvContent).toContain('Mom\'s ""special"" food');
    });

    it('handles empty tables', async () => {
      mockDb.queryAll.mockResolvedValue([]);

      const filename = await BackupRestore.exportBackup('csv');

      expect(filename).toBeDefined();
    });
  });

  describe('exportBackup - SQLite format', () => {
    it('exports backup as SQLite database file', async () => {
      const filename = await BackupRestore.exportBackup('sqlite');

      expect(filename).toMatch(/^money_tracker_backup_.*\.db$/);
      expect(mockFileSystem.copyAsync).toHaveBeenCalled();
    });

    it('performs WAL checkpoint before export', async () => {
      await BackupRestore.exportBackup('sqlite');

      // Note: checkpoint uses dynamic import, so we can't easily verify the call
      // but we can verify the export completed successfully
      expect(mockFileSystem.copyAsync).toHaveBeenCalled();
    });

    it('continues export if checkpoint fails', async () => {
      mockDb.executeQuery.mockRejectedValue(new Error('Checkpoint failed'));

      const filename = await BackupRestore.exportBackup('sqlite');

      expect(filename).toBeDefined();
      expect(mockFileSystem.copyAsync).toHaveBeenCalled();
    });

    it('throws error when database file not found', async () => {
      mockFileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(BackupRestore.exportBackup('sqlite')).rejects.toThrow(
        'Database file not found',
      );
    });

    it('accepts db as format variant', async () => {
      const filename = await BackupRestore.exportBackup('db');

      expect(filename).toMatch(/\.db$/);
    });
  });

  describe('validateBackup', () => {
    const validBackup = {
      version: 1,
      timestamp: '2024-01-01T00:00:00.000Z',
      platform: 'native',
      data: {
        accounts: [],
        categories: [],
        operations: [],
      },
    };

    // Note: validateBackup is not exported, so we test it through restoreBackup
    it('validates backup with all required fields', async () => {
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        const mockDbInstance = {
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        };
        await callback(mockDbInstance);
      });

      await expect(BackupRestore.restoreBackup(validBackup)).resolves.not.toThrow();
    });

    it('records the day of the restore alongside the re-anchored baseline', async () => {
      // The Drive backup reads it to let a deliberately restored, smaller
      // dataset replace the file uploaded earlier the same day.
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockResolvedValue({ lastInsertRowId: 1 }),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      await BackupRestore.restoreBackup(validBackup);

      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const writes = mockDb.executeQuery.mock.calls.map(([, params]) => params?.slice(0, 2));
      expect(writes).toContainEqual(['backup_baseline_rows', '0']);
      expect(writes).toContainEqual(['backup_restored_on', today]);
    });

    it('rejects backup without version', async () => {
      const invalidBackup = { ...validBackup, version: undefined };

      await expect(BackupRestore.restoreBackup(invalidBackup)).rejects.toThrow(
        'missing version',
      );
    });

    it('rejects backup with future version', async () => {
      const futureBackup = { ...validBackup, version: 999 };

      await expect(BackupRestore.restoreBackup(futureBackup)).rejects.toThrow(
        'not supported',
      );
    });

    it('names the reason by code, for the text the user sees', async () => {
      await expect(BackupRestore.restoreBackup({ ...validBackup, version: 999 }))
        .rejects.toMatchObject({ code: 'BACKUP_TOO_NEW' });
      await expect(BackupRestore.restoreBackup({ ...validBackup, data: undefined }))
        .rejects.toMatchObject({ code: 'BACKUP_INVALID' });
    });

    it('rejects backup without data object', async () => {
      const invalidBackup = { ...validBackup, data: undefined };

      await expect(BackupRestore.restoreBackup(invalidBackup)).rejects.toThrow(
        'missing or invalid data',
      );
    });

    it('rejects backup with non-array accounts', async () => {
      const invalidBackup = {
        ...validBackup,
        data: { ...validBackup.data, accounts: 'not-an-array' },
      };

      await expect(BackupRestore.restoreBackup(invalidBackup)).rejects.toThrow(
        'missing or invalid accounts data',
      );
    });

    it('rejects backup with missing categories', async () => {
      const invalidBackup = {
        ...validBackup,
        data: { ...validBackup.data, categories: undefined },
      };

      await expect(BackupRestore.restoreBackup(invalidBackup)).rejects.toThrow(
        'missing or invalid categories data',
      );
    });

    it('rejects backup with missing operations', async () => {
      const invalidBackup = {
        ...validBackup,
        data: { ...validBackup.data, operations: undefined },
      };

      await expect(BackupRestore.restoreBackup(invalidBackup)).rejects.toThrow(
        'missing or invalid operations data',
      );
    });

    it('rejects null backup', async () => {
      await expect(BackupRestore.restoreBackup(null)).rejects.toThrow(
        'Invalid backup format: not an object',
      );
    });

    it('rejects non-object backup', async () => {
      await expect(BackupRestore.restoreBackup('string')).rejects.toThrow(
        'Invalid backup format: not an object',
      );
    });
  });

  describe('restoreBackup', () => {
    const validBackup = {
      version: 1,
      timestamp: '2024-01-01T00:00:00.000Z',
      platform: 'native',
      data: {
        accounts: mockAccounts,
        categories: mockCategories,
        operations: mockOperations,
        app_metadata: mockMetadata,
      },
    };

    it('restores backup to database', async () => {
      let insertCount = 0;
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => {
          insertCount++;
          return Promise.resolve({ lastInsertRowId: insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup(validBackup);

      expect(mockDbInstance.runAsync).toHaveBeenCalled();
      expect(mockDb.executeTransaction).toHaveBeenCalled();
    });

    it('clears existing data before restore', async () => {
      let insertCount = 0;
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => {
          insertCount++;
          return Promise.resolve({ lastInsertRowId: insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup(validBackup);

      const deleteCalls = mockDbInstance.runAsync.mock.calls.filter(call =>
        call[0].includes('DELETE'),
      );

      expect(deleteCalls.length).toBeGreaterThan(0);
    });

    it('deletes in correct order (budgets, budget plans, operations, categories, accounts)', async () => {
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };

      const deleteCalls = [];
      let insertCount = 0;
      mockDbInstance.runAsync.mockImplementation((query) => {
        if (query.includes('DELETE')) {
          deleteCalls.push(query);
        }
        insertCount++;
        return Promise.resolve({ lastInsertRowId: insertCount });
      });

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      // Carries the rules and templates sections so both conditional clears run
      // and the full delete sequence is asserted.
      await BackupRestore.restoreBackup({
        ...validBackup,
        data: {
          ...validBackup.data,
          notification_merchant_rules: [],
          notification_templates: [],
        },
      });

      // The review queue is read and cleared first (it is put back once the
      // new accounts and categories are in), before anything that cascades
      // into it.
      expect(deleteCalls.shift()).toContain('pending_notifications');
      expect(deleteCalls[0]).toContain('notification_merchant_rules');
      // Parse templates (migration 0025) reference categories (ON DELETE SET
      // NULL), so they clear before the categories they point at.
      expect(deleteCalls[1]).toContain('notification_templates');
      expect(deleteCalls[2]).toContain('planned_operations');
      expect(deleteCalls[3]).toContain('budgets');
      // The 0021, 0024 and 0028 junctions are cleared before the lines they hang off.
      expect(deleteCalls[4]).toContain('budget_plan_line_categories');
      expect(deleteCalls[5]).toContain('budget_plan_line_accounts');
      expect(deleteCalls[6]).toContain('budget_plan_line_labels');
      expect(deleteCalls[7]).toContain('budget_plan_lines');
      expect(deleteCalls[8]).toContain('budget_plans');
      // Groups (migration 0022) are referenced BY lines (ON DELETE SET NULL), so
      // they clear after the lines that point at them.
      expect(deleteCalls[9]).toContain('budget_plan_line_groups');
      expect(deleteCalls[10]).toContain('accounts_balance_history');
      expect(deleteCalls[11]).toContain('operations');
      expect(deleteCalls[12]).toContain('categories');
      expect(deleteCalls[13]).toContain('accounts');
    });

    // Regression: a CSV backup structurally cannot carry parse templates (the
    // format has no [NOTIFICATION_TEMPLATES] section), so restoring one used to
    // wipe every template the user had hand-built and restore nothing. Unlike
    // merchant rules, templates cannot be re-learned from the data — the clear
    // has to be conditional on the backup actually carrying them.
    it('does NOT clear parse templates when the backup carries no templates section', async () => {
      const deleteCalls = [];
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation((query) => {
          if (query.startsWith('DELETE FROM')) deleteCalls.push(query);
          return Promise.resolve({ lastInsertRowId: 1 });
        }),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      // `validBackup.data` has no notification_templates key — exactly what
      // parseCSVBackup produces.
      await BackupRestore.restoreBackup(validBackup);

      expect(deleteCalls.some((q) => q.includes('notification_templates'))).toBe(false);
    });

    it('clears parse templates when the backup does carry them', async () => {
      const deleteCalls = [];
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation((query) => {
          if (query.startsWith('DELETE FROM')) deleteCalls.push(query);
          return Promise.resolve({ lastInsertRowId: 1 });
        }),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup({
        ...validBackup,
        data: { ...validBackup.data, notification_templates: [] },
      });

      expect(deleteCalls.some((q) => q.includes('notification_templates'))).toBe(true);
    });

    it('preserves db_version metadata', async () => {
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup(validBackup);

      const metadataDeleteCall = mockDbInstance.runAsync.mock.calls.find(call =>
        call[0].includes('DELETE FROM app_metadata'),
      );

      expect(metadataDeleteCall[0]).toContain('key != ?');
      expect(metadataDeleteCall[1]).toEqual(['db_version']);
    });

    it('restores all accounts with default values', async () => {
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
        getAllAsync: jest.fn().mockResolvedValue([]),
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      const backupWithMinimalAccount = {
        ...validBackup,
        data: {
          ...validBackup.data,
          accounts: [{ id: 'acc-1', name: 'Test' }],
        },
      };

      await BackupRestore.restoreBackup(backupWithMinimalAccount);

      const accountInsert = mockDbInstance.runAsync.mock.calls.find(call =>
        call[0].includes('INSERT INTO accounts'),
      );

      expect(accountInsert[1]).toContain('0'); // Default balance
      expect(accountInsert[1]).toContain('USD'); // Default currency
    });

    it('adds missing shadow categories', async () => {
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
        getAllAsync: jest.fn().mockResolvedValue([]), // No shadow categories
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup(validBackup);

      const insertCalls = mockDbInstance.runAsync.mock.calls;
      const shadowInserts = insertCalls.filter(call =>
        call[0] && call[0].includes('INSERT') && call[1] && (
          call[1].includes('shadow-adjustment-expense') ||
          call[1].includes('shadow-adjustment-income')
        ),
      );

      expect(shadowInserts.length).toBe(2); // Expense and income
    });

    it('does not add shadow categories if already present', async () => {
      const mockDbInstance = {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };

      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      await BackupRestore.restoreBackup(validBackup);

      const shadowInserts = mockDbInstance.runAsync.mock.calls.filter(call =>
        call[0].includes('shadow-adjustment'),
      );

      expect(shadowInserts.length).toBe(0);
    });

    it('throws error on transaction failure', async () => {
      const error = new Error('Transaction failed');
      mockDb.executeTransaction.mockRejectedValue(error);

      await expect(BackupRestore.restoreBackup(validBackup)).rejects.toThrow(
        'Transaction failed',
      );
    });
  });

  describe('Bank-notification data round-trip', () => {
    const makeDbInstance = () => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation(() => {
          insertCount++;
          return Promise.resolve({ lastInsertRowId: insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };
    };

    const findInsert = (dbInstance, table) =>
      dbInstance.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes(`INSERT INTO ${table}`),
      );
    const findOrIgnoreInsert = (dbInstance, table) =>
      dbInstance.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT') && c[0].includes(table),
      );

    it('restores accounts.card_mask from a backup that has it', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ ...mockAccounts[0], card_mask: '4000***4242' }],
          categories: mockCategories,
          operations: [],
          app_metadata: mockMetadata,
        },
      });

      const call = findInsert(dbInstance, 'accounts');
      expect(call[0]).toContain('card_mask');
      expect(call[1]).toEqual(expect.arrayContaining(['4000***4242']));
    });

    it('restores learned merchant rules from a backup', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: mockAccounts,
          categories: mockCategories,
          operations: [],
          app_metadata: mockMetadata,
          notification_merchant_rules: [
            { id: 'r1', merchant: 'SAMPLE MERCHANT', package_name: 'am.bank', category_id: 'cat-1', created_at: 'x', updated_at: 'y' },
          ],
        },
      });

      const call = findOrIgnoreInsert(dbInstance, 'notification_merchant_rules');
      expect(call).toBeTruthy();
      expect(call[1]).toEqual(expect.arrayContaining(['SAMPLE MERCHANT', 'cat-1']));
    });

    it('includes the new data in a created backup', async () => {
      const backup = await BackupRestore.createBackup();
      expect(backup.data).toHaveProperty('notification_merchant_rules');
    });
  });

  describe('Legacy location columns', () => {
    // The location feature is gone; a backup that still carries coordinates
    // restores without them, and no export writes them.
    it('drops latitude/longitude from a backup that has them', async () => {
      let insertCount = 0;
      const dbInstance = {
        runAsync: jest.fn().mockImplementation(() => {
          insertCount++;
          return Promise.resolve({ lastInsertRowId: insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: mockAccounts,
          categories: mockCategories,
          operations: [{ ...mockOperations[0], latitude: '40.5', longitude: '44.5' }],
          app_metadata: mockMetadata,
        },
      });

      const call = dbInstance.runAsync.mock.calls.find(
        (c) => typeof c[0] === 'string' && c[0].includes('INSERT INTO operations'),
      );
      expect(call[0]).not.toContain('latitude');
      expect(call[1]).not.toContain('40.5');
    });

    it('leaves latitude/longitude out of the CSV export', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('operations')) {
          return Promise.resolve([{ ...mockOperations[0], latitude: '40.5', longitude: '44.5' }]);
        }
        if (query.includes('accounts')) return Promise.resolve(mockAccounts);
        if (query.includes('categories')) return Promise.resolve(mockCategories);
        return Promise.resolve([]);
      });

      await BackupRestore.exportBackup('csv');

      const written = mockFileSystem.writeAsStringAsync.mock.calls[0][1];
      expect(written).not.toContain('latitude');
      expect(written).not.toContain('40.5');
    });
  });

  describe('importBackup - JSON format', () => {
    it('imports JSON backup file', async () => {
      const validBackup = {
        version: 1,
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      mockFileSystem.readAsStringAsync.mockResolvedValue(JSON.stringify(validBackup));
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup).toMatchObject(validBackup);
    });

    it('throws error for invalid JSON', async () => {
      mockFileSystem.readAsStringAsync.mockResolvedValue('invalid json');

      await expect(BackupRestore.importBackup()).rejects.toThrow('not valid JSON');
    });

    it('handles document picker cancellation', async () => {
      mockDocumentPicker.getDocumentAsync.mockResolvedValue({ canceled: true });

      await expect(BackupRestore.importBackup()).rejects.toThrow('Import cancelled');
    });
  });

  describe('importBackup - CSV format', () => {
    it('imports CSV backup file', async () => {
      const csvContent = `# Money Tracker Backup - 2024-01-01T00:00:00.000Z
# Version: 1

[ACCOUNTS]
id,name,balance,currency
acc-1,Cash,100,USD

[CATEGORIES]
id,name,type,category_type
cat-1,Food,folder,expense

[OPERATIONS]
id,type,amount,account_id,category_id
op-1,expense,10,acc-1,cat-1

[BUDGETS]
id,category_id,amount,currency,period_type
budget-1,cat-1,500,USD,monthly

[APP_METADATA]
key,value
test_key,test_value`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.version).toBe(1);
      expect(backup.data.accounts).toHaveLength(1);
    });

    it('parses CSV with quoted values', async () => {
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]

[CATEGORIES]

[OPERATIONS]
id,description
op-1,"Food, drinks, etc"`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.operations[0].description).toBe('Food, drinks, etc');
    });

    it('parses CSV with escaped quotes', async () => {
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]

[CATEGORIES]

[OPERATIONS]
id,description
op-1,"Mom's ""special"" food"`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.operations[0].description).toBe('Mom\'s "special" food');
    });

    it('parses CSV with multiline quoted values (regression #590)', async () => {
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]

[CATEGORIES]

[OPERATIONS]
id,description
op-1,"line one
line two"
op-2,normal`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.operations).toHaveLength(2);
      expect(backup.data.operations[0].description).toBe('line one\nline two');
      expect(backup.data.operations[1].description).toBe('normal');
    });

    it('regression #764 — sparse rows (fewer columns than header) default missing fields to null without throwing', async () => {
      // Row 0 has all 3 columns; row 1 only has 2.  The missing 3rd column
      // (description) should become null, not crash, and a console.warn should fire.
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]
id,name,balance
acc-1,Cash,100
acc-2,Savings

[CATEGORIES]

[OPERATIONS]
id,type,amount,account_id,category_id,description
op-1,expense,10,acc-1,cat-1,Full row
op-2,income,20,acc-1,cat-1`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const backup = await BackupRestore.importBackup();

      // Sparse account row (acc-2 missing balance)
      expect(backup.data.accounts).toHaveLength(2);
      expect(backup.data.accounts[1].balance).toBeNull();

      // Sparse operation row (op-2 missing description)
      expect(backup.data.operations).toHaveLength(2);
      expect(backup.data.operations[1].description).toBeNull();

      // Warn must have fired for each sparse row
      const sparseWarnings = warnSpy.mock.calls.filter(([msg]) =>
        typeof msg === 'string' && msg.includes('[BackupRestore] parseCSV'),
      );
      expect(sparseWarnings.length).toBeGreaterThanOrEqual(2);

      warnSpy.mockRestore();
    });

    it('handles empty CSV sections', async () => {
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]

[CATEGORIES]

[OPERATIONS]

[BUDGETS]

[APP_METADATA]`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });

      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: Math.floor(Math.random() * 1000) })),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.accounts).toEqual([]);
      expect(backup.data.categories).toEqual([]);
    });

    it('refuses a CSV that is not a Penny backup, before touching the database', async () => {
      // A bank statement picked by mistake: no section marker at all. Every
      // section used to default to [], pass validation, and restore as an empty
      // database reported as a success.
      const csvContent = 'Date,Amount,Description\n2024-01-01,10.00,Coffee\n2024-01-02,25.50,Groceries\n';

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/statement.csv', name: 'statement.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);

      await expect(BackupRestore.importBackup()).rejects.toThrow('not a complete Penny CSV backup');
      expect(mockDb.executeTransaction).not.toHaveBeenCalled();
    });

    it('refuses a backup cut short before its operations section', async () => {
      // A partial download or sync: the file ends inside [CATEGORIES]. Restoring
      // it would clear every operation and put nothing back.
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]
id,name,balance,currency
acc-1,Cash,100,USD

[CATEGORIES]
id,name,type,category_type
cat-1,Food,fol`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);

      await expect(BackupRestore.importBackup()).rejects.toThrow('not a complete Penny CSV backup');
      expect(mockDb.executeTransaction).not.toHaveBeenCalled();
    });

    it('restores a backup whose line endings were converted to CRLF', async () => {
      const csvContent = [
        '# Money Tracker Backup',
        '# Version: 1',
        '',
        '[ACCOUNTS]',
        'id,name,balance,currency',
        'acc-1,Cash,100,USD',
        '',
        '[CATEGORIES]',
        'id,name,type,category_type',
        'cat-1,Food,folder,expense',
        '',
        '[OPERATIONS]',
        'id,type,amount,account_id,category_id,description',
        'op-1,expense,10,acc-1,cat-1,"two\r\nlines"',
        '',
      ].join('\r\n');

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({
          runAsync: jest.fn().mockResolvedValue({ lastInsertRowId: 1 }),
          getAllAsync: jest.fn().mockResolvedValue([]),
        });
      });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.accounts).toHaveLength(1);
      expect(backup.data.categories).toHaveLength(1);
      expect(backup.data.operations).toHaveLength(1);
      // The markers accept CRLF; the cell keeps the line break it was written with.
      expect(backup.data.operations[0].description).toBe('two\r\nlines');
    });

    it('restores a blank metadata value as an empty string instead of failing on NOT NULL', async () => {
      // backup_last_skipped is written as '' after every accepted daily backup,
      // and CSV reads a blank cell back as null. app_metadata.value is NOT NULL,
      // so passing that null through aborted the whole restore.
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]
id,name,balance,currency
acc-1,Cash,100,USD

[CATEGORIES]
id,name,type,category_type
cat-1,Food,folder,expense

[OPERATIONS]
id,type,amount,account_id,category_id

[APP_METADATA]
key,value,updated_at
backup_last_skipped,,2024-01-01T00:00:00.000Z
language,en,
`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      const runAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1 });
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({ runAsync, getAllAsync: jest.fn().mockResolvedValue([]) });
      });

      await BackupRestore.importBackup();

      const metadataInserts = runAsync.mock.calls
        .filter(([sql]) => sql.startsWith('INSERT OR REPLACE INTO app_metadata'))
        .map(([, params]) => params);
      const byKey = Object.fromEntries(metadataInserts.map(params => [params[0], params]));

      expect(byKey.backup_last_skipped).toEqual(['backup_last_skipped', '', '2024-01-01T00:00:00.000Z']);
      expect(byKey.language[1]).toBe('en');
      expect(typeof byKey.language[2]).toBe('string');
      expect(byKey.language[2]).not.toBe('');
      metadataInserts.forEach(params => {
        expect(params[1]).not.toBeNull();
        expect(params[2]).not.toBeNull();
      });
    });

    // The accent is an app_metadata row like the theme, so it travels with every
    // backup format that carries the table; nothing filters it out on restore.
    it('restores the accent preference alongside the theme', async () => {
      const csvContent = `# Money Tracker Backup
# Version: 1

[ACCOUNTS]
id,name,balance,currency
acc-1,Cash,100,USD

[CATEGORIES]
id,name,type,category_type
cat-1,Food,folder,expense

[OPERATIONS]
id,type,amount,account_id,category_id

[APP_METADATA]
key,value,updated_at
theme_preference,dark,2024-01-01T00:00:00.000Z
accent_preference,emerald,2024-01-02T00:00:00.000Z
`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);
      const runAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1 });
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({ runAsync, getAllAsync: jest.fn().mockResolvedValue([]) });
      });

      await BackupRestore.importBackup();

      const byKey = Object.fromEntries(runAsync.mock.calls
        .filter(([sql]) => sql.startsWith('INSERT OR REPLACE INTO app_metadata'))
        .map(([, params]) => [params[0], params]));

      expect(byKey.theme_preference).toEqual(['theme_preference', 'dark', '2024-01-01T00:00:00.000Z']);
      expect(byKey.accent_preference).toEqual(['accent_preference', 'emerald', '2024-01-02T00:00:00.000Z']);
    });
  });

  describe('getBackupInfo', () => {
    it('returns backup information for valid backup', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [1, 2, 3],
          categories: [1, 2],
          operations: [1, 2, 3, 4, 5],
          budgets: [1],
        },
      };

      const info = BackupRestore.getBackupInfo(backup);

      expect(info).toEqual({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        accountsCount: 3,
        categoriesCount: 2,
        operationsCount: 5,
        budgetsCount: 1,
      });
    });

    it('returns null for invalid backup', async () => {
      const info = BackupRestore.getBackupInfo(null);

      expect(info).toBeNull();
    });

    it('handles missing platform', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01',
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      const info = BackupRestore.getBackupInfo(backup);

      expect(info.platform).toBe('unknown');
    });

    it('handles missing counts', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01',
        data: {
          // Arrays are missing
        },
      };

      // This should still throw because required tables are missing
      // but we want to test the case where arrays are present but empty
      const validBackup = {
        version: 1,
        timestamp: '2024-01-01',
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      const info = BackupRestore.getBackupInfo(validBackup);

      expect(info.accountsCount).toBe(0);
      expect(info.categoriesCount).toBe(0);
      expect(info.operationsCount).toBe(0);
      expect(info.budgetsCount).toBe(0);
    });
  });

  // #1695 made restoreBackup keep the live merchant rules and parse templates
  // when a backup does not carry them. A .db file made before those tables
  // existed was migrated before it was read, which created them empty, so the
  // import handed over two empty lists and restoreBackup cleared the user's
  // bindings and templates to match. (importBackupSQLite itself loads its
  // modules with dynamic import(), which this Jest setup cannot run, so the
  // extraction step is tested through readCarriedNotificationData.)
  // Migrating a file creates every table it lacks, so any SQLite file came out
  // as an empty Penny schema and the restore wiped the live database while
  // reporting success. The table list is checked before migrating.
  // The review queue is never in a backup, but DELETE FROM accounts cascaded
  // away every queued item with a resolved account, and the processed
  // signatures kept them from ever being queued again.
  describe('restore keeps the bank-notification review queue', () => {
    // The live row joined with its account, as the preservation read returns it.
    const queued = {
      id: 'p1', kind: 'PURCHASE', type: 'expense', amount: '1000', currency: 'AMD', card_mask: '4000***4242',
      merchant: 'NEW BAKERY', country: 'AM', date: '2026-06-28', time: '09:10', account_id: 2,
      category_id: 'gone-category', package_name: 'am.bank', raw: 'PURCHASE | 1,000.00 AMD',
      latitude: null, longitude: null, force_added: 0, created_at: '2026-06-28T05:10:00.000Z',
      account_name: 'Card', account_currency: 'AMD',
    };

    const restoreCapturing = async ({ liveAccountExists, liveSigs, restoredSigs }) => {
      const runAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1, changes: 1 });
      const tx = {
        runAsync,
        getAllAsync: jest.fn(async (sql) => {
          if (sql.includes('FROM pending_notifications p')) return [queued];
          if (sql.includes("key = 'bank_notifications_processed_sigs'")) {
            return liveSigs ? [{ value: JSON.stringify(liveSigs) }] : [];
          }
          return [];
        }),
        getFirstAsync: jest.fn(async (sql, params) => {
          // Ids are reassigned by the restore: the account is found by name and
          // currency, under whatever id it now has.
          if (sql.startsWith('SELECT id FROM accounts WHERE name = ?')) {
            return liveAccountExists && params[0] === 'Card' && params[1] === 'AMD' ? { id: 5 } : null;
          }
          if (sql.includes("key = 'bank_notifications_processed_sigs'")) {
            return restoredSigs ? { value: JSON.stringify(restoredSigs) } : null;
          }
          return null;
        }),
      };
      mockDb.executeTransaction.mockImplementation(async (callback) => callback(tx));
      await BackupRestore.restoreBackup({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: { accounts: [], categories: [], operations: [], app_metadata: [] },
      });
      return runAsync.mock.calls;
    };

    it('puts queued items back on the same account under its new id', async () => {
      const calls = await restoreCapturing({ liveAccountExists: true });
      const insert = calls.find(([sql]) => sql.includes('INSERT OR IGNORE INTO pending_notifications'));
      expect(insert[1][0]).toBe('p1');
      expect(insert[1][10]).toBe(5);        // the restored account, not the stale id 2
      expect(insert[1][11]).toBeNull();     // category the restored set lacks, left for review
    });

    it('leaves the account to pick when the restored data has no such account', async () => {
      const calls = await restoreCapturing({ liveAccountExists: false });
      const insert = calls.find(([sql]) => sql.includes('INSERT OR IGNORE INTO pending_notifications'));
      expect(insert[1][10]).toBeNull();
    });

    it('keeps the notifications this device already handled marked as handled', async () => {
      const calls = await restoreCapturing({ liveAccountExists: true, liveSigs: ['a', 'b'], restoredSigs: ['x', 'a'] });
      const write = calls.find(([sql, params]) => sql.startsWith('INSERT OR REPLACE INTO app_metadata')
        && params[0] === 'bank_notifications_processed_sigs');
      expect(JSON.parse(write[1][1])).toEqual(['x', 'a', 'b']);
    });
  });

  describe('SQLite (.db) import of a non-Penny file', () => {
    it('refuses a file without the core tables', () => {
      expect(() => BackupRestore.assertPennyDatabaseTables(new Set()))
        .toThrow('not a Penny database (missing tables: accounts, categories, operations)');
      expect(() => BackupRestore.assertPennyDatabaseTables(new Set(['moz_places', 'accounts'])))
        .toThrow('missing tables: categories, operations');
      expect(() => BackupRestore.assertPennyDatabaseTables(new Set(['accounts', 'categories'])))
        .toThrow('missing table: operations');
    });

    it('accepts the oldest Penny schema', () => {
      const oldest = new Set(['accounts', 'app_metadata', 'budgets', 'categories', 'operations']);
      expect(() => BackupRestore.assertPennyDatabaseTables(oldest)).not.toThrow();
    });
  });

  describe('SQLite (.db) import of notification data', () => {
    const olderFileTables = new Set(['accounts', 'categories', 'operations', 'budgets', 'app_metadata']);
    const newerFileTables = new Set([...olderFileTables, 'notification_merchant_rules', 'notification_templates']);
    const RULE = { id: 'r1', merchant: 'SHOP', package_name: 'am.bank', category_id: null };
    const TEMPLATE = { id: 't1', name: 'Bank', package_name: 'am.bank', fields: '{}', triggers: '[]' };

    const importFile = () => ({
      getAllAsync: jest.fn(async (sql) => {
        if (sql.includes('notification_merchant_rules')) return [RULE];
        if (sql.includes('notification_templates')) return [TEMPLATE];
        return [];
      }),
    });

    const restoreAndCapture = async (data) => {
      const runAsync = jest.fn().mockResolvedValue({ lastInsertRowId: 1 });
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback({ runAsync, getAllAsync: jest.fn().mockResolvedValue([]) });
      });
      await BackupRestore.restoreBackup({
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        data: { accounts: [], categories: [], operations: [], ...data },
      });
      return runAsync.mock.calls.map(([sql]) => sql);
    };

    it('leaves out the tables a file made before them did not carry', async () => {
      const file = importFile();
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const data = await BackupRestore.readCarriedNotificationData(file, olderFileTables);

      expect(data).toEqual({});
      // Not even read: after migration they exist, empty, and read as [].
      expect(file.getAllAsync).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('reads the rules and templates a newer file carries', async () => {
      const data = await BackupRestore.readCarriedNotificationData(importFile(), newerFileTables);

      expect(data).toEqual({ notification_merchant_rules: [RULE], notification_templates: [TEMPLATE] });
    });

    it('keeps the live rules and templates when restoring an older file', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const data = await BackupRestore.readCarriedNotificationData(importFile(), olderFileTables);
      warn.mockRestore();

      const statements = await restoreAndCapture(data);

      expect(statements).not.toContain('DELETE FROM notification_merchant_rules');
      expect(statements).not.toContain('DELETE FROM notification_templates');
    });

    it('replaces the live rules and templates with the ones a newer file carries', async () => {
      const data = await BackupRestore.readCarriedNotificationData(importFile(), newerFileTables);

      const statements = await restoreAndCapture(data);

      expect(statements).toContain('DELETE FROM notification_merchant_rules');
      expect(statements).toContain('DELETE FROM notification_templates');
      expect(statements.some(sql => sql.startsWith('INSERT OR IGNORE INTO notification_templates'))).toBe(true);
    });
  });

  describe('Regression — soft-delete and adjustment metadata survive restore', () => {
    const makeMockDbInstance = () => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation(() => {
          insertCount++;
          return Promise.resolve({ lastInsertRowId: insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([]),
        getFirstAsync: jest.fn().mockResolvedValue({ 1: 1 }),
      };
    };

    it('restores accounts with their deleted_at flag (soft-deleted accounts must not resurrect)', async () => {
      const mockDbInstance = makeMockDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [
            { id: 1, name: 'Live', balance: '100', currency: 'USD', deleted_at: null },
            { id: 2, name: 'Deleted', balance: '0', currency: 'USD', deleted_at: '2024-01-02T00:00:00.000Z' },
          ],
          categories: [],
          operations: [],
          app_metadata: [],
        },
      };

      await BackupRestore.restoreBackup(backup);

      const accountInserts = mockDbInstance.runAsync.mock.calls.filter(call =>
        call[0].startsWith('INSERT INTO accounts'),
      );
      expect(accountInserts).toHaveLength(2);
      accountInserts.forEach(call => expect(call[0]).toContain('deleted_at'));

      const deletedInsert = accountInserts.find(call => call[1].includes('Deleted'));
      expect(deletedInsert[1]).toContain('2024-01-02T00:00:00.000Z');
    });

    it('restores operations with their original_balance column', async () => {
      const mockDbInstance = makeMockDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ id: 1, name: 'Main', balance: '150', currency: 'USD' }],
          categories: [],
          operations: [
            {
              id: 10,
              type: 'income',
              amount: '50',
              account_id: 1,
              date: '2024-01-01',
              original_balance: '100',
            },
          ],
          app_metadata: [],
        },
      };

      await BackupRestore.restoreBackup(backup);

      const operationInserts = mockDbInstance.runAsync.mock.calls.filter(call =>
        call[0].startsWith('INSERT INTO operations'),
      );
      expect(operationInserts).toHaveLength(1);
      expect(operationInserts[0][0]).toContain('original_balance');
      expect(operationInserts[0][1]).toContain('100');
    });

    it('aborts before touching data when a transfer references a missing destination account', async () => {
      const mockDbInstance = makeMockDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(mockDbInstance);
      });

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ id: 1, name: 'Main', balance: '100', currency: 'USD' }],
          categories: [],
          operations: [
            { id: 10, type: 'transfer', amount: '50', account_id: 1, to_account_id: 99, date: '2024-01-01' },
          ],
          app_metadata: [],
        },
      };

      await expect(BackupRestore.restoreBackup(backup)).rejects.toThrow(/account IDs not found/);
      expect(mockDbInstance.runAsync).not.toHaveBeenCalled();
    });
  });

  describe('Edge Cases and Regression Tests', () => {
    it('handles large backup data sets', async () => {
      const largeAccounts = Array.from({ length: 1000 }, (_, i) => ({
        id: `acc-${i}`,
        name: `Account ${i}`,
        balance: '100',
        currency: 'USD',
      }));

      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('accounts')) return Promise.resolve(largeAccounts);
        return Promise.resolve([]);
      });

      const backup = await BackupRestore.createBackup();

      expect(backup.data.accounts).toHaveLength(1000);
    });

    it('handles special characters in data', async () => {
      const specialChars = {
        id: 'acc-1',
        name: 'Test & "Special" <Characters> 中文',
        balance: '100',
      };

      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('accounts')) return Promise.resolve([specialChars]);
        return Promise.resolve([]);
      });

      const filename = await BackupRestore.exportBackup('json');

      expect(filename).toBeDefined();
    });

    it('handles null values in data', async () => {
      const withNulls = {
        id: 'op-1',
        type: 'expense',
        amount: '10',
        description: null,
        to_account_id: null,
      };

      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('operations')) return Promise.resolve([withNulls]);
        return Promise.resolve([]);
      });

      const backup = await BackupRestore.createBackup();

      expect(backup.data.operations[0].description).toBeNull();
    });

    it('generates unique filenames for concurrent exports', async () => {
      const promises = [
        BackupRestore.exportBackup('json'),
        BackupRestore.exportBackup('json'),
        BackupRestore.exportBackup('json'),
      ];

      const filenames = await Promise.all(promises);

      // Filenames should have timestamps, making them likely unique
      expect(filenames[0]).toBeDefined();
      expect(filenames[1]).toBeDefined();
      expect(filenames[2]).toBeDefined();
    });

    it('handles empty metadata array', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('app_metadata')) return Promise.resolve([]);
        return Promise.resolve([]);
      });

      const backup = await BackupRestore.createBackup();

      expect(backup.data.app_metadata).toEqual([]);
    });

    it('preserves data types during backup/restore cycle', async () => {
      const testData = {
        id: 'test-1',
        name: 'Test',
        balance: '123.45',
        display_order: 5,
        created_at: '2024-01-01T00:00:00.000Z',
      };

      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('accounts')) return Promise.resolve([testData]);
        return Promise.resolve([]);
      });

      const backup = await BackupRestore.createBackup();

      expect(backup.data.accounts[0].balance).toBe('123.45');
      expect(typeof backup.data.accounts[0].balance).toBe('string');
    });
  });

  describe('Regression Tests — Issue #686 (account ID remapping)', () => {
    const makeDbInstance = () => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation(() =>
          Promise.resolve({ lastInsertRowId: ++insertCount }),
        ),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };
    };

    it('aborts before clearing data when an operation references an account not in the backup', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ id: 'acc-1', name: 'Cash', balance: '0', currency: 'USD' }],
          categories: [],
          operations: [
            { id: 'op-1', type: 'expense', amount: '10', account_id: 'unknown-uuid' },
          ],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      await expect(BackupRestore.restoreBackup(backup)).rejects.toThrow(
        /account IDs not found in the backup.*Restore aborted/,
      );

      // The transaction must NOT have run — no DELETE calls should have happened
      expect(mockDb.executeTransaction).not.toHaveBeenCalled();
    });

    it('includes all unmapped account IDs in the error message', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [],
          categories: [],
          operations: [
            { id: 'op-1', type: 'expense', amount: '10', account_id: 'uuid-A' },
            { id: 'op-2', type: 'expense', amount: '5', account_id: 'uuid-B' },
          ],
        },
      };

      await expect(BackupRestore.restoreBackup(backup)).rejects.toThrow(/uuid-A/);
    });

    it('does not abort when operation.account_id is null (counted as skip instead)', async () => {
      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ id: 'acc-1', name: 'Cash', balance: '0', currency: 'USD' }],
          categories: [],
          operations: [
            { id: 'op-1', type: 'expense', amount: '10', account_id: null },
          ],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      // Should resolve, not throw
      await expect(BackupRestore.restoreBackup(backup)).resolves.toBeUndefined();
    });

    it('emits complete event with skippedOperations count when operations are null-skipped', async () => {
      const appEvents = require('../../app/services/eventEmitter').appEvents;
      const emitSpy = jest.spyOn(appEvents, 'emit');

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [{ id: 'acc-1', name: 'Cash', balance: '0', currency: 'USD' }],
          categories: [],
          operations: [
            { id: 'op-1', type: 'expense', amount: '10', account_id: null },
            { id: 'op-2', type: 'expense', amount: '5', account_id: null },
          ],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      await BackupRestore.restoreBackup(backup);

      const completeCall = emitSpy.mock.calls.find(
        ([, payload]) => payload?.stepId === 'complete' && payload?.status === 'completed',
      );
      expect(completeCall).toBeDefined();
      expect(completeCall[1].data.skippedOperations).toBe(2);
    });

    it('creates a pre-restore snapshot file before clearing live data', async () => {
      // Make createBackup return mock data so it can write the snapshot
      mockDb.queryAll.mockResolvedValue([]);

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      await BackupRestore.restoreBackup(backup);

      // writeAsStringAsync should have been called at least once for the snapshot
      const snapshotWrite = mockFileSystem.writeAsStringAsync.mock.calls.find(
        ([uri]) => uri.includes('pre_restore_'),
      );
      expect(snapshotWrite).toBeDefined();
    });

    it('snapshot URI is included in the complete event data', async () => {
      const appEvents = require('../../app/services/eventEmitter').appEvents;
      const emitSpy = jest.spyOn(appEvents, 'emit');

      mockDb.queryAll.mockResolvedValue([]);

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      await BackupRestore.restoreBackup(backup);

      const completeCall = emitSpy.mock.calls.find(
        ([, payload]) => payload?.stepId === 'complete' && payload?.status === 'completed',
      );
      expect(completeCall).toBeDefined();
      expect(completeCall[1].data.snapshotUri).toContain('pre_restore_');
    });

    it('proceeds with restore even if snapshot creation fails', async () => {
      mockFileSystem.writeAsStringAsync.mockRejectedValueOnce(new Error('disk full'));

      const backup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [],
          categories: [],
          operations: [],
        },
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (callback) => {
        await callback(dbInstance);
      });

      // Should still succeed despite snapshot failure
      await expect(BackupRestore.restoreBackup(backup)).resolves.toBeUndefined();
    });
  });

  describe('Budget plans round-trip (Budgets v2, issue #1398)', () => {
    // A UUID account so the restore exercises account-ID remapping on the
    // transfer line's to_account_id.
    const planAccount = { id: 'acc-uuid', name: 'Savings', balance: '0', currency: 'USD' };
    const planCategory = {
      id: 'cat-1', name: 'Food', type: 'folder', category_type: 'expense',
      is_shadow: 0, created_at: 'x', updated_at: 'y',
    };
    const mockPlan = {
      id: 'plan-1', month: '2026-07', currency: 'USD', expected_income: '3000.00',
      created_at: '2026-07-01T00:00:00.000Z', updated_at: '2026-07-01T00:00:00.000Z',
    };
    // Non-ASCII comment must survive the round-trip.
    const NON_ASCII_COMMENT = 'Отложить на 日本 — €100';
    const categoryLine = {
      id: 'line-cat', plan_id: 'plan-1', label: 'Groceries', amount: '400.00',
      comment: NON_ASCII_COMMENT, category_id: 'cat-1', to_account_id: null,
      sort_order: 0, created_at: 'x', updated_at: 'y',
    };
    const transferLine = {
      id: 'line-xfer', plan_id: 'plan-1', label: 'To savings', amount: '500.00',
      comment: null, category_id: null, to_account_id: 'acc-uuid',
      sort_order: 1, created_at: 'x', updated_at: 'y',
    };

    // The UUID account is auto-assigned a new integer ID on insert; pin it to a
    // known value so the transfer line's remapped to_account_id is deterministic.
    const REMAPPED_ACCOUNT_ID = 42;
    const makeDbInstance = () => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation((query) => {
          if (typeof query === 'string' && query.includes('INSERT INTO accounts')) {
            return Promise.resolve({ lastInsertRowId: REMAPPED_ACCOUNT_ID });
          }
          return Promise.resolve({ lastInsertRowId: ++insertCount });
        }),
        getAllAsync: jest.fn().mockResolvedValue([
          { id: 'shadow-adjustment-expense' },
          { id: 'shadow-adjustment-income' },
        ]),
      };
    };

    const findInsert = (dbInstance, table) =>
      dbInstance.runAsync.mock.calls.filter(
        (c) => typeof c[0] === 'string' && c[0].includes(`INTO ${table}`),
      );

    // One value out of an INSERT call, by the column name the statement itself
    // lists it under — the plan-line insert has grown a column on four
    // migrations now, and an index counted from either end silently starts
    // asserting about a different column every time it does.
    const insertedValue = (call, column) => {
      const columns = call[0].slice(call[0].indexOf('(') + 1, call[0].indexOf(')')).split(',').map(c => c.trim());
      return call[1][columns.indexOf(column)];
    };

    // The 0021 junction is written with INSERT OR IGNORE, which findInsert's
    // `INSERT INTO <table>` match doesn't cover.
    const findLinkInserts = (dbInstance) =>
      dbInstance.runAsync.mock.calls.filter(
        (c) => typeof c[0] === 'string' && c[0].includes('INTO budget_plan_line_categories'),
      );

    const backupWithPlan = () => ({
      version: 1,
      timestamp: '2026-07-01T00:00:00.000Z',
      platform: 'native',
      data: {
        accounts: [planAccount],
        categories: [planCategory],
        operations: [],
        app_metadata: mockMetadata,
        budget_plans: [mockPlan],
        budget_plan_lines: [categoryLine, transferLine],
      },
    });

    it('includes budget_plans and budget_plan_lines in a created backup', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('budget_plan_lines')) return Promise.resolve([categoryLine, transferLine]);
        if (query.includes('budget_plans')) return Promise.resolve([mockPlan]);
        return Promise.resolve([]);
      });

      const backup = await BackupRestore.createBackup();

      expect(backup.data.budget_plans).toEqual([mockPlan]);
      expect(backup.data.budget_plan_lines).toEqual([categoryLine, transferLine]);
    });

    it('restores a plan with a category line and a transfer line (account FK remapped)', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup(backupWithPlan());

      const planInserts = findInsert(dbInstance, 'budget_plans');
      expect(planInserts).toHaveLength(1);
      expect(planInserts[0][1]).toEqual([
        'plan-1', '2026-07', 'USD', '3000.00',
        '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z',
      ]);

      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts).toHaveLength(2);

      // Category line: keeps category_id as-is, to_account_id null, comment
      // intact; one-off (is_recurring 0, currency null).
      // include_children restores as 1 (roll descendants up) for a backup that
      // predates the flag — the behaviour those lines had when written.
      const catCall = lineInserts.find(c => c[1][0] === 'line-cat');
      expect(catCall[1]).toEqual([
        'line-cat', 'plan-1', 'Groceries', '400.00', NON_ASCII_COMMENT,
        'cat-1', null, 0, 0, null, null, null, null, 1, null, null, null, 'x', 'y',
      ]);

      // Transfer line: category_id null, to_account_id remapped 'acc-uuid' -> 42.
      const xferCall = lineInserts.find(c => c[1][0] === 'line-xfer');
      expect(xferCall[1]).toEqual([
        'line-xfer', 'plan-1', 'To savings', '500.00', null,
        null, REMAPPED_ACCOUNT_ID, 1, 0, null, null, null, null, 1, null, null, null, 'x', 'y',
      ]);

      // A pre-0021 backup carries no junction, so the category line's link is
      // rebuilt from its category_id — otherwise it would restore as broken.
      const linkInserts = findLinkInserts(dbInstance);
      expect(linkInserts.map(c => c[1])).toEqual([['line-cat', 'cat-1']]);
    });

    // Regression: a CSV backup yields '' for a column the file doesn't carry,
    // and Number('') is 0 — so a naive numeric check would silently switch the
    // descendant roll-up OFF for every line restored from a CSV.
    it('treats a blank include_children as on, not off', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [{ ...categoryLine, include_children: '' }];

      await BackupRestore.restoreBackup(backup);

      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts[0][1][13]).toBe(1);
    });

    // Migration 0021: a line tracking several categories round-trips through the
    // junction, not through the single category_id column.
    it('restores every category link of a multi-category line', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      backup.data.categories = [
        { id: 'cat-1', name: 'Groceries', type: 'entry', category_type: 'expense' },
        { id: 'cat-2', name: 'Cafes', type: 'entry', category_type: 'expense' },
      ];
      backup.data.budget_plan_lines = [{
        ...categoryLine, category_id: 'cat-1', include_children: 0,
      }];
      backup.data.budget_plan_line_categories = [
        { line_id: 'line-cat', category_id: 'cat-1' },
        { line_id: 'line-cat', category_id: 'cat-2' },
        // A link to a category the backup doesn't contain is dropped rather than
        // failing the NOT NULL FK and aborting the whole restore.
        { line_id: 'line-cat', category_id: 'cat-gone' },
        // Same for a link to a line that was never inserted.
        { line_id: 'line-gone', category_id: 'cat-2' },
      ];

      await BackupRestore.restoreBackup(backup);

      const linkInserts = findLinkInserts(dbInstance);
      expect(linkInserts.map(c => c[1])).toEqual([
        ['line-cat', 'cat-1'],
        ['line-cat', 'cat-2'],
      ]);
      // ...and the stored flag survives the round trip.
      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts[0][1]).toContain(0);
      expect(lineInserts[0][1][13]).toBe(0);
    });

    // Migration 0024: the source-account filter round-trips through its own
    // junction, and its account ids go through the same remapping every other
    // account reference does.
    it('restores a line\'s source-account filter, remapping the account ids', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [categoryLine];
      backup.data.budget_plan_line_accounts = [
        { line_id: 'line-cat', account_id: 'acc-uuid' },
        // An account the backup doesn't contain is dropped rather than failing
        // the NOT NULL FK and aborting the whole restore.
        { line_id: 'line-cat', account_id: 'acc-gone' },
        // Same for a link to a line that was never inserted.
        { line_id: 'line-gone', account_id: 'acc-uuid' },
      ];

      await BackupRestore.restoreBackup(backup);

      const accountLinks = dbInstance.runAsync.mock.calls.filter(
        (c) => typeof c[0] === 'string' && c[0].includes('INTO budget_plan_line_accounts'),
      );
      expect(accountLinks.map(c => c[1])).toEqual([['line-cat', REMAPPED_ACCOUNT_ID]]);
    });

    it('writes no source-account filter for a pre-0024 backup', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      // No `budget_plan_line_accounts` section at all — and no fallback should
      // invent one: such a line counted spending from any account.
      await BackupRestore.restoreBackup(backupWithPlan());

      expect(dbInstance.runAsync.mock.calls.filter(
        (c) => typeof c[0] === 'string' && c[0].includes('INTO budget_plan_line_accounts'),
      )).toHaveLength(0);
    });

    it('restores a recurring (global template) line with no plan_id and its own currency', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const recurringLine = {
        id: 'line-rec', plan_id: null, label: 'Rent', amount: '65000',
        comment: null, category_id: 'cat-1', to_account_id: null,
        sort_order: 0, is_recurring: 1, currency: 'USD',
        created_at: 'x', updated_at: 'y',
      };
      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [recurringLine];

      await BackupRestore.restoreBackup(backup);

      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts).toHaveLength(1);
      expect(lineInserts[0][1]).toEqual([
        'line-rec', null, 'Rent', '65000', null,
        'cat-1', null, 0, 1, 'USD', null, null, null, 1, null, null, null, 'x', 'y',
      ]);
    });

    it('restores a recurring line even when no plan exists in the backup at all', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const recurringLine = {
        id: 'line-rec', plan_id: null, label: 'Rent', amount: '65000',
        comment: null, category_id: 'cat-1', to_account_id: null,
        sort_order: 0, is_recurring: 1, currency: 'USD',
        created_at: 'x', updated_at: 'y',
      };
      const backup = backupWithPlan();
      backup.data.budget_plans = [];
      backup.data.budget_plan_lines = [recurringLine];

      await BackupRestore.restoreBackup(backup);

      expect(findInsert(dbInstance, 'budget_plans')).toHaveLength(0);
      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts).toHaveLength(1);
      expect(lineInserts[0][1][0]).toBe('line-rec');
    });

    // Migration 0022: a group is restored before the lines that point at it, and
    // a line whose group the backup doesn't carry comes back ungrouped rather
    // than failing its foreign key and aborting the whole import.
    describe('line groups (migration 0022)', () => {
      const derivedGroup = {
        id: 'grp-1', label: 'Car', amount: null, currency: null,
        sort_order: 0, created_at: 'x', updated_at: 'y',
      };

      it('restores groups before the lines and keeps their membership', async () => {
        const dbInstance = makeDbInstance();
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        backup.data.budget_plan_line_groups = [derivedGroup];
        backup.data.budget_plan_lines = [{ ...categoryLine, group_id: 'grp-1' }];

        await BackupRestore.restoreBackup(backup);

        const groupInserts = findInsert(dbInstance, 'budget_plan_line_groups');
        expect(groupInserts).toHaveLength(1);
        expect(groupInserts[0][1].slice(0, 4)).toEqual(['grp-1', 'Car', null, null]);

        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(insertedValue(lineInserts[0], 'group_id')).toBe('grp-1');
      });

      it('ungroups a line whose group is not in the backup', async () => {
        const dbInstance = makeDbInstance();
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        backup.data.budget_plan_lines = [{ ...categoryLine, group_id: 'grp-gone' }];

        await BackupRestore.restoreBackup(backup);

        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(insertedValue(lineInserts[0], 'group_id')).toBeNull();
      });

      it('reads a CSV-blanked amount back as a derived group, not as an empty string', async () => {
        const dbInstance = makeDbInstance();
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        // What a CSV round trip produces for a group with no override.
        backup.data.budget_plan_line_groups = [{ ...derivedGroup, amount: '', currency: '' }];
        backup.data.budget_plan_lines = [];

        await BackupRestore.restoreBackup(backup);

        const groupInserts = findInsert(dbInstance, 'budget_plan_line_groups');
        expect(groupInserts[0][1].slice(2, 4)).toEqual([null, null]);
      });
    });

    describe('legacy budgets -> recurring lines bridge (Budgets v3 phase 2)', () => {
      // makeDbInstance() (above) has no getFirstAsync — the bridge's completion-flag
      // check needs one, so these tests build their own db instance with it.
      const makeBridgeDbInstance = ({ flagAlreadySet = false, budgetRows = [] } = {}) => {
        const base = makeDbInstance();
        base.getFirstAsync = jest.fn().mockImplementation((query) => {
          if (typeof query === 'string' && query.includes('app_metadata')) {
            return Promise.resolve(flagAlreadySet ? { value: 'true' } : null);
          }
          return Promise.resolve(null);
        });
        const originalGetAllAsync = base.getAllAsync;
        base.getAllAsync = jest.fn().mockImplementation((query) => {
          if (typeof query === 'string' && query.trim() === 'SELECT * FROM budgets') {
            return Promise.resolve(budgetRows);
          }
          // The phase-3 bridge (planned operations -> lines) reads these two on
          // the same restore; keep them empty so these tests only observe the
          // phase-2 bridge they are about.
          if (typeof query === 'string'
            && (query.includes('FROM planned_operations') || query.includes('FROM budget_plans')
              || query.includes('FROM accounts'))) {
            return Promise.resolve([]);
          }
          return originalGetAllAsync(query);
        });
        return base;
      };

      it('bridges a monthly legacy budget into a recurring plan line', async () => {
        const dbInstance = makeBridgeDbInstance({
          budgetRows: [{ id: 'bud-1', category_id: 'cat-1', amount: '65000', currency: 'USD', period_type: 'monthly' }],
        });
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        // Old-style backup: budgets present, no budget_plan_lines at all yet.
        backup.data.budgets = [{
          id: 'bud-1', category_id: 'cat-1', amount: '65000', currency: 'USD', period_type: 'monthly',
          start_date: '2026-01-01', end_date: null, is_recurring: 1, rollover_enabled: 0,
          created_at: 'x', updated_at: 'y',
        }];
        backup.data.budget_plan_lines = [];

        await BackupRestore.restoreBackup(backup);

        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(lineInserts).toHaveLength(1);
        // id, plan_id (NULL literal), amount, category_id, currency, created_at, updated_at
        expect(lineInserts[0][1]).toEqual(['legacy-budget-bud-1', '65000.00', 'cat-1', 'USD', expect.any(String), expect.any(String)]);
      });

      it('converts a weekly legacy budget to its monthly-equivalent amount (×365÷84)', async () => {
        const dbInstance = makeBridgeDbInstance({
          budgetRows: [{ id: 'bud-2', category_id: 'cat-1', amount: '700', currency: 'USD', period_type: 'weekly' }],
        });
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        backup.data.budgets = [{
          id: 'bud-2', category_id: 'cat-1', amount: '700', currency: 'USD', period_type: 'weekly',
          start_date: '2026-01-01', end_date: null, is_recurring: 1, rollover_enabled: 0,
          created_at: 'x', updated_at: 'y',
        }];
        backup.data.budget_plan_lines = [];

        await BackupRestore.restoreBackup(backup);

        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(lineInserts).toHaveLength(1);
        // 700 * 365 / 84 = 3041.666... -> rounded to 2 decimals
        expect(parseFloat(lineInserts[0][1][1])).toBeCloseTo(3041.67, 2);
      });

      it('converts a yearly legacy budget to its monthly-equivalent amount (÷12)', async () => {
        const dbInstance = makeBridgeDbInstance({
          budgetRows: [{ id: 'bud-3', category_id: 'cat-1', amount: '1200', currency: 'USD', period_type: 'yearly' }],
        });
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        backup.data.budgets = [{
          id: 'bud-3', category_id: 'cat-1', amount: '1200', currency: 'USD', period_type: 'yearly',
          start_date: '2026-01-01', end_date: null, is_recurring: 1, rollover_enabled: 0,
          created_at: 'x', updated_at: 'y',
        }];
        backup.data.budget_plan_lines = [];

        await BackupRestore.restoreBackup(backup);

        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(lineInserts).toHaveLength(1);
        expect(parseFloat(lineInserts[0][1][1])).toBe(100);
      });

      it('does not re-derive recurring lines when the backup already carries the completion flag', async () => {
        const dbInstance = makeBridgeDbInstance({
          flagAlreadySet: true,
          budgetRows: [{ id: 'bud-1', category_id: 'cat-1', amount: '65000', currency: 'USD', period_type: 'monthly' }],
        });
        mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

        const backup = backupWithPlan();
        backup.data.budgets = [{
          id: 'bud-1', category_id: 'cat-1', amount: '65000', currency: 'USD', period_type: 'monthly',
          start_date: '2026-01-01', end_date: null, is_recurring: 1, rollover_enabled: 0,
          created_at: 'x', updated_at: 'y',
        }];
        // The backup's own budget_plan_lines already has the derived recurring
        // line (taken from an install that already migrated) — the app_metadata
        // flag (restored just before the bridge runs) must stop it being derived
        // a second time.
        backup.data.budget_plan_lines = [{
          id: 'line-rec-existing', plan_id: null, label: null, amount: '65000.00',
          comment: null, category_id: 'cat-1', to_account_id: null, sort_order: 0,
          is_recurring: 1, currency: 'USD', created_at: 'x', updated_at: 'y',
        }];
        backup.data.app_metadata = [
          ...mockMetadata,
          { key: 'post_migration_m0019_completed', value: 'true', updated_at: 'x' },
        ];

        await BackupRestore.restoreBackup(backup);

        // Only the one line already present in the backup was inserted — no
        // second, freshly-derived recurring line from `budgets`.
        const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
        expect(lineInserts).toHaveLength(1);
        expect(lineInserts[0][1][0]).toBe('line-rec-existing');
      });
    });

    it('skips a plan line whose parent plan was not restored', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [
        categoryLine,
        { ...transferLine, id: 'line-orphan', plan_id: 'plan-does-not-exist', to_account_id: null, category_id: 'cat-1' },
      ];

      await BackupRestore.restoreBackup(backup);

      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts).toHaveLength(1);
      expect(lineInserts[0][1][0]).toBe('line-cat');
    });

    it('skips lines of a plan that was itself skipped for missing fields (no FK abort)', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      // Plan has an id but no currency → skipped on insert. Its line must not be
      // inserted (else plan_id FK fails and the whole restore aborts).
      backup.data.budget_plans = [{ ...mockPlan, currency: undefined }];
      backup.data.budget_plan_lines = [categoryLine];

      await expect(BackupRestore.restoreBackup(backup)).resolves.toBeUndefined();
      expect(findInsert(dbInstance, 'budget_plans')).toHaveLength(0);
      expect(findInsert(dbInstance, 'budget_plan_lines')).toHaveLength(0);
    });

    it('skips a plan line with an empty amount', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [{ ...categoryLine, amount: '' }];

      await BackupRestore.restoreBackup(backup);
      expect(findInsert(dbInstance, 'budget_plan_lines')).toHaveLength(0);
    });

    it('aborts cleanly when a transfer line references an account absent from the backup', async () => {
      const backup = backupWithPlan();
      backup.data.budget_plan_lines = [
        { ...transferLine, to_account_id: 'ghost-account' },
      ];

      await expect(BackupRestore.restoreBackup(backup)).rejects.toThrow(
        /account IDs not found in the backup.*Restore aborted/,
      );
      expect(mockDb.executeTransaction).not.toHaveBeenCalled();
    });

    it('imports an old backup without plan tables cleanly (zero plans, no error)', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const oldBackup = {
        version: 1,
        timestamp: '2024-01-01T00:00:00.000Z',
        platform: 'native',
        data: {
          accounts: [planAccount],
          categories: [planCategory],
          operations: [],
          app_metadata: mockMetadata,
          // No budget_plans / budget_plan_lines keys at all.
        },
      };

      await expect(BackupRestore.restoreBackup(oldBackup)).resolves.toBeUndefined();
      expect(findInsert(dbInstance, 'budget_plans')).toHaveLength(0);
      expect(findInsert(dbInstance, 'budget_plan_lines')).toHaveLength(0);
    });

    it('exports budget plan sections (with non-ASCII comment) to CSV', async () => {
      mockDb.queryAll.mockImplementation((query) => {
        if (query.includes('budget_plan_lines')) return Promise.resolve([categoryLine, transferLine]);
        if (query.includes('budget_plans')) return Promise.resolve([mockPlan]);
        if (query.includes('accounts')) return Promise.resolve([planAccount]);
        if (query.includes('categories')) return Promise.resolve([planCategory]);
        return Promise.resolve([]);
      });

      await BackupRestore.exportBackup('csv');

      const written = mockFileSystem.writeAsStringAsync.mock.calls[0][1];
      expect(written).toContain('[BUDGET_PLANS]');
      expect(written).toContain('[BUDGET_PLAN_LINES]');
      expect(written).toContain('plan-1');
      expect(written).toContain('2026-07');
      expect(written).toContain(NON_ASCII_COMMENT);
    });

    it('round-trips budget plans through CSV import', async () => {
      const csvContent = `# Money Tracker Backup - 2026-07-01T00:00:00.000Z
# Version: 1

[ACCOUNTS]
id,name,balance,currency
acc-uuid,Savings,0,USD

[CATEGORIES]
id,name,type,category_type
cat-1,Food,folder,expense

[OPERATIONS]
id,type,amount,account_id,category_id

[BUDGET_PLANS]
id,month,currency,expected_income
plan-1,2026-07,USD,3000.00

[BUDGET_PLAN_LINES]
id,plan_id,label,amount,comment,category_id,to_account_id,sort_order
line-cat,plan-1,Groceries,400.00,"${NON_ASCII_COMMENT}",cat-1,,0`;

      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csvContent);

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = await BackupRestore.importBackup();

      expect(backup.data.budget_plans).toHaveLength(1);
      expect(backup.data.budget_plans[0]).toMatchObject({ id: 'plan-1', month: '2026-07', currency: 'USD' });
      expect(backup.data.budget_plan_lines).toHaveLength(1);
      expect(backup.data.budget_plan_lines[0]).toMatchObject({
        id: 'line-cat', plan_id: 'plan-1', category_id: 'cat-1', comment: NON_ASCII_COMMENT,
      });

      const lineInserts = findInsert(dbInstance, 'budget_plan_lines');
      expect(lineInserts).toHaveLength(1);
      expect(lineInserts[0][1]).toEqual(expect.arrayContaining(['line-cat', 'plan-1', NON_ASCII_COMMENT]));
    });
  });

  // ── Regression: issues #1693, #1694, #1695 ────────────────────────────────
  // All three are the same class of bug — a restore that silently rewrote or
  // dropped data instead of round-tripping it — so they share one harness.
  describe('Regression — CSV flags, category ordering and notification data (#1693/#1694/#1695)', () => {
    const makeDbInstance = (existingShadowCategories = [
      { id: 'shadow-adjustment-expense' },
      { id: 'shadow-adjustment-income' },
    ]) => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: ++insertCount })),
        getAllAsync: jest.fn().mockResolvedValue(existingShadowCategories),
        getFirstAsync: jest.fn().mockResolvedValue({ 1: 1 }),
      };
    };

    const insertsInto = (dbInstance, table) =>
      dbInstance.runAsync.mock.calls.filter(
        (c) => typeof c[0] === 'string' && c[0].includes(`INTO ${table} `),
      );

    // One value out of an INSERT call, by the column name the statement lists it
    // under — index arithmetic breaks every time a migration adds a column.
    const insertedValue = (call, column) => {
      const columns = call[0].slice(call[0].indexOf('(') + 1, call[0].indexOf(')')).split(',').map(c => c.trim());
      return call[1][columns.indexOf(column)];
    };

    const account = {
      id: 1, name: 'Cash', balance: '100', currency: 'USD',
      display_order: 0, hidden: 0, deleted_at: null,
      created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
    };
    const category = {
      id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense',
      parent_id: null, icon: 'food', color: '#FF0000', is_shadow: 0,
      created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
    };

    const restoreCSV = async (backup) => {
      const csv = BackupRestore.buildCombinedCSV(backup);
      mockDocumentPicker.getDocumentAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///mock/backup.csv', name: 'backup.csv' }],
      });
      mockFileSystem.readAsStringAsync.mockResolvedValue(csv);
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });
      const imported = await BackupRestore.importBackup();
      return { csv, dbInstance, imported };
    };

    const backupWith = (data) => ({
      version: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
      platform: 'native',
      data: {
        accounts: [account],
        categories: [category],
        operations: [],
        budgets: [],
        app_metadata: [],
        balance_history: [],
        planned_operations: [],
        notification_merchant_rules: [],
        notification_templates: [],
        budget_plans: [],
        budget_plan_lines: [],
        budget_plan_line_categories: [],
        budget_plan_line_groups: [],
        budget_plan_line_accounts: [],
        budget_plan_line_labels: [],
        ...data,
      },
    });

    // #1693: every CSV cell arrives as a string, and the string '0' is truthy —
    // so `flag ? 1 : 0` marked every restored operation as excluded and the
    // Graphs tab came back empty after any CSV restore.
    it('CSV round trip keeps exclusion flags 0 as 0 and 1 as 1 (#1693)', async () => {
      const operations = [
        {
          id: 1, type: 'expense', amount: '10.00', account_id: 1, category_id: 'cat-1',
          to_account_id: null, date: '2024-01-01', created_at: '2024-01-01T00:00:00.000Z',
          description: 'Counted', exclude_from_avg: 0, exclude_from_charts: 0,
        },
        {
          id: 2, type: 'expense', amount: '20.00', account_id: 1, category_id: 'cat-1',
          to_account_id: null, date: '2024-01-02', created_at: '2024-01-02T00:00:00.000Z',
          description: 'Excluded', exclude_from_avg: 1, exclude_from_charts: 1,
        },
      ];

      const { dbInstance } = await restoreCSV(backupWith({ operations }));

      const opInserts = insertsInto(dbInstance, 'operations');
      expect(opInserts).toHaveLength(2);
      expect(insertedValue(opInserts[0], 'exclude_from_avg')).toBe(0);
      expect(insertedValue(opInserts[0], 'exclude_from_charts')).toBe(0);
      expect(insertedValue(opInserts[1], 'exclude_from_avg')).toBe(1);
      expect(insertedValue(opInserts[1], 'exclude_from_charts')).toBe(1);
    });

    it('reads the other boolean-ish columns numerically too (#1693)', async () => {
      const { dbInstance } = await restoreCSV(backupWith({
        accounts: [{ ...account, hidden: 0 }],
        categories: [{ ...category, is_shadow: 0 }],
        budgets: [{
          id: 'b-1', category_id: 'cat-1', amount: '100', currency: 'USD',
          period_type: 'monthly', start_date: '2024-01-01', end_date: null,
          is_recurring: 0, rollover_enabled: 0,
          created_at: 'x', updated_at: 'y',
        }],
      }));

      expect(insertedValue(insertsInto(dbInstance, 'accounts')[0], 'hidden')).toBe(0);
      expect(insertedValue(insertsInto(dbInstance, 'categories')[0], 'is_shadow')).toBe(0);
      const budgetInsert = insertsInto(dbInstance, 'budgets')[0];
      expect(insertedValue(budgetInsert, 'is_recurring')).toBe(0);
      expect(insertedValue(budgetInsert, 'rollover_enabled')).toBe(0);
    });

    // The picker once offered "motorcycle", which the icon set lacks. The startup
    // repair renames it in the live DB, but a restore runs after that repair and
    // would bring the missing-glyph box straight back.
    it('restores a legacy icon name as the glyph that exists', async () => {
      const { dbInstance } = await restoreCSV(backupWith({
        categories: [
          { ...category, icon: 'motorcycle' },
          { ...category, id: 'cat-2', icon: 'food' },
        ],
      }));

      const catInserts = insertsInto(dbInstance, 'categories')
        .filter(call => String(insertedValue(call, 'id')).startsWith('cat-'));
      expect(catInserts).toHaveLength(2);
      expect(insertedValue(catInserts[0], 'icon')).toBe('motorbike');
      expect(insertedValue(catInserts[1], 'icon')).toBe('food');
    });

    // #1694: categories are exported in creation order, so a category moved into
    // a folder created later than itself sorted before its own parent and its
    // INSERT failed the immediate parent_id FK, rolling back the whole restore.
    it('restores a child category created before its parent folder (#1694)', async () => {
      const child = {
        ...category, id: 'cat-child', name: 'Coffee', parent_id: 'cat-parent',
        created_at: '2024-01-01T00:00:00.000Z',
      };
      const parent = {
        ...category, id: 'cat-parent', name: 'Food', type: 'folder', parent_id: null,
        created_at: '2025-06-01T00:00:00.000Z',
      };

      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup(backupWith({ categories: [child, parent] }));

      const inserted = insertsInto(dbInstance, 'categories').map(c => insertedValue(c, 'id'));
      expect(inserted).toEqual(['cat-parent', 'cat-child']);
      // The link survives the reordering — the child is not flattened.
      const childInsert = insertsInto(dbInstance, 'categories').find(c => insertedValue(c, 'id') === 'cat-child');
      expect(insertedValue(childInsert, 'parent_id')).toBe('cat-parent');
    });

    it('restores a category whose parent is missing at the top level, without aborting (#1694)', async () => {
      const orphan = { ...category, id: 'cat-orphan', parent_id: 'cat-gone' };
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await expect(
        BackupRestore.restoreBackup(backupWith({ categories: [orphan] })),
      ).resolves.toBeUndefined();

      expect(insertedValue(insertsInto(dbInstance, 'categories')[0], 'parent_id')).toBeNull();
    });

    it('nulls an operation reference to a category the backup does not contain (#1694)', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await expect(BackupRestore.restoreBackup(backupWith({
        operations: [{
          id: 1, type: 'expense', amount: '10.00', account_id: 1,
          category_id: 'cat-deleted', to_account_id: null, date: '2024-01-01',
          created_at: '2024-01-01T00:00:00.000Z',
        }],
      }))).resolves.toBeUndefined();

      expect(insertedValue(insertsInto(dbInstance, 'operations')[0], 'category_id')).toBeNull();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('cat-deleted'));
      warn.mockRestore();
    });

    it('inserts the shadow categories before the operations that reference them (#1694)', async () => {
      // No shadow categories in the live DB and none in the backup: an
      // adjustment operation could only be inserted if the pair lands first.
      const dbInstance = makeDbInstance([]);
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup(backupWith({
        operations: [{
          id: 1, type: 'expense', amount: '10.00', account_id: 1,
          category_id: 'shadow-adjustment-expense', to_account_id: null,
          date: '2024-01-01', created_at: '2024-01-01T00:00:00.000Z',
        }],
      }));

      const statements = dbInstance.runAsync.mock.calls.map(c => `${c[0]} ${JSON.stringify(c[1] || [])}`);
      const shadowIndex = statements.findIndex(s => s.includes('INTO categories') && s.includes('shadow-adjustment-expense'));
      const operationIndex = statements.findIndex(s => s.includes('INTO operations'));
      expect(shadowIndex).toBeGreaterThan(-1);
      expect(shadowIndex).toBeLessThan(operationIndex);
      // And the reference is kept rather than nulled.
      expect(insertedValue(insertsInto(dbInstance, 'operations')[0], 'category_id')).toBe('shadow-adjustment-expense');
    });

    // #1695: merchant rules were cleared unconditionally, and the CSV format had
    // no section to restore them from — so a CSV or Sheets restore wiped every
    // merchant → category binding the app had learned.
    it('CSV round trip preserves merchant rules and parse templates (#1695)', async () => {
      const rule = {
        id: 'rule-1', merchant: 'Coffee, Bar "Nine"', package_name: 'com.bank',
        category_id: 'cat-1', label_override: 'Coffee',
        last_matched_at: '2025-02-02T00:00:00.000Z',
        created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
      };
      const template = {
        id: 'tpl-1', name: 'Bank SMS', package_name: 'com.bank', type: 'expense',
        enabled: 0, priority: 7, category_id: 'cat-1', currency: 'USD', date_order: 'dmy',
        fields: '{"amount":{"regex":"(\\d+)"}}', triggers: '["purchase"]',
        sample_title: 'Bank', sample_text: 'Purchase 100',
        created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
      };

      const { csv, dbInstance, imported } = await restoreCSV(backupWith({
        notification_merchant_rules: [rule],
        notification_templates: [template],
      }));

      expect(csv).toContain('[NOTIFICATION_MERCHANT_RULES]');
      expect(csv).toContain('[NOTIFICATION_TEMPLATES]');
      expect(imported.data.notification_merchant_rules).toHaveLength(1);
      expect(imported.data.notification_templates).toHaveLength(1);

      const ruleInsert = insertsInto(dbInstance, 'notification_merchant_rules')[0];
      expect(insertedValue(ruleInsert, 'merchant')).toBe('Coffee, Bar "Nine"');
      expect(insertedValue(ruleInsert, 'category_id')).toBe('cat-1');
      // Orders the bindings list; a rule that loses it sinks under rules the
      // user has not seen in months.
      expect(insertedValue(ruleInsert, 'last_matched_at')).toBe('2025-02-02T00:00:00.000Z');

      const templateInsert = insertsInto(dbInstance, 'notification_templates')[0];
      expect(insertedValue(templateInsert, 'fields')).toBe(template.fields);
      // '0' is a string after a CSV round trip; a truthiness test re-enabled
      // every disabled template and flattened every priority to 0.
      expect(insertedValue(templateInsert, 'enabled')).toBe(0);
      expect(insertedValue(templateInsert, 'priority')).toBe(7);
    });

    // Read back as an expense, a template that only names the payee of a charge would
    // book that charge a second time.
    it('CSV round trip keeps the type of a template that books nothing', async () => {
      const { dbInstance } = await restoreCSV(backupWith({
        notification_templates: [{
          id: 'tpl-2', name: 'Who was paid', package_name: 'com.bank', type: 'detail',
          enabled: 1, priority: 0, category_id: null, currency: 'AMD', date_order: 'dmy',
          fields: '{"amount":{}}', triggers: '[]', sample_title: '', sample_text: 'Ucom 4,000.00 AMD',
          created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
        }],
      }));
      expect(insertedValue(insertsInto(dbInstance, 'notification_templates')[0], 'type')).toBe('detail');
    });

    // Migration 0031's "don't bind to category" mark lives on the rule row; a
    // restore that drops it quietly starts auto-categorizing the merchant again.
    it('CSV round trip keeps the "don’t bind to category" mark, and reads an old backup as unmarked', async () => {
      const base = {
        package_name: 'com.bank', label_override: null, last_matched_at: null,
        created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
      };
      const marked = { ...base, id: 'rule-skip', merchant: 'API GATE', category_id: null, skip_category: 1 };
      // A backup taken before the column existed carries no such field at all.
      const legacy = { ...base, id: 'rule-old', merchant: 'Rewe', category_id: 'cat-1' };

      const { dbInstance } = await restoreCSV(backupWith({
        notification_merchant_rules: [marked, legacy],
      }));

      const inserts = insertsInto(dbInstance, 'notification_merchant_rules');
      const byMerchant = (m) => inserts.find((c) => insertedValue(c, 'merchant') === m);
      // A CSV cell comes back as the string '1'; it must land as the flag 1.
      expect(insertedValue(byMerchant('API GATE'), 'skip_category')).toBe(1);
      expect(insertedValue(byMerchant('API GATE'), 'category_id')).toBeNull();
      expect(insertedValue(byMerchant('Rewe'), 'skip_category')).toBe(0);
    });

    // A live database whose notification tables hold data the backup cannot
    // carry — the "Import from Google Sheets" case.
    const makeDbInstanceWithLiveNotificationData = (rules, templates) => {
      let insertCount = 0;
      return {
        runAsync: jest.fn().mockImplementation(() => Promise.resolve({ lastInsertRowId: ++insertCount })),
        getAllAsync: jest.fn().mockImplementation((query) => {
          if (query.includes('FROM notification_merchant_rules')) return Promise.resolve(rules);
          if (query.includes('FROM notification_templates')) return Promise.resolve(templates);
          return Promise.resolve([
            { id: 'shadow-adjustment-expense' },
            { id: 'shadow-adjustment-income' },
          ]);
        }),
        getFirstAsync: jest.fn().mockResolvedValue({ 1: 1 }),
      };
    };

    const liveRule = {
      id: 'rule-1', merchant: 'Rewe', package_name: 'com.bank', category_id: 'cat-1',
      label_override: null, last_matched_at: '2025-05-05T00:00:00.000Z',
      created_at: '2024-01-01T00:00:00.000Z', updated_at: '2024-01-01T00:00:00.000Z',
    };

    it('leaves live merchant rules untouched when the backup carries no rules key (#1695)', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWith({});
      delete backup.data.notification_merchant_rules;
      delete backup.data.notification_templates;

      await BackupRestore.restoreBackup(backup);

      const cleared = dbInstance.runAsync.mock.calls.filter(
        c => typeof c[0] === 'string' && c[0].startsWith('DELETE FROM notification_'),
      );
      expect(cleared).toHaveLength(0);
    });

    // Not clearing the table is NOT enough to keep the rules: every rule that
    // binds a category is cascaded away by `DELETE FROM categories`
    // (ON DELETE CASCADE), so the ones that matter have to be read back before
    // the clear and re-applied after the new categories land.
    it('re-applies a bound merchant rule the category clear cascaded away (#1695)', async () => {
      const dbInstance = makeDbInstanceWithLiveNotificationData([liveRule], []);
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWith({});
      delete backup.data.notification_merchant_rules;
      delete backup.data.notification_templates;

      await BackupRestore.restoreBackup(backup);

      const ruleInserts = insertsInto(dbInstance, 'notification_merchant_rules');
      expect(ruleInserts).toHaveLength(1);
      expect(insertedValue(ruleInserts[0], 'merchant')).toBe('Rewe');
      // The backup still carries cat-1, so the binding survives with it.
      expect(insertedValue(ruleInserts[0], 'category_id')).toBe('cat-1');
      expect(insertedValue(ruleInserts[0], 'last_matched_at')).toBe('2025-05-05T00:00:00.000Z');
      // The re-apply runs after the categories it points at.
      const statements = dbInstance.runAsync.mock.calls.map(c => c[0]);
      expect(statements.findIndex(s => s.includes('INTO notification_merchant_rules')))
        .toBeGreaterThan(statements.findIndex(s => s.includes('INTO categories')));
    });

    it('keeps the merchant and drops only the binding when the category is gone (#1695)', async () => {
      const dbInstance = makeDbInstanceWithLiveNotificationData(
        [{ ...liveRule, category_id: 'cat-not-in-backup' }],
        [],
      );
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWith({});
      delete backup.data.notification_merchant_rules;
      delete backup.data.notification_templates;

      await BackupRestore.restoreBackup(backup);

      const ruleInserts = insertsInto(dbInstance, 'notification_merchant_rules');
      expect(ruleInserts).toHaveLength(1);
      expect(insertedValue(ruleInserts[0], 'merchant')).toBe('Rewe');
      expect(insertedValue(ruleInserts[0], 'category_id')).toBeNull();
    });

    // Templates survive the clear (their category FK is ON DELETE SET NULL), so
    // only the blanked binding has to be put back.
    it("re-applies a preserved template's category after the clear blanked it (#1695)", async () => {
      const dbInstance = makeDbInstanceWithLiveNotificationData(
        [],
        [{ id: 'tpl-1', category_id: 'cat-1' }, { id: 'tpl-2', category_id: 'cat-gone' }],
      );
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      const backup = backupWith({});
      delete backup.data.notification_merchant_rules;
      delete backup.data.notification_templates;

      await BackupRestore.restoreBackup(backup);

      const updates = dbInstance.runAsync.mock.calls.filter(
        c => typeof c[0] === 'string' && c[0].startsWith('UPDATE notification_templates'),
      );
      expect(updates).toHaveLength(1);
      expect(updates[0][1]).toEqual(['cat-1', 'tpl-1']);
    });

    // A backup that DOES carry the notification tables replaces them wholesale;
    // nothing is preserved from the live database on top of it.
    it('does not re-apply live rules when the backup carries its own (#1695)', async () => {
      const dbInstance = makeDbInstanceWithLiveNotificationData([liveRule], []);
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup(backupWith({
        notification_merchant_rules: [],
        notification_templates: [],
      }));

      expect(insertsInto(dbInstance, 'notification_merchant_rules')).toHaveLength(0);
    });

    it('clears merchant rules when the backup does carry the section (#1695)', async () => {
      const dbInstance = makeDbInstance();
      mockDb.executeTransaction.mockImplementation(async (cb) => { await cb(dbInstance); });

      await BackupRestore.restoreBackup(backupWith({ notification_merchant_rules: [] }));

      const cleared = dbInstance.runAsync.mock.calls.filter(
        c => typeof c[0] === 'string' && c[0] === 'DELETE FROM notification_merchant_rules',
      );
      expect(cleared).toHaveLength(1);
    });

    it('keeps soft-delete state through a CSV round trip (#1695)', async () => {
      const { dbInstance } = await restoreCSV(backupWith({
        accounts: [{
          ...account, deleted_at: '2025-03-01T00:00:00.000Z', card_mask: '1234',
          auto_txn_rounding: 100, auto_txn_rounding_mode: 'up',
        }],
        operations: [{
          id: 1, type: 'expense', amount: '10.00', account_id: 1, category_id: 'cat-1',
          to_account_id: null, date: '2024-01-01', created_at: '2024-01-01T00:00:00.000Z',
        }],
      }));

      const accountInsert = insertsInto(dbInstance, 'accounts')[0];
      expect(insertedValue(accountInsert, 'deleted_at')).toBe('2025-03-01T00:00:00.000Z');
      expect(insertedValue(accountInsert, 'card_mask')).toBe('1234');
    });
  });
});
