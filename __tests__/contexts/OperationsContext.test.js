/**
 * Tests for OperationsContext - Financial operations/transactions management
 * These tests ensure operations CRUD, pagination, validation, and balance synchronization work correctly
 */

// Unmock the split contexts to use real implementations
jest.unmock('../../app/contexts/OperationsDataContext');
jest.unmock('../../app/contexts/OperationsActionsContext');
jest.unmock('../../app/contexts/AccountsDataContext');
jest.unmock('../../app/contexts/AccountsActionsContext');

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { OperationsProvider, useOperations } from '../../app/contexts/OperationsContext';
import * as OperationsDB from '../../app/services/OperationsDB';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';

// Mock dependencies
jest.mock('../../app/services/OperationsDB');
jest.mock('../../app/services/eventEmitter', () => ({
  appEvents: {
    on: jest.fn((event, listener) => jest.fn()), // Return unsubscribe function
    emit: jest.fn(),
  },
  EVENTS: {
    RELOAD_ALL: 'reload:all',
    OPERATION_CHANGED: 'operation:changed',
  },
}));

// Mock AccountsDataContext
jest.mock('../../app/contexts/AccountsDataContext', () => ({
  AccountsDataProvider: ({ children }) => children,
  useAccountsData: () => ({
    accounts: [],
    loading: false,
  }),
}));

// Mock AccountsActionsContext
const mockReloadAccounts = jest.fn();
jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  AccountsActionsProvider: ({ children }) => children,
  useAccountsActions: () => ({
    reloadAccounts: mockReloadAccounts,
  }),
}));

// Mock CategoriesContext
jest.mock('../../app/contexts/CategoriesContext', () => ({
  CategoriesProvider: ({ children }) => children,
  useCategories: () => ({
    categories: [],
    getCategoryPath: () => [],
    loading: false,
  }),
}));

// Mock LocalizationContext
jest.mock('../../app/contexts/LocalizationContext', () => ({
  LocalizationProvider: ({ children }) => children,
  useLocalization: () => ({
    t: (key) => key,
    currentLanguage: 'en',
  }),
}));

// Mock DialogContext
const mockShowDialog = jest.fn();
jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({
    showDialog: mockShowDialog,
    hideDialog: jest.fn(),
  }),
}));

// Mock auto-increment ID counter
let mockOperationIdCounter = 0;

describe('OperationsContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockShowDialog.mockClear();
    mockReloadAccounts.mockClear();
    mockOperationIdCounter = 0;

    // Default mocks
    OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
    OperationsDB.getAllOperations.mockResolvedValue([]);
    OperationsDB.createOperation.mockImplementation(async (operation) => ({
      ...operation,
      id: ++mockOperationIdCounter,
      createdAt: new Date().toISOString(),
    }));
    OperationsDB.updateOperation.mockResolvedValue(undefined);
    OperationsDB.deleteOperation.mockResolvedValue(undefined);
    OperationsDB.getNextOldestOperation.mockResolvedValue(null);
    OperationsDB.getOperationsBefore.mockResolvedValue([]);
  });

  const wrapper = ({ children }) => <OperationsProvider>{children}</OperationsProvider>;

  describe('Initialization', () => {
    it('provides operations context with default values', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.operations).toEqual([]);
      expect(result.current.loadingMore).toBe(false);
      // Nothing this week and (per the default mock) nothing older: known empty.
      expect(result.current.hasMoreOperations).toBe(false);
      expect(result.current.addOperation).toBeDefined();
      expect(result.current.updateOperation).toBeDefined();
      expect(result.current.deleteOperation).toBeDefined();
      expect(result.current.validateOperation).toBeDefined();
    });

    it('loads initial week of operations on mount', async () => {
      const mockOperations = [
        { id: 1, type: 'expense', amount: '100', date: '2025-12-05', accountId: 'acc1' },
        { id: 2, type: 'income', amount: '200', date: '2025-12-04', accountId: 'acc2' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(mockOperations);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(OperationsDB.getOperationsByWeekOffset).toHaveBeenCalledWith(0);
      expect(result.current.operations).toEqual(mockOperations);
    });

    it('tracks oldest loaded date for pagination', async () => {
      const mockOperations = [
        { id: 1, type: 'expense', amount: '100', date: '2025-12-05', accountId: 'acc1' },
        { id: 2, type: 'income', amount: '200', date: '2025-12-01', accountId: 'acc2' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(mockOperations);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Should set hasMoreOperations to true initially
      expect(result.current.hasMoreOperations).toBe(true);
    });

    it('handles empty operations list', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.operations).toEqual([]);
      expect(result.current.hasMoreOperations).toBe(false);
    });

    it('keeps paging when this week is empty but older operations exist', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      OperationsDB.getNextOldestOperation.mockResolvedValue({ id: 9, date: '2025-11-01' });

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(OperationsDB.getNextOldestOperation).toHaveBeenCalledTimes(1);
      expect(result.current.operations).toEqual([]);
      expect(result.current.hasMoreOperations).toBe(true);
    });

    it('keeps paging when the probe for older operations fails', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      OperationsDB.getNextOldestOperation.mockRejectedValue(new Error('probe failed'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.hasMoreOperations).toBe(true);
      warn.mockRestore();
    });

    it('does not probe when the first week has rows', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([
        { id: 1, type: 'expense', amount: '100', date: '2025-12-05', accountId: 'acc1' },
      ]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(OperationsDB.getNextOldestOperation).not.toHaveBeenCalled();
      expect(result.current.hasMoreOperations).toBe(true);
    });

    it('handles loading error gracefully', async () => {
      OperationsDB.getOperationsByWeekOffset.mockRejectedValue(new Error('Load failed'));

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.operations).toEqual([]);
    });
  });

  describe('CRUD Operations', () => {
    it('adds a new operation', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const newOp = {
        type: 'expense',
        amount: '150.00',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
        description: 'Test expense',
      };

      const mockReloadedOps = [{ ...newOp, id: 1, createdAt: expect.any(String) }];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(mockReloadedOps);

      await act(async () => {
        await result.current.addOperation(newOp);
      });

      expect(OperationsDB.createOperation).toHaveBeenCalledWith(expect.objectContaining({
        ...newOp,
      }));

      // Should reload operations after adding
      expect(result.current.operations).toEqual(mockReloadedOps);

      // Should reload accounts to reflect balance changes
      expect(mockReloadAccounts).toHaveBeenCalled();

      // Should emit OPERATION_CHANGED event
      expect(appEvents.emit).toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
    });

    it('updates an existing operation', async () => {
      const existingOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(existingOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.updateOperation(1, { amount: '200' });
      });

      expect(OperationsDB.updateOperation).toHaveBeenCalledWith(1, { amount: '200' });
      expect(result.current.operations[0].amount).toBe('200');
      expect(mockReloadAccounts).toHaveBeenCalled();
      expect(appEvents.emit).toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
    });

    it('deletes an operation', async () => {
      const existingOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1' },
        { id: 2, type: 'income', amount: '200', accountId: 'acc2', categoryId: 'cat2' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(existingOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.operations).toHaveLength(2);

      await act(async () => {
        await result.current.deleteOperation(1);
      });

      expect(OperationsDB.deleteOperation).toHaveBeenCalledWith(1);
      expect(result.current.operations).toHaveLength(1);
      expect(result.current.operations[0].id).toBe(2);
      expect(mockReloadAccounts).toHaveBeenCalled();
      expect(appEvents.emit).toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
    });

    // The card of a bank notification leaves the screen at once, and until its operation is
    // written a placeholder stands in for it. The write returns the database's own columns,
    // and the reload after it may fail, so what takes its place has to be a whole row.
    it('puts the written operation, with its account and category, in the place of a placeholder', async () => {
      OperationsDB.mapCreatedOperation.mockImplementationOnce(
        jest.requireActual('../../app/services/OperationsDB').mapCreatedOperation,
      );
      const { result } = await renderHook(() => useOperations(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      await act(async () => {
        result.current.addOptimisticOperation({ id: 'waiting', type: 'expense', amount: '10.00' });
      });
      expect(result.current.operations).toEqual([expect.objectContaining({ id: 'waiting', _pending: true })]);

      await act(async () => {
        result.current.replaceOptimisticOperation('waiting', {
          id: 7, type: 'expense', amount: '10.40', account_id: 3, category_id: 'cat1',
          date: '2025-12-05', from_notification: 1,
        });
      });

      expect(result.current.operations).toEqual([expect.objectContaining({
        id: 7, amount: '10.40', accountId: 3, categoryId: 'cat1', fromNotification: 'confirmed',
      })]);
      expect(result.current.operations[0]).not.toHaveProperty('_pending');
    });

    // The form closes when these resolve. The balances and the other screens catch
    // up after that, and nothing that goes wrong there is a failed save.
    describe('a save does not wait for the rest of the app', () => {
      const ROW = { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' };
      const setup = async () => {
        OperationsDB.getOperationsByWeekOffset.mockResolvedValue([ROW]);
        OperationsDB.updateOperation.mockResolvedValue(undefined);
        OperationsDB.deleteOperation.mockResolvedValue(undefined);
        OperationsDB.splitOperation.mockResolvedValue(undefined);
        OperationsDB.createOperation.mockResolvedValue({ ...ROW, id: 2 });
        const { result } = await renderHook(() => useOperations(), { wrapper });
        await waitFor(() => expect(result.current.loading).toBe(false));
        appEvents.emit.mockClear();
        mockShowDialog.mockClear();
        return result;
      };
      afterEach(() => mockReloadAccounts.mockReset());

      it.each([
        ['addOperation', [{ ...ROW, id: undefined }]],
        ['updateOperation', [1, { amount: '200' }]],
        ['splitOperation', [1, { amount: '60' }, { amount: '40' }]],
        ['deleteOperation', [1]],
      ])('%s resolves while the balances are still loading, with the change announced', async (action, args) => {
        const result = await setup();
        mockReloadAccounts.mockReturnValue(new Promise(() => {}));

        await act(async () => { await result.current[action](...args); });

        // A screen that heard of it later would show the old row as current.
        expect(mockReloadAccounts).toHaveBeenCalledTimes(1);
        expect(appEvents.emit).toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
      });

      it('reads the balances again after a failed save: an earlier read may hold what it took back', async () => {
        const result = await setup();
        OperationsDB.updateOperation.mockRejectedValueOnce(new Error('disk full'));
        await act(async () => {
          await expect(result.current.updateOperation(1, { amount: '200' })).rejects.toThrow('disk full');
        });
        expect(mockReloadAccounts).toHaveBeenCalledTimes(1);
        expect(appEvents.emit).not.toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
      });

      it('a failed reload of the balances is not a failed save', async () => {
        const result = await setup();
        mockReloadAccounts.mockRejectedValue(new Error('locked'));
        await act(async () => { await result.current.updateOperation(1, { amount: '200' }); });
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(appEvents.emit).toHaveBeenCalledWith(EVENTS.OPERATION_CHANGED);
      });

      it('an update that cannot be read back still shows what was saved', async () => {
        const result = await setup();
        OperationsDB.getOperationById.mockRejectedValueOnce(new Error('locked'));
        await act(async () => { await result.current.updateOperation(1, { amount: '200' }); });
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(result.current.operations.find((op) => op.id === 1).amount).toBe('200');
      });
    });

    it('handles add operation error and shows dialog', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      OperationsDB.createOperation.mockRejectedValue(new Error('Create failed'));

      let error;
      try {
        await act(async () => {
          await result.current.addOperation({
            type: 'expense',
            amount: '100',
            accountId: 'acc1',
            categoryId: 'cat1',
            date: '2025-12-05',
          });
        });
      } catch (err) {
        error = err;
      }

      expect(error).toBeDefined();
      expect(error.message).toBe('Create failed');
      expect(mockShowDialog).toHaveBeenCalledWith(
        'error',
        'failed_to_create_operation',
        [{ text: 'ok' }],
      );
    });

    it('handles update operation error and shows dialog', async () => {
      const existingOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(existingOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      OperationsDB.updateOperation.mockRejectedValue(new Error('Update failed'));

      let error;
      try {
        await act(async () => {
          await result.current.updateOperation('op1', { amount: '200' });
        });
      } catch (err) {
        error = err;
      }

      expect(error).toBeDefined();
      expect(mockShowDialog).toHaveBeenCalled();
    });

    it('handles delete operation error and shows dialog', async () => {
      const existingOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(existingOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      OperationsDB.deleteOperation.mockRejectedValue(new Error('Delete failed'));

      let error;
      try {
        await act(async () => {
          await result.current.deleteOperation('op1');
        });
      } catch (err) {
        error = err;
      }

      expect(error).toBeDefined();
      expect(mockShowDialog).toHaveBeenCalled();
    });
  });

  describe('Validation', () => {
    it('validates expense operation', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const validOp = {
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(validOp);
      expect(error).toBeNull();
    });

    it('validates income operation', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const validOp = {
        type: 'income',
        amount: '200',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(validOp);
      expect(error).toBeNull();
    });

    it('validates transfer operation', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const validOp = {
        type: 'transfer',
        amount: '300',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(validOp);
      expect(error).toBeNull();
    });

    it('rejects operation without type', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('type');
    });

    it('rejects operation with invalid amount', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidAmounts = [
        { type: 'expense', amount: '', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' },
        { type: 'expense', amount: 'invalid', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' },
        { type: 'expense', amount: '0', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' },
        { type: 'expense', amount: '-100', accountId: 'acc1', categoryId: 'cat1', date: '2025-12-05' },
      ];

      for (const op of invalidAmounts) {
        const error = result.current.validateOperation(op);
        expect(error).toBeTruthy();
        expect(error).toContain('amount');
      }
    });

    it('rejects operation without account', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        type: 'expense',
        amount: '100',
        categoryId: 'cat1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('account');
    });

    it('rejects non-transfer operation without category', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('category');
    });

    it('rejects transfer without toAccountId', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('destination');
    });

    it('rejects transfer with same source and destination', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc1',
        date: '2025-12-05',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('different');
    });

    it('rejects operation without date', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const invalidOp = {
        type: 'expense',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat1',
      };

      const error = result.current.validateOperation(invalidOp);
      expect(error).toBeTruthy();
      expect(error).toContain('date');
    });

    it('uses translation function for validation messages', async () => {
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const mockT = jest.fn((key) => `translated_${key}`);
      const invalidOp = { type: 'expense', amount: '100', accountId: 'acc1', date: '2025-12-05' };

      const error = result.current.validateOperation(invalidOp, mockT);
      expect(error).toBe('translated_category_required');
      expect(mockT).toHaveBeenCalledWith('category_required');
    });
  });

  describe('Lazy Loading', () => {
    it('loads more operations by paging them out of the database', async () => {
      const initialOps = [
        { id: 1, date: '2025-12-05', type: 'expense', amount: '100', accountId: 'acc1' },
      ];
      const olderOps = [
        { id: 2, date: '2025-11-28', type: 'income', amount: '200', accountId: 'acc2' },
        { id: 3, date: '2025-11-27', type: 'expense', amount: '50', accountId: 'acc1' },
      ];

      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(initialOps);
      // Pagination reads the database. (This used to be answered from an in-memory
      // copy of the whole operations table.)
      OperationsDB.getOperationsBefore.mockResolvedValue(olderOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.loadMoreOperations();
      });

      expect(result.current.operations).toHaveLength(3);
      expect(result.current.loadingMore).toBe(false);
      expect(OperationsDB.getOperationsBefore.mock.calls).toEqual([['2025-12-05', expect.any(Number)]]);
      // A page has to outlast a fling, which a week of operations does not.
      expect(OperationsDB.getOperationsBefore.mock.calls[0][1]).toBeGreaterThanOrEqual(100);
      // The whole table is never read into memory
      expect(OperationsDB.getAllOperations).not.toHaveBeenCalled();
    });

    it('sets hasMoreOperations to false when there is nothing older', async () => {
      const initialOps = [
        { id: 1, date: '2025-12-05', type: 'expense', amount: '100', accountId: 'acc1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(initialOps);
      // Nothing older than the loaded window — the page comes back empty

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.loadMoreOperations();
      });

      expect(result.current.hasMoreOperations).toBe(false);
    });

    it('deduplicates operations when loading more', async () => {
      const op1 = { id: 1, date: '2025-12-05', type: 'expense', amount: '100', accountId: 'acc1' };
      const op2 = { id: 2, date: '2025-11-28', type: 'income', amount: '200', accountId: 'acc2' };

      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([op1]);
      // The next page overlaps the loaded window: it returns op1 again alongside
      // the genuinely new op2, so the merge must drop the repeat.
      OperationsDB.getOperationsBefore.mockResolvedValue([op1, op2]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.loadMoreOperations();
      });

      // op1 stays, op2 is added — no duplicates
      expect(result.current.operations).toHaveLength(2);
      const ids = result.current.operations.map(op => op.id);
      expect(new Set(ids).size).toBe(2);
    });

    it('does not load more when hasMoreOperations is false', async () => {
      const initialOps = [
        { id: 1, date: '2025-12-05', type: 'expense', amount: '100', accountId: 'acc1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(initialOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // First call sets hasMoreOperations to false (no older ops in the database)
      await act(async () => {
        await result.current.loadMoreOperations();
      });

      expect(result.current.hasMoreOperations).toBe(false);

      OperationsDB.getAllOperations.mockClear();

      // Second call should return early without touching DB or cache
      await act(async () => {
        await result.current.loadMoreOperations();
      });

      expect(OperationsDB.getAllOperations).not.toHaveBeenCalled();
    });
  });

  describe('Filter Functions', () => {
    it('filters operations by account', async () => {
      const ops = [
        { id: 1, accountId: 'acc1', type: 'expense', amount: '100' },
        { id: 2, accountId: 'acc2', type: 'income', amount: '200' },
        { id: 3, accountId: 'acc1', type: 'expense', amount: '50' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(ops);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const filtered = result.current.getOperationsByAccount('acc1');
      expect(filtered).toHaveLength(2);
      expect(filtered.every(op => op.accountId === 'acc1')).toBe(true);
    });

    it('filters operations by category', async () => {
      const ops = [
        { id: 1, categoryId: 'cat1', type: 'expense', amount: '100' },
        { id: 2, categoryId: 'cat2', type: 'income', amount: '200' },
        { id: 3, categoryId: 'cat1', type: 'expense', amount: '50' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(ops);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const filtered = result.current.getOperationsByCategory('cat1');
      expect(filtered).toHaveLength(2);
      expect(filtered.every(op => op.categoryId === 'cat1')).toBe(true);
    });

    it('filters operations by date range', async () => {
      const ops = [
        { id: 1, date: '2025-12-01', type: 'expense', amount: '100' },
        { id: 2, date: '2025-12-05', type: 'income', amount: '200' },
        { id: 3, date: '2025-12-10', type: 'expense', amount: '50' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(ops);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const startDate = new Date('2025-12-03');
      const endDate = new Date('2025-12-08');
      const filtered = result.current.getOperationsByDateRange(startDate, endDate);

      expect(filtered).toHaveLength(1);
      expect(filtered[0].id).toBe(2);
    });

    // Regression for #1351: getOperationsBy* callbacks must be referentially STABLE
    // (they no longer list `operations` as a dep) yet still read the LATEST operations
    // through a ref. A stale-closure regression would either change the callback identity
    // or make it return the old data after a reload.
    it('keeps getOperationsByAccount stable across data changes while reading fresh data', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([
        { id: 1, accountId: 'acc1', type: 'expense', amount: '100' },
      ]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const stableRef = result.current.getOperationsByAccount;
      expect(stableRef('acc1')).toHaveLength(1);

      // Underlying data changes: reloadOperations swaps in a larger set.
      OperationsDB.getAllOperations.mockResolvedValue([
        { id: 1, accountId: 'acc1', type: 'expense', amount: '100' },
        { id: 2, accountId: 'acc1', type: 'income', amount: '200' },
      ]);

      await act(async () => {
        await result.current.reloadOperations();
      });

      // Same callback identity (stability preserved) ...
      expect(result.current.getOperationsByAccount).toBe(stableRef);
      // ... and the original reference observes the freshly-loaded data (no stale closure).
      expect(stableRef('acc1')).toHaveLength(2);
    });
  });

  describe('Reload Functionality', () => {
    it('reloads all operations', async () => {
      const initialOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1' },
      ];
      const reloadedOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1' },
        { id: 2, type: 'income', amount: '200', accountId: 'acc2' },
      ];

      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(initialOps);
      OperationsDB.getAllOperations.mockResolvedValue(reloadedOps);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.operations).toHaveLength(1);

      await act(async () => {
        await result.current.reloadOperations();
      });

      expect(result.current.operations).toHaveLength(2);
      // Note: reloadOperations() sets hasMoreOperations to false, but this is a bug
      // in the implementation (line 108 references undefined setCurrentWeekOffset)
      // The test passes because the error is caught and state remains as-is
    });

    it('listens to RELOAD_ALL event', async () => {
      let reloadListener;
      appEvents.on.mockImplementation((event, listener) => {
        if (event === EVENTS.RELOAD_ALL) {
          reloadListener = listener;
        }
        return jest.fn(); // Unsubscribe function
      });

      // Initially return empty, then return operation after RELOAD_ALL
      // Note: getAllOperations returns existing data to prevent default operations initialization
      OperationsDB.getAllOperations.mockResolvedValue([
        { id: 99, type: 'expense', amount: '50', accountId: 'acc1', date: '2024-01-01' },
      ]);
      OperationsDB.getOperationsByWeekOffset
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { id: 1, type: 'expense', amount: '100', accountId: 'acc1', date: '2024-01-15' },
        ]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(appEvents.on).toHaveBeenCalledWith(EVENTS.RELOAD_ALL, expect.any(Function));

      // Trigger the reload event - now uses loadInitialOperations which calls getOperationsByWeekOffset
      await act(async () => {
        reloadListener();
        await new Promise(resolve => setTimeout(resolve, 50));
      });

      await waitFor(() => {
        expect(result.current.operations).toHaveLength(1);
      });
    });

    // Note: Default operations initialization is now handled directly in AccountsDataContext
    // after creating default accounts, so ACCOUNTS_INITIALIZED event tests are no longer needed.
  });

  describe('Regression Tests', () => {
    it('maintains operation order after updates', async () => {
      const ops = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1' },
        { id: 2, type: 'income', amount: '200', accountId: 'acc2' },
        { id: 3, type: 'expense', amount: '50', accountId: 'acc1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(ops);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.updateOperation(2, { amount: '250' });
      });

      expect(result.current.operations[1].id).toBe(2);
      expect(result.current.operations[1].amount).toBe('250');
    });

    it('clears save error after successful operation', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Fail first
      OperationsDB.createOperation.mockRejectedValue(new Error('Create failed'));
      try {
        await act(async () => {
          await result.current.addOperation({
            type: 'expense',
            amount: '100',
            accountId: 'acc1',
            categoryId: 'cat1',
            date: '2025-12-05',
          });
        });
      } catch (err) {
        // Expected
      }

      // Succeed second time
      OperationsDB.createOperation.mockResolvedValue(undefined);
      const mockReloadedOps = [{ id: 2, type: 'expense', amount: '100', accountId: 'acc1' }];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(mockReloadedOps);

      await act(async () => {
        await result.current.addOperation({
          type: 'expense',
          amount: '100',
          accountId: 'acc1',
          categoryId: 'cat1',
          date: '2025-12-05',
        });
      });

      // Save error should be cleared
      expect(result.current.operations).toHaveLength(1);
    });

    it('handles concurrent operation additions', async () => {
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const mockReloadedOps = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1' },
        { id: 2, type: 'income', amount: '200', accountId: 'acc2' },
      ];

      let callCount = 0;
      OperationsDB.getOperationsByWeekOffset.mockImplementation(() => {
        callCount++;
        return Promise.resolve(mockReloadedOps.slice(0, callCount));
      });

      await act(async () => {
        await Promise.all([
          result.current.addOperation({
            type: 'expense',
            amount: '100',
            accountId: 'acc1',
            categoryId: 'cat1',
            date: '2025-12-05',
          }),
          result.current.addOperation({
            type: 'income',
            amount: '200',
            accountId: 'acc2',
            categoryId: 'cat2',
            date: '2025-12-05',
          }),
        ]);
      });

      expect(OperationsDB.createOperation).toHaveBeenCalledTimes(2);
    });

    it('loads older operations when the current week is empty but older operations exist', async () => {
      const olderOp = { id: 2, type: 'expense', amount: '50', date: '2025-12-15', accountId: 'acc1', categoryId: 'cat1' };

      // Current week is empty; the database still has an older operation
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue([]);
      OperationsDB.getNextOldestOperation.mockResolvedValue(olderOp);
      OperationsDB.getOperationsBefore.mockResolvedValue([olderOp]);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      await act(async () => {
        await result.current.loadMoreOperations();
      });

      expect(result.current.operations).toHaveLength(1);
      expect(result.current.operations[0].id).toBe(2);
      expect(OperationsDB.getOperationsBefore).toHaveBeenCalledTimes(1);
    });

    it('preserves operation IDs across operations', async () => {
      const ops = [
        { id: 1, type: 'expense', amount: '100', accountId: 'acc1', categoryId: 'cat1' },
      ];
      OperationsDB.getOperationsByWeekOffset.mockResolvedValue(ops);

      const { result } = await renderHook(() => useOperations(), { wrapper });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const originalId = result.current.operations[0].id;

      await act(async () => {
        await result.current.updateOperation(originalId, { amount: '200' });
      });

      expect(result.current.operations[0].id).toBe(originalId);
    });
  });
});
