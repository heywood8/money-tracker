import React, { createContext, useContext, useCallback, useMemo, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import * as AccountsDB from '../services/AccountsDB';
import * as Currency from '../services/currency';
import { dropAllTables, getDatabase, closeDatabase } from '../services/db';
import { forceDeleteDatabase } from '../utils/emergencyReset';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useDialog } from './DialogContext';
import { useLocalization } from './LocalizationContext';
import { useAccountsData } from './AccountsDataContext';
import { getDefaultAccountId, setDefaultAccountId } from '../services/PreferencesDB';

const AccountsActionsContext = createContext();

function validateAccount(account, t = (key) => key) {
  const errors = {};
  if (!account.name.trim()) errors.name = t('name_required') || 'Name required';
  if (isNaN(Number(account.balance)) || account.balance === '') errors.balance = t('balance_must_be_number') || 'Balance must be a number';
  if (!account.currency) errors.currency = t('currency_required') || 'Currency required';
  return errors;
}

export const AccountsActionsProvider = ({ children }) => {
  const { showDialog } = useDialog();
  const { t } = useLocalization();
  const {
    accounts,
    visibleAccounts,
    _setAccounts,
    _setLoading,
    _setShowHiddenAccounts,
    _initializeDefaultAccounts,
  } = useAccountsData();

  // Ref mirroring `accounts` so updateAccount/reorderAccounts can read the latest list
  // without depending on it. This keeps those callbacks referentially stable, so the
  // context value object below doesn't churn on every account change — preserving the
  // data/actions split for any actions-only consumer. The no-deps effect runs after
  // every commit, so accountsRef.current always reflects the latest committed state.
  const accountsRef = useRef(accounts);
  useEffect(() => {
    accountsRef.current = accounts;
  });

  const addAccount = useCallback(async (account) => {
    try {
      const newAccount = {
        ...account,
        balance: String(account.balance),
      };

      const createdAccount = await AccountsDB.createAccount(newAccount);
      _setAccounts(accs => [...accs, createdAccount]);
    } catch (err) {
      console.error('Failed to add account:', err);
      showDialog(
        t('error'),
        t('failed_to_create_account'),
        [{ text: t('ok') }],
      );
      throw err;
    }
  }, [_setAccounts, showDialog, t]);

  // Saves do not wait for their reload, so two can overlap: balances read earlier
  // never replace ones read later.
  const reloadSeqRef = useRef(0);
  const shownReloadRef = useRef(0);
  const reloadAccounts = useCallback(async () => {
    const seq = ++reloadSeqRef.current;
    try {
      const accountsData = await AccountsDB.getAllAccounts();
      if (seq < shownReloadRef.current) return;
      shownReloadRef.current = seq;
      _setAccounts(accountsData);
    } catch (err) {
      console.error('Failed to reload accounts:', err);
    }
  }, [_setAccounts]);

  const updateAccount = useCallback(async (id, updated, createAdjustmentOperation = true) => {
    try {
      const currentAccount = accountsRef.current.find(a => a.id === id);
      if (!currentAccount) {
        throw new Error('Account not found');
      }

      // Check if balance is being changed (numeric comparison avoids false positives
      // when the string format differs, e.g. "100" vs "100.00" after Currency.add)
      const balanceChanged = updated.balance !== undefined &&
        Currency.compare(currentAccount.balance, updated.balance) !== 0;

      if (balanceChanged && createAdjustmentOperation) {
        // Use adjustAccountBalance for balance changes to create adjustment operations
        await AccountsDB.adjustAccountBalance(id, String(updated.balance), '');

        // Update non-balance fields if changed
        const nonBalanceUpdates = {};
        if (updated.name !== undefined && updated.name !== currentAccount.name) {
          nonBalanceUpdates.name = updated.name;
        }
        if (updated.currency !== undefined && updated.currency !== currentAccount.currency) {
          nonBalanceUpdates.currency = updated.currency;
        }
        if (updated.hidden !== undefined && updated.hidden !== currentAccount.hidden) {
          nonBalanceUpdates.hidden = updated.hidden;
        }
        if (updated.cardMask !== undefined && updated.cardMask !== currentAccount.cardMask) {
          nonBalanceUpdates.cardMask = updated.cardMask;
        }
        if (updated.autoTxnRounding !== undefined && updated.autoTxnRounding !== currentAccount.autoTxnRounding) {
          nonBalanceUpdates.autoTxnRounding = updated.autoTxnRounding;
        }
        if (updated.autoTxnRoundingMode !== undefined && updated.autoTxnRoundingMode !== currentAccount.autoTxnRoundingMode) {
          nonBalanceUpdates.autoTxnRoundingMode = updated.autoTxnRoundingMode;
        }

        if (Object.keys(nonBalanceUpdates).length > 0) {
          await AccountsDB.updateAccount(id, nonBalanceUpdates);
        }

        // Emit event to reload operations since we created/updated an adjustment operation
        appEvents.emit(EVENTS.RELOAD_ALL);
      } else {
        // No balance change or createAdjustmentOperation is false, just update normally
        // Filter out undefined values and convert balance to string if present
        const updates = {};
        if (updated.name !== undefined) updates.name = updated.name;
        if (updated.currency !== undefined) updates.currency = updated.currency;
        if (updated.balance !== undefined) updates.balance = String(updated.balance);
        if (updated.hidden !== undefined) updates.hidden = updated.hidden;
        if (updated.cardMask !== undefined) updates.cardMask = updated.cardMask;
        if (updated.autoTxnRounding !== undefined) updates.autoTxnRounding = updated.autoTxnRounding;
        if (updated.autoTxnRoundingMode !== undefined) updates.autoTxnRoundingMode = updated.autoTxnRoundingMode;

        await AccountsDB.updateAccount(id, updates);

        // If balance changed but adjustment operation was disabled, reload operations
        if (balanceChanged && !createAdjustmentOperation) {
          appEvents.emit(EVENTS.RELOAD_ALL);
        }
      }

      // Reload accounts to get the updated balance from the database
      await reloadAccounts();
    } catch (err) {
      console.error('Failed to update account:', err);
      showDialog(
        t('error'),
        t('failed_to_update_account'),
        [{ text: t('ok') }],
      );
      throw err;
    }
  }, [reloadAccounts, showDialog, t]);

  const deleteAccount = useCallback(async (id, transferToAccountId = null) => {
    try {
      await AccountsDB.deleteAccount(id, transferToAccountId);
      _setAccounts(accs => accs.filter(a => a.id !== id));

      const currentDefault = await getDefaultAccountId();
      if (currentDefault === id) {
        await setDefaultAccountId(null);
      }

      // If operations were transferred, reload all accounts to reflect balance changes
      if (transferToAccountId) {
        await reloadAccounts();
        // Emit event to reload operations since they were transferred
        appEvents.emit(EVENTS.RELOAD_ALL);
      }
    } catch (err) {
      console.error('Failed to delete account:', err);
      showDialog(
        t('error'),
        t('failed_to_delete_account'),
        [{ text: t('ok') }],
      );
      throw err;
    }
  }, [_setAccounts, reloadAccounts, showDialog, t]);

  const reorderAccounts = useCallback(async (newOrder) => {
    try {
      // newOrder contains only displayed accounts (visible or all, depending on showHiddenAccounts)
      // We need to merge with accounts that aren't in newOrder to preserve them

      // Create a map of new order by ID
      const newOrderIds = new Set(newOrder.map(acc => acc.id));

      // Get accounts that aren't in the new order (hidden accounts when showHiddenAccounts=false)
      const unchangedAccounts = accountsRef.current.filter(acc => !newOrderIds.has(acc.id));

      // Assign display_order to reordered accounts
      const reorderedAccounts = newOrder.map((account, index) => ({
        ...account,
        display_order: index,
      }));

      // Append unchanged accounts at the end with sequential display_order
      const mergedAccounts = [
        ...reorderedAccounts,
        ...unchangedAccounts.map((account, index) => ({
          ...account,
          display_order: reorderedAccounts.length + index,
        })),
      ];

      // Update local state with merged array
      _setAccounts(mergedAccounts);

      // Prepare all accounts for database update
      const orderedAccounts = mergedAccounts.map(account => ({
        id: account.id,
        display_order: account.display_order,
      }));

      // Persist to database
      await AccountsDB.reorderAccounts(orderedAccounts);
    } catch (err) {
      console.error('Failed to reorder accounts:', err);
      // Reload accounts to restore correct order
      await reloadAccounts();
      showDialog(
        t('error'),
        t('failed_to_reorder_accounts'),
        [{ text: t('ok') }],
      );
      throw err;
    }
  }, [_setAccounts, reloadAccounts, showDialog, t]);

  const resetDatabase = useCallback(async () => {
    try {
      _setLoading(true);

      // Emit DATABASE_RESET event to notify other contexts
      console.log('Emitting DATABASE_RESET event');
      appEvents.emit(EVENTS.DATABASE_RESET);

      try {
        // Try normal reset first - drop all tables
        console.log('Attempting normal database reset...');
        await dropAllTables();
        console.log('Tables dropped successfully');
      } catch (dropError) {
        console.warn('Normal reset failed, trying emergency reset...', dropError);

        // If normal reset fails, use emergency nuclear option
        try {
          await closeDatabase();
          const success = await forceDeleteDatabase();

          if (!success) {
            throw new Error('Emergency database deletion failed');
          }

          console.log('Emergency database deletion successful');
        } catch (emergencyError) {
          console.error('Emergency reset also failed:', emergencyError);
          throw new Error(`Both normal and emergency reset failed: ${emergencyError.message}`);
        }
      }

      // Force re-initialization by getting database again
      // This will create all tables with proper schema
      const db = await getDatabase();
      console.log('Database reinitialized successfully');

      // NOTE: Categories will be initialized after language selection
      // The AppInitializer will show the language selection screen
      // and initialize categories with the selected language

      // Create default accounts
      const defaultAccounts = await _initializeDefaultAccounts();
      _setAccounts(defaultAccounts);
      console.log('Default accounts initialized');

      // Create default operations only if categories exist
      const OperationsDB = require('../services/OperationsDB');
      const CategoriesDB = require('../services/CategoriesDB');
      const categories = await CategoriesDB.getAllCategories();
      if (categories && categories.length > 0) {
        console.log('Creating default operations...');
        await OperationsDB.initializeDefaultOperations();
        console.log('Default operations initialized');
      } else {
        console.log('Skipping default operations - categories not initialized yet');
      }

      // Reload accounts to reflect balance changes from operations
      await reloadAccounts();

      showDialog(
        t('success'),
        t('database_reset_done'),
        [{ text: t('ok') }],
      );
    } catch (err) {
      console.error('Failed to reset database:', err);
      showDialog(
        t('error'),
        `${t('failed_to_reset_database')}: ${err.message}`,
        [{ text: t('ok') }],
      );
      throw err;
    } finally {
      _setLoading(false);
    }
  }, [_initializeDefaultAccounts, _setAccounts, _setLoading, reloadAccounts, showDialog, t]);

  const getOperationCount = useCallback(async (accountId) => {
    try {
      return await AccountsDB.getOperationCount(accountId);
    } catch (err) {
      console.error('Failed to get operation count:', err);
      return 0;
    }
  }, []);

  const toggleShowHiddenAccounts = useCallback(() => {
    _setShowHiddenAccounts(prev => !prev);
  }, [_setShowHiddenAccounts]);

  const value = useMemo(() => ({
    addAccount,
    updateAccount,
    deleteAccount,
    reloadAccounts,
    reorderAccounts,
    resetDatabase,
    validateAccount,
    getOperationCount,
    toggleShowHiddenAccounts,
    initializeDefaultAccounts: _initializeDefaultAccounts,
  }), [addAccount, updateAccount, deleteAccount, reloadAccounts, reorderAccounts, resetDatabase, getOperationCount, toggleShowHiddenAccounts, _initializeDefaultAccounts]);

  return (
    <AccountsActionsContext.Provider value={value}>
      {children}
    </AccountsActionsContext.Provider>
  );
};

AccountsActionsProvider.propTypes = {
  children: PropTypes.node,
};

export const useAccountsActions = () => useContext(AccountsActionsContext);
