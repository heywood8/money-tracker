/**
 * Tests for usePendingOperationSuggestions — the pending "suggested operation
 * from notification" state behind the binding-card deck on the main operations
 * page. The pipeline and DB services are mocked so outcomes are driven directly.
 */

import { renderHook, act, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import usePendingOperationSuggestions, { canSaveSuggestion, PIPELINE_WAIT_MS } from '../../app/hooks/usePendingOperationSuggestions';
import * as pipeline from '../../app/services/notifications/processBankNotifications';
import * as PendingNotificationsDB from '../../app/services/PendingNotificationsDB';
import * as NotificationRulesDB from '../../app/services/NotificationRulesDB';
import * as AccountsDB from '../../app/services/AccountsDB';
import { reconcilePendingNotifications } from '../../app/services/notifications/duplicateOperations';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';

jest.mock('../../app/services/notifications/processBankNotifications');
jest.mock('../../app/services/notifications/duplicateOperations', () => ({
  reconcilePendingNotifications: jest.fn(() => Promise.resolve(0)),
}));
jest.mock('../../app/services/PendingNotificationsDB');
jest.mock('../../app/services/NotificationRulesDB', () => ({
  getMerchantRule: jest.fn(),
}));
jest.mock('../../app/services/AccountsDB', () => ({
  getAccountByCardMask: jest.fn(),
}));

const EXPENSE = {
  id: 'p1', kind: 'PURCHASE', type: 'expense', amount: '3900.00', currency: 'AMD',
  cardMask: '4000***4242', merchant: 'SAS SUPERMARKET', date: '2026-06-28',
  accountId: 1, categoryId: 'c1', packageName: 'am.bank',
};

const TRANSFER = {
  id: 'p2', kind: 'ATM CASH', type: 'transfer', amount: '50000.00', currency: 'AMD',
  cardMask: '4000***4242', merchant: 'ATM YEREVAN', date: '2026-06-28',
  accountId: 1, categoryId: null, packageName: 'am.bank',
};

// The full choices the hook seeds for EXPENSE/TRANSFER with no learned label.
// labelDirty is false until the user actually types a custom name. Secondary
// labels always start empty: they belong to one operation, never to the merchant.
const EXPENSE_CHOICE = {
  accountId: 1, categoryId: 'c1', toAccountId: null, labelOverride: '', labelDirty: false,
  secondaryLabels: '',
  skipCategoryBinding: false, skipCategoryLocked: false,
};
const TRANSFER_CHOICE = {
  accountId: 1, categoryId: null, toAccountId: 2, labelOverride: '', labelDirty: false,
  secondaryLabels: '',
  skipCategoryBinding: false, skipCategoryLocked: false,
};
// The resolve payload for an untouched card: the label is omitted (not authoritative)
// so the resolver applies and preserves the learned merchant label at resolve time.
const EXPENSE_RESOLVE = { accountId: 1, categoryId: 'c1', toAccountId: null };
const TRANSFER_RESOLVE = { accountId: 1, categoryId: null, toAccountId: 2 };

describe('canSaveSuggestion', () => {

  // Regression: an ordinary purchase could be saved with no category and was
  // booked as a "?" operation.
  it('requires a category for every expense, whatever its kind', () => {
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, categoryId: null })).toBe(false);
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, categoryId: undefined })).toBe(false);
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, categoryId: '' })).toBe(false);
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, categoryId: 'c1' })).toBe(true);
  });

  it('rejects an expense without an account', () => {
    expect(canSaveSuggestion(EXPENSE, { accountId: null, categoryId: 'c1' })).toBe(false);
  });

  it('requires a category for an income too', () => {
    const INCOME = { ...EXPENSE, type: 'income' };
    expect(canSaveSuggestion(INCOME, { accountId: 1, categoryId: null })).toBe(false);
    expect(canSaveSuggestion(INCOME, { accountId: 1, categoryId: 'c1' })).toBe(true);
  });

  it('judges the card by the type the user switched it to', () => {
    // An expense re-typed as a transfer needs a target account, not a category.
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, categoryId: 'c1', type: 'transfer' })).toBe(false);
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, toAccountId: 2, type: 'transfer' })).toBe(true);
    expect(canSaveSuggestion(EXPENSE, { accountId: 1, toAccountId: 1, type: 'transfer' })).toBe(false);
    // A transfer re-typed as an expense needs a category instead.
    expect(canSaveSuggestion(TRANSFER, { accountId: 1, toAccountId: 2, type: 'expense' })).toBe(false);
    expect(canSaveSuggestion(TRANSFER, { accountId: 1, categoryId: 'c1', type: 'expense' })).toBe(true);
  });

  it('allows a transfer only with a target distinct from the source', () => {
    expect(canSaveSuggestion(TRANSFER, { accountId: 1, toAccountId: null })).toBe(false);
    expect(canSaveSuggestion(TRANSFER, { accountId: 1, toAccountId: 1 })).toBe(false);
    expect(canSaveSuggestion(TRANSFER, { accountId: 1, toAccountId: 2 })).toBe(true);
  });
});

describe('usePendingOperationSuggestions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([EXPENSE]);
    pipeline.resolveAtmTargetAccount.mockResolvedValue({ id: 2, name: 'Cash', currency: 'AMD' });
    pipeline.processBankNotifications.mockResolvedValue({ created: 0, pending: 0, skipped: 0 });
    pipeline.resolvePendingNotification.mockResolvedValue({ id: 'op1' });
    pipeline.dismissPendingNotification.mockResolvedValue();
    NotificationRulesDB.getMerchantRule.mockResolvedValue(null);
    AccountsDB.getAccountByCardMask.mockResolvedValue(null);
  });

  it('loads pending suggestions on mount', async () => {
    const { result } = await renderHook(() => usePendingOperationSuggestions());
    await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));
  });

  it('survives a failing load and keeps the last known state', async () => {
    PendingNotificationsDB.getPendingNotifications.mockRejectedValue(new Error('db not ready'));
    const { result } = await renderHook(() => usePendingOperationSuggestions());
    await waitFor(() => expect(PendingNotificationsDB.getPendingNotifications).toHaveBeenCalled());
    expect(result.current.suggestions).toEqual([]);
  });

  it('reloads when RELOAD_ALL is emitted (pipeline booked or enqueued something)', async () => {
    const { result } = await renderHook(() => usePendingOperationSuggestions());
    await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

    PendingNotificationsDB.getPendingNotifications.mockResolvedValue([EXPENSE, TRANSFER]);
    await act(async () => {
      appEvents.emit(EVENTS.RELOAD_ALL);
    });
    await waitFor(() => expect(result.current.suggestions).toHaveLength(2));
  });

  it('unsubscribes from RELOAD_ALL on unmount', async () => {
    const { unmount } = await renderHook(() => usePendingOperationSuggestions());
    await waitFor(() => expect(PendingNotificationsDB.getPendingNotifications).toHaveBeenCalled());
    const callsBefore = PendingNotificationsDB.getPendingNotifications.mock.calls.length;
    await unmount();
    appEvents.emit(EVENTS.RELOAD_ALL);
    await act(async () => { await Promise.resolve(); });
    expect(PendingNotificationsDB.getPendingNotifications.mock.calls.length).toBe(callsBefore);
  });

  describe('choices', () => {
    it('seeds each item with its suggested account/category and a blank label', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices).toEqual({ p1: EXPENSE_CHOICE }));
    });

    it('seeds a transfer with the bound ATM target account', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([TRANSFER]);
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices).toEqual({ p2: TRANSFER_CHOICE }));
    });

    it('re-resolves the account for a card-bound item the pipeline left unresolved', async () => {
      // The card was bound after this item was enqueued (or only became matchable
      // once matching went last-4): the empty account must fill in from the card.
      const UNRESOLVED = { ...EXPENSE, id: 'p9', accountId: null, cardMask: '*4242' };
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([UNRESOLVED]);
      AccountsDB.getAccountByCardMask.mockResolvedValue({ id: 9, name: 'T-bank' });

      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p9?.accountId).toBe(9));
      expect(AccountsDB.getAccountByCardMask).toHaveBeenCalledWith('*4242');
    });

    it('leaves the account null when the card resolves to nothing', async () => {
      const UNRESOLVED = { ...EXPENSE, id: 'p9', accountId: null, cardMask: '*0000' };
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([UNRESOLVED]);
      AccountsDB.getAccountByCardMask.mockResolvedValue(null);

      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p9).toBeTruthy());
      expect(result.current.choices.p9.accountId).toBeNull();
    });

    it('does not look up a card for an item that already has an account', async () => {
      // EXPENSE ships with accountId: 1, so the card lookup is skipped entirely.
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toBeTruthy());
      expect(AccountsDB.getAccountByCardMask).not.toHaveBeenCalled();
    });

    it('backfills a resolved account onto an existing unresolved choice on reload', async () => {
      const UNRESOLVED = { ...EXPENSE, id: 'p9', accountId: null, cardMask: '*4242' };
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([UNRESOLVED]);
      AccountsDB.getAccountByCardMask.mockResolvedValueOnce(null); // not bound yet
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p9?.accountId).toBeNull());

      // The card gets bound; the next reload should pick up the account.
      AccountsDB.getAccountByCardMask.mockResolvedValue({ id: 9 });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p9?.accountId).toBe(9));
    });

    it('seeds the label from the learned merchant override', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ labelOverride: 'Groceries' });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.labelOverride).toBe('Groceries'));
      expect(NotificationRulesDB.getMerchantRule).toHaveBeenCalledWith('SAS SUPERMARKET', 'am.bank');
    });

    it('does not clobber a user-edited choice on reload', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { categoryId: 'c9', labelOverride: 'My shop' });
      });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p1).toEqual({
        ...EXPENSE_CHOICE, categoryId: 'c9', labelOverride: 'My shop', labelDirty: true,
      }));
    });

    it('keeps a user-cleared label cleared across reload (does not re-seed it)', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ labelOverride: 'Coffee Bros' });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.labelOverride).toBe('Coffee Bros'));

      // User deliberately clears the field to revert to the raw shop name.
      await act(async () => {
        result.current.setChoice('p1', { labelOverride: '' });
      });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      // The learned label must NOT be refilled — the clear is authoritative.
      await waitFor(() => expect(result.current.choices.p1).toEqual({
        ...EXPENSE_CHOICE, labelOverride: '', labelDirty: true,
      }));
    });

    it('backfills a transfer target with a newly-bound ATM account on reload', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([TRANSFER]);
      pipeline.resolveAtmTargetAccount.mockResolvedValueOnce(null); // none bound yet
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p2?.toAccountId).toBeNull());

      // A sibling ATM save binds the target; the next reload should pick it up.
      pipeline.resolveAtmTargetAccount.mockResolvedValue({ id: 2, name: 'Cash', currency: 'AMD' });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p2?.toAccountId).toBe(2));
    });

    it('patches a single field via setChoice', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { accountId: 5 });
      });
      expect(result.current.choices.p1).toEqual({ ...EXPENSE_CHOICE, accountId: 5 });
    });

    it('prunes choices for items that left the queue', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toBeTruthy());

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices).toEqual({}));
    });
  });

  // A queue filled while the user was away is invisible to a live event: the
  // background task emits RELOAD_ALL in its own headless JS context, and the
  // foreground pass has nothing to announce once that task has marked those
  // notifications seen. Screens never remount, so the return to the foreground
  // is the hook's only chance to notice.
  describe('foreground resync', () => {
    const originalState = AppState.currentState;
    let handler;
    let remove;

    beforeEach(() => {
      handler = null;
      remove = jest.fn();
      AppState.currentState = 'background';
      jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
        if (event === 'change') handler = callback;
        return { remove };
      });
    });

    afterEach(() => {
      AppState.addEventListener.mockRestore();
      AppState.currentState = originalState;
    });

    it('re-runs the pipeline and reloads the queue when the app comes back', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      // Queued while the app was away — by the background task, which this JS
      // context never heard about.
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([EXPENSE, TRANSFER]);
      await act(async () => { handler('active'); });

      expect(pipeline.processBankNotifications).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(result.current.suggestions).toHaveLength(2));
    });

    it('reads the queue past the wait when the ingestion pass does not return, then again behind it', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      // The pass hangs (a network call, a lock); the queue it would have
      // published grows meanwhile.
      let finishPass;
      pipeline.processBankNotifications.mockImplementationOnce(
        () => new Promise((resolve) => { finishPass = resolve; }),
      );
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([EXPENSE, TRANSFER]);

      jest.useFakeTimers();
      try {
        await act(async () => { handler('active'); });
        // Not yet: the refresh gives the pass its wait first.
        expect(result.current.suggestions).toHaveLength(1);

        await act(async () => { jest.advanceTimersByTime(PIPELINE_WAIT_MS); });
        await waitFor(() => expect(result.current.suggestions).toHaveLength(2));

        // The pass finishes late: the queue is read once more behind it.
        const readsBefore = PendingNotificationsDB.getPendingNotifications.mock.calls.length;
        await act(async () => { finishPass({ created: 0, pending: 0, skipped: 0 }); });
        await waitFor(() =>
          expect(PendingNotificationsDB.getPendingNotifications.mock.calls.length).toBe(readsBefore + 1),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('ignores a transition that is not a return to the foreground', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));
      const callsBefore = PendingNotificationsDB.getPendingNotifications.mock.calls.length;

      await act(async () => { handler('inactive'); });

      expect(pipeline.processBankNotifications).not.toHaveBeenCalled();
      expect(PendingNotificationsDB.getPendingNotifications.mock.calls.length).toBe(callsBefore);
    });

    it('never lets a slower earlier reload write back over a newer one', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      // The foreground resync reads the queue as it was; the RELOAD_ALL the same
      // pipeline pass emits reads it after the new item landed — and resolves
      // first, because the two take different paths through the DB.
      let releaseStale;
      PendingNotificationsDB.getPendingNotifications
        .mockImplementationOnce(() => new Promise((resolve) => {
          releaseStale = () => resolve([EXPENSE]);
        }))
        .mockResolvedValue([EXPENSE, TRANSFER]);

      await act(async () => { handler('active'); });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.suggestions).toHaveLength(2));

      await act(async () => {
        releaseStale();
        await Promise.resolve();
      });

      expect(result.current.suggestions).toHaveLength(2);
    });

    it('stops listening on unmount', async () => {
      const { unmount } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(PendingNotificationsDB.getPendingNotifications).toHaveBeenCalled());

      await unmount();

      expect(remove).toHaveBeenCalled();
    });
  });

  describe('refresh (pull-to-refresh)', () => {
    it('re-runs the ingestion pipeline then reloads the queue', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([EXPENSE, TRANSFER]);
      await act(async () => {
        await result.current.refresh();
      });
      expect(pipeline.processBankNotifications).toHaveBeenCalledTimes(1);
      expect(result.current.suggestions).toHaveLength(2);
    });

    it('prunes what the run made redundant before putting it on screen', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      // The pass reconciles at its start, before it books anything, so a row it
      // then makes redundant (it auto-created the same transaction) is still in
      // the queue when the run ends. Publishing that row would show a card the
      // next reconciling reload takes away again.
      reconcilePendingNotifications.mockImplementationOnce(async () => {
        PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
        return 1;
      });

      await act(async () => {
        await result.current.refresh();
      });

      expect(reconcilePendingNotifications).toHaveBeenCalled();
      expect(result.current.suggestions).toEqual([]);
    });

    it('still reloads when the pipeline run fails', async () => {
      pipeline.processBankNotifications.mockRejectedValue(new Error('listener gone'));
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.refresh();
      });
      expect(result.current.suggestions).toEqual([]);
    });
  });

  describe('don’t bind to category', () => {
    it('starts unticked and unlocked for a merchant with no flag', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ categoryId: 'c1', skipCategory: false });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toBeTruthy());
      expect(result.current.choices.p1.skipCategoryBinding).toBe(false);
      expect(result.current.choices.p1.skipCategoryLocked).toBe(false);
    });

    it('seeds a ticked, locked box for a merchant flagged by an earlier save', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ categoryId: null, skipCategory: true });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.skipCategoryLocked).toBe(true));
      expect(result.current.choices.p1.skipCategoryBinding).toBe(true);
    });

    it('lets the user tick and untick an unlocked box', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { skipCategoryBinding: true });
      });
      expect(result.current.choices.p1.skipCategoryBinding).toBe(true);
      await act(async () => {
        result.current.setChoice('p1', { skipCategoryBinding: false });
      });
      expect(result.current.choices.p1.skipCategoryBinding).toBe(false);
    });

    it('opens a flagged merchant with no category, dropping the one the queue pre-filled', async () => {
      // EXPENSE was queued with c1 from a binding the user has since replaced
      // with the flag.
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.skipCategoryLocked).toBe(true));
      expect(result.current.choices.p1.categoryId).toBeNull();
    });

    it('drops the pre-filled category when a sibling save locks the card', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p1.skipCategoryLocked).toBe(true));
      expect(result.current.choices.p1.categoryId).toBeNull();
    });

    it('keeps a category the user picked when a sibling save locks the card', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));
      await act(async () => {
        result.current.setChoice('p1', { categoryId: 'c7' });
      });

      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p1.skipCategoryLocked).toBe(true));
      expect(result.current.choices.p1.categoryId).toBe('c7');
    });

    it('looks each merchant up once however many of its notifications are queued', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([
        EXPENSE, { ...EXPENSE, id: 'p5' }, { ...EXPENSE, id: 'p6' },
      ]);
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(Object.keys(result.current.choices)).toHaveLength(3));
      expect(NotificationRulesDB.getMerchantRule).toHaveBeenCalledTimes(1);
    });

    it('locks an open card once a sibling save flags the same merchant', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p1.skipCategoryLocked).toBe(true));
      expect(result.current.choices.p1.skipCategoryBinding).toBe(true);
    });

    it('frees and clears the box when the flag is lifted in Settings', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.skipCategoryLocked).toBe(true));

      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: false });
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(result.current.choices.p1.skipCategoryLocked).toBe(false));
      expect(result.current.choices.p1.skipCategoryBinding).toBe(false);
    });

    it('keeps the lock when the rule lookup fails on a later reload', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ skipCategory: true });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.skipCategoryLocked).toBe(true));

      NotificationRulesDB.getMerchantRule.mockRejectedValue(new Error('db busy'));
      const lookupsBefore = NotificationRulesDB.getMerchantRule.mock.calls.length;
      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });
      await waitFor(() => expect(NotificationRulesDB.getMerchantRule.mock.calls.length)
        .toBeGreaterThan(lookupsBefore));
      await act(async () => {});
      expect(result.current.choices.p1.skipCategoryLocked).toBe(true);
      expect(result.current.choices.p1.skipCategoryBinding).toBe(true);
    });

    it('sends skipCategoryBinding to resolve when the box is ticked', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { skipCategoryBinding: true });
      });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', {
        ...EXPENSE_RESOLVE, skipCategoryBinding: true,
      });
    });
  });

  describe('secondary labels (this operation only)', () => {
    it('starts every card empty, whatever the merchant rule holds', async () => {
      // A rule written by 0.312.0 may still carry them; they are not a binding.
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ labelOverride: 'Sas', secondaryLabels: ['Groceries'] });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.labelOverride).toBe('Sas'));
      expect(result.current.choices.p1.secondaryLabels).toBe('');
    });

    it('keeps typed labels across a reload', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { result.current.setChoice('p1', { secondaryLabels: 'Shoes' }); });
      await act(async () => { appEvents.emit(EVENTS.RELOAD_ALL); });
      await waitFor(() => expect(NotificationRulesDB.getMerchantRule).toHaveBeenCalledTimes(2));
      expect(result.current.choices.p1.secondaryLabels).toBe('Shoes');
    });

    it('sends nothing for an empty set', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { await result.current.accept(EXPENSE); });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', EXPENSE_RESOLVE);
    });

    it('sends the typed set', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { result.current.setChoice('p1', { secondaryLabels: 'Shoes | Gift' }); });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { await result.current.accept(EXPENSE); });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', {
        ...EXPENSE_RESOLVE, secondaryLabels: 'Shoes | Gift',
      });
    });

    it('treats a name passed in the overrides as typed', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { await result.current.accept(EXPENSE, { labelOverride: 'Sas' }); });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', {
        ...EXPENSE_RESOLVE, labelOverride: 'Sas',
      });
    });

    it('takes a set flushed at Save from the overrides, before state catches up', async () => {
      const onOptimisticAdd = jest.fn(() => 'tmp-1');
      const { result } = await renderHook(() => usePendingOperationSuggestions({ onOptimisticAdd }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { await result.current.accept(EXPENSE, { secondaryLabels: 'Shoes | Gift' }); });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', {
        ...EXPENSE_RESOLVE, secondaryLabels: 'Shoes | Gift',
      });
      // The placeholder row is drawn from the same merged choice.
      expect(onOptimisticAdd).toHaveBeenCalledWith(
        EXPENSE, expect.objectContaining({ secondaryLabels: 'Shoes | Gift' }),
      );
    });
  });

  describe('accept', () => {
    it('resolves an untouched expense WITHOUT a label override and drops it from the deck', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      // labelOverride is omitted so the resolver keeps the learned merchant label.
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', EXPENSE_RESOLVE);
      expect(result.current.suggestions).toEqual([]);
      expect(result.current.committingIds).toEqual({});
    });

    it('does not send a label override even when a label was seeded from the learned name', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ labelOverride: 'Groceries' });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1?.labelOverride).toBe('Groceries'));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      // The seed is best-effort — never authoritative — so it must not be sent as
      // an override (which would wipe the learned label on a failed seed lookup).
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', EXPENSE_RESOLVE);
    });

    it('sends the type only when the user changed it', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { type: 'transfer', toAccountId: 2 });
      });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({ type: 'transfer', toAccountId: 2 }),
      );
    });

    it('passes the user-edited bindings (account, category, label) to resolve', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { accountId: 7, categoryId: 'c3', labelOverride: 'Corner shop' });
      });
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', {
        accountId: 7, categoryId: 'c3', toAccountId: null, labelOverride: 'Corner shop',
      });
    });

    it('books a transfer into the bound ATM cash account', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([TRANSFER]);
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p2).toEqual(TRANSFER_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.accept(TRANSFER);
      });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p2', TRANSFER_RESOLVE);
    });

    it('no-ops while the choice is invalid (missing account)', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.setChoice('p1', { accountId: null });
      });
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(pipeline.resolvePendingNotification).not.toHaveBeenCalled();
      expect(result.current.suggestions).toEqual([EXPENSE]);
    });

    it('ignores repeat taps while a save is in flight', async () => {
      let resolveSave;
      pipeline.resolvePendingNotification.mockImplementation(
        () => new Promise((resolve) => { resolveSave = resolve; }),
      );
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        result.current.accept(EXPENSE);
        result.current.accept(EXPENSE);
      });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(result.current.committingIds).toEqual({ p1: true }));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        resolveSave({ id: 'op1' });
      });
      await waitFor(() => expect(result.current.suggestions).toEqual([]));
    });

    it('restores the card and flags an inline error when the save fails', async () => {
      pipeline.resolvePendingNotification.mockRejectedValue(new Error('no exchange rate'));
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(result.current.committingIds).toEqual({});
      expect(result.current.suggestions).toEqual([EXPENSE]);
      // The failure is surfaced, not swallowed, so the card can show an error.
      expect(result.current.saveErrors).toEqual({ p1: true });
      // Choices survive the failure so the user can retry or adjust.
      expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE);
    });

    it('clears a card save-error when the user edits it', async () => {
      pipeline.resolvePendingNotification.mockRejectedValue(new Error('no exchange rate'));
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      await waitFor(() => expect(result.current.saveErrors).toEqual({ p1: true }));

      await act(async () => {
        result.current.setChoice('p1', { accountId: 3 });
      });
      expect(result.current.saveErrors).toEqual({});
    });

    it('drops the card even if the post-accept reload fails (no stuck "Adding…" state)', async () => {
      // resolve succeeds (operation booked, row deleted) but the follow-up reload
      // throws transiently. The card must still leave the deck, not strand.
      pipeline.resolvePendingNotification.mockResolvedValue({ id: 'op1' });
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockRejectedValue(new Error('db busy'));
      await act(async () => {
        await result.current.accept(EXPENSE);
      });
      expect(result.current.suggestions).toEqual([]);
      expect(result.current.committingIds).toEqual({});
    });
  });

  describe('non-blocking optimistic insert', () => {
    it('tells of the saved card while it is still in the deck, with its row already in the list', async () => {
      pipeline.resolvePendingNotification.mockImplementation(() => new Promise(() => {}));
      const order = [];
      const onOptimisticAdd = jest.fn(() => { order.push('row'); return '_temp_1'; });
      const onCardSaved = jest.fn(() => { order.push('card'); });
      const { result } = await renderHook(() =>
        usePendingOperationSuggestions({ onOptimisticAdd, onCardSaved }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { result.current.accept(EXPENSE); });
      expect(order).toEqual(['row', 'card']);
      expect(onCardSaved).toHaveBeenCalledWith(EXPENSE, EXPENSE_CHOICE, '_temp_1');
    });

    it('saves the card even if showing it leave fails', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      pipeline.resolvePendingNotification.mockResolvedValue({ id: 'op1' });
      const onCardSaved = jest.fn(() => { throw new Error('no animation'); });
      const { result } = await renderHook(() => usePendingOperationSuggestions({ onCardSaved }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { await result.current.accept(EXPENSE); });
      expect(pipeline.resolvePendingNotification).toHaveBeenCalledWith('p1', expect.anything());
      warn.mockRestore();
    });

    it('inserts a placeholder row and hides the card the instant the save starts', async () => {
      let resolveSave;
      pipeline.resolvePendingNotification.mockImplementation(
        () => new Promise((resolve) => { resolveSave = resolve; }),
      );
      const onOptimisticAdd = jest.fn(() => '_temp_1');
      const onOptimisticSettle = jest.fn();
      const onOptimisticRemove = jest.fn();
      const { result } = await renderHook(() =>
        usePendingOperationSuggestions({ onOptimisticAdd, onOptimisticSettle, onOptimisticRemove }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { result.current.accept(EXPENSE); });
      // The row is handed to the list, and the card leaves the deck without waiting
      // on the write.
      expect(onOptimisticAdd).toHaveBeenCalledWith(EXPENSE, EXPENSE_CHOICE);
      await waitFor(() => expect(result.current.committingIds).toEqual({ p1: true }));
      expect(result.current.suggestions).toEqual([]);

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { resolveSave({ id: 'op1' }); });
      await waitFor(() => expect(result.current.suggestions).toEqual([]));
      // On success the placeholder is swapped for the persisted row, never rolled back.
      expect(onOptimisticSettle).toHaveBeenCalledWith('_temp_1', { id: 'op1' });
      expect(onOptimisticRemove).not.toHaveBeenCalled();
    });

    it('rolls back the placeholder row and restores the card when the save fails', async () => {
      pipeline.resolvePendingNotification.mockRejectedValue(new Error('no exchange rate'));
      const onOptimisticAdd = jest.fn(() => '_temp_1');
      const onOptimisticSettle = jest.fn();
      const onOptimisticRemove = jest.fn();
      const { result } = await renderHook(() =>
        usePendingOperationSuggestions({ onOptimisticAdd, onOptimisticSettle, onOptimisticRemove }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      await act(async () => { await result.current.accept(EXPENSE); });
      expect(onOptimisticRemove).toHaveBeenCalledWith('_temp_1');
      expect(onOptimisticSettle).not.toHaveBeenCalled();
      expect(result.current.suggestions).toEqual([EXPENSE]);
      expect(result.current.saveErrors).toEqual({ p1: true });
      expect(result.current.committingIds).toEqual({});
    });

    it('rolls back the placeholder when the pending row had already vanished', async () => {
      // resolve returns null when the row is gone (e.g. resolved elsewhere); nothing
      // was booked, so the placeholder must be removed, not settled.
      pipeline.resolvePendingNotification.mockResolvedValue(null);
      const onOptimisticAdd = jest.fn(() => '_temp_1');
      const onOptimisticSettle = jest.fn();
      const onOptimisticRemove = jest.fn();
      const { result } = await renderHook(() =>
        usePendingOperationSuggestions({ onOptimisticAdd, onOptimisticSettle, onOptimisticRemove }));
      await waitFor(() => expect(result.current.choices.p1).toEqual(EXPENSE_CHOICE));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => { await result.current.accept(EXPENSE); });
      expect(onOptimisticRemove).toHaveBeenCalledWith('_temp_1');
      expect(onOptimisticSettle).not.toHaveBeenCalled();
    });
  });

  describe('dismiss', () => {
    it('deletes the pending row and reloads', async () => {
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      await act(async () => {
        await result.current.dismiss(EXPENSE);
      });
      expect(pipeline.dismissPendingNotification).toHaveBeenCalledWith('p1');
      expect(result.current.suggestions).toEqual([]);
    });

    it('keeps the card when the delete fails', async () => {
      pipeline.dismissPendingNotification.mockRejectedValue(new Error('locked'));
      const { result } = await renderHook(() => usePendingOperationSuggestions());
      await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));

      await act(async () => {
        await result.current.dismiss(EXPENSE);
      });
      expect(result.current.suggestions).toEqual([EXPENSE]);
    });
  });

  // The empty-queue path returned without logging anything, so a `[deck] mount
  // reload` with no line after it meant either "the queue was empty" or "the
  // read threw before it got anywhere" — and the 2026-09-19 export could not be
  // read past that fork. It is also the path that runs on every operation
  // change, so it says so once per emptying rather than once per reload.
  describe('reload diagnostics', () => {
    const emptyLines = (logs) =>
      logs.mock.calls.filter((call) => call[0] === '[deck] reload empty');

    it('reports the first read of a session that finds nothing queued', async () => {
      PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
      const logs = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const { result } = await renderHook(() => usePendingOperationSuggestions());
        await waitFor(() => expect(emptyLines(logs)).toHaveLength(1));

        // Every reload after it finds the same nothing and stays quiet.
        await act(async () => { await result.current.reload(); });
        await act(async () => { await result.current.reload(); });
        expect(emptyLines(logs)).toHaveLength(1);
      } finally {
        logs.mockRestore();
      }
    });

    it('reports the queue emptying out from under a deck that was up', async () => {
      const logs = jest.spyOn(console, 'log').mockImplementation(() => {});
      try {
        const { result } = await renderHook(() => usePendingOperationSuggestions());
        await waitFor(() => expect(result.current.suggestions).toEqual([EXPENSE]));
        logs.mockClear();

        PendingNotificationsDB.getPendingNotifications.mockResolvedValue([]);
        await act(async () => { await result.current.reload(); });
        expect(emptyLines(logs)).toHaveLength(1);

        await act(async () => { await result.current.reload(); });
        expect(emptyLines(logs)).toHaveLength(1);
      } finally {
        logs.mockRestore();
      }
    });
  });
});
