/**
 * Tests for the expo-notifications wrapper: permission checks, the Android
 * channel, presenting the pending-operations alert, and the deep-link matcher.
 *
 * expo-notifications is mocked globally in jest.setup.js.
 */

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as localNotifications from '../../../app/services/notifications/localNotifications';

// The handler is installed as a module-load side effect; capture before clears.
const handlerInstalledAtLoad = Notifications.setNotificationHandler.mock.calls.length;

describe('localNotifications', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    Notifications.getPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true });
    Notifications.requestPermissionsAsync.mockResolvedValue({ status: 'granted', granted: true });
    Notifications.scheduleNotificationAsync.mockResolvedValue('id');
    Notifications.setNotificationChannelAsync.mockResolvedValue(null);
    // Re-stub every mock a test may switch to rejecting: clearAllMocks resets
    // calls, not implementations, so a leaked rejection would silently run every
    // later test against the error path.
    Notifications.setNotificationCategoryAsync.mockResolvedValue(null);
    Notifications.dismissNotificationAsync.mockResolvedValue();
  });

  afterAll(() => {
    Platform.OS = originalOS;
  });

  it('installs a foreground notification handler at module load', () => {
    expect(handlerInstalledAtLoad).toBeGreaterThan(0);
  });

  describe('isPendingOperationsResponse', () => {
    it('matches a review-queue deep-link response', () => {
      const response = {
        notification: { request: { content: { data: { route: 'notificationProcessing' } } } },
      };
      expect(localNotifications.isPendingOperationsResponse(response)).toBe(true);
    });

    it('rejects null / unrelated responses', () => {
      expect(localNotifications.isPendingOperationsResponse(null)).toBe(false);
      expect(localNotifications.isPendingOperationsResponse({})).toBe(false);
      expect(
        localNotifications.isPendingOperationsResponse({
          notification: { request: { content: { data: { route: 'somethingElse' } } } },
        }),
      ).toBe(false);
      expect(
        localNotifications.isPendingOperationsResponse({
          notification: { request: { content: { data: {} } } },
        }),
      ).toBe(false);
    });
  });

  describe('areNotificationsGranted', () => {
    it('is true when permission is granted', async () => {
      Notifications.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
      await expect(localNotifications.areNotificationsGranted()).resolves.toBe(true);
    });

    it('is false when permission is denied', async () => {
      Notifications.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
      await expect(localNotifications.areNotificationsGranted()).resolves.toBe(false);
    });

    it('is false (never throws) when the lookup fails', async () => {
      Notifications.getPermissionsAsync.mockRejectedValue(new Error('nope'));
      await expect(localNotifications.areNotificationsGranted()).resolves.toBe(false);
    });
  });

  describe('requestNotificationsPermission', () => {
    it('returns true without prompting when already granted', async () => {
      Notifications.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
      await expect(localNotifications.requestNotificationsPermission()).resolves.toBe(true);
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    });

    it('prompts and returns true when the request is granted', async () => {
      Notifications.getPermissionsAsync.mockResolvedValue({ status: 'undetermined' });
      Notifications.requestPermissionsAsync.mockResolvedValue({ status: 'granted' });
      await expect(localNotifications.requestNotificationsPermission()).resolves.toBe(true);
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
    });

    it('returns false when the request is denied', async () => {
      Notifications.getPermissionsAsync.mockResolvedValue({ status: 'undetermined' });
      Notifications.requestPermissionsAsync.mockResolvedValue({ status: 'denied' });
      await expect(localNotifications.requestNotificationsPermission()).resolves.toBe(false);
    });
  });

  describe('ensureBankAlertsChannelAsync', () => {
    it('creates the Android channel with the given name', async () => {
      await localNotifications.ensureBankAlertsChannelAsync('Bank operations');
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
        localNotifications.BANK_ALERTS_CHANNEL_ID,
        expect.objectContaining({
          name: 'Bank operations',
          importance: Notifications.AndroidImportance.DEFAULT,
        }),
      );
    });

    it('is a no-op on non-Android platforms', async () => {
      Platform.OS = 'ios';
      await localNotifications.ensureBankAlertsChannelAsync('Bank operations');
      expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
    });
  });

  describe('presentPendingOperationsAlert', () => {
    it('schedules a notification carrying the review-queue deep link', async () => {
      await localNotifications.presentPendingOperationsAlert({
        title: 'Transactions to review',
        body: '2 transactions are waiting to be added',
        channelName: 'Bank operations',
      });

      // Channel is ensured first.
      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalled();

      const request = Notifications.scheduleNotificationAsync.mock.calls[0][0];
      expect(request.content.title).toBe('Transactions to review');
      expect(request.content.body).toBe('2 transactions are waiting to be added');
      expect(request.content.data).toEqual({ route: 'notificationProcessing' });
      // Stable identifier so repeated alerts replace instead of stacking.
      expect(request.identifier).toBeDefined();
    });

    it('never throws when scheduling fails', async () => {
      Notifications.scheduleNotificationAsync.mockRejectedValue(new Error('boom'));
      await expect(
        localNotifications.presentPendingOperationsAlert({ title: 't', body: 'b' }),
      ).resolves.toBeUndefined();
    });

    it('registers both button sets with the localized labels', async () => {
      await localNotifications.presentPendingOperationsAlert({
        title: 't',
        body: 'b',
        rejectLabel: 'Отклонить',
        selectLabel: 'Выбрать',
      });

      const categories = Object.fromEntries(
        Notifications.setNotificationCategoryAsync.mock.calls.map(([id, actions]) => [id, actions]),
      );
      expect(Object.keys(categories)).toEqual(
        expect.arrayContaining(['bank-operations-review', 'bank-operations-review-select']),
      );

      const [reject, select] = categories['bank-operations-review'];
      expect(reject.identifier).toBe('reject-pending');
      expect(reject.buttonTitle).toBe('Отклонить');
      // Rejecting is done with the notification, never by launching the app.
      expect(reject.options.opensAppToForeground).toBe(false);
      expect(select.identifier).toBe('select-pending');
      expect(select.buttonTitle).toBe('Выбрать');
      expect(select.options.opensAppToForeground).toBe(true);

      // The select-only set carries the same Select action and nothing else.
      expect(categories['bank-operations-review-select']).toEqual([select]);
    });

    it('offers Reject and names the row when the alert is about one transaction', async () => {
      await localNotifications.presentPendingOperationsAlert(
        { title: '8074 AMD · Ameriabank', body: 'Choose a category' },
        ['pending-1'],
      );

      const request = Notifications.scheduleNotificationAsync.mock.calls[0][0];
      expect(request.content.categoryIdentifier).toBe('bank-operations-review');
      expect(request.content.data).toEqual({
        route: 'notificationProcessing',
        pendingIds: ['pending-1'],
      });
    });

    it('withholds Reject when the alert summarizes several transactions', async () => {
      // The collapsed row does not even name them all, so a single button press
      // must not be able to discard them.
      await localNotifications.presentPendingOperationsAlert(
        { title: '3 transactions are waiting to be added', body: 'lines' },
        ['pending-1', 'pending-2', 'pending-3'],
      );

      const request = Notifications.scheduleNotificationAsync.mock.calls[0][0];
      expect(request.content.categoryIdentifier).toBe('bank-operations-review-select');
      expect(request.content.data).toEqual({ route: 'notificationProcessing' });
    });

    it('withholds Reject when the queued row could not be identified', async () => {
      await localNotifications.presentPendingOperationsAlert({ title: 't', body: 'b' });

      const request = Notifications.scheduleNotificationAsync.mock.calls[0][0];
      expect(request.content.categoryIdentifier).toBe('bank-operations-review-select');
      expect(request.content.data).toEqual({ route: 'notificationProcessing' });
    });

    it('still posts when the button sets cannot be registered', async () => {
      Notifications.setNotificationCategoryAsync.mockRejectedValue(new Error('boom'));

      await localNotifications.presentPendingOperationsAlert({ title: 't', body: 'b' }, ['p1']);

      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled();
    });
  });

  describe('isRejectPendingResponse / isSelectPendingResponse / responsePendingIds', () => {
    const response = (actionIdentifier, data = {}) => ({
      actionIdentifier,
      notification: { request: { identifier: 'penny-pending-operations', content: { data } } },
    });

    it('matches only its own action', () => {
      expect(localNotifications.isRejectPendingResponse(response('reject-pending'))).toBe(true);
      expect(localNotifications.isRejectPendingResponse(response('select-pending'))).toBe(false);
      expect(localNotifications.isRejectPendingResponse(null)).toBe(false);

      expect(localNotifications.isSelectPendingResponse(response('select-pending'))).toBe(true);
      // A tap on the body is not the button: only the button needs dismissing.
      expect(
        localNotifications.isSelectPendingResponse(
          response('expo.modules.notifications.actions.DEFAULT'),
        ),
      ).toBe(false);
      expect(localNotifications.isSelectPendingResponse(null)).toBe(false);
    });

    it('reads the queued row ids the notification was about', () => {
      expect(
        localNotifications.responsePendingIds(response('reject-pending', { pendingIds: ['a', 1] })),
      ).toEqual(['a', '1']);
    });

    it('reads no ids from an alert that carried none', () => {
      expect(localNotifications.responsePendingIds(response('reject-pending'))).toEqual([]);
      expect(
        localNotifications.responsePendingIds(response('reject-pending', { pendingIds: 'nope' })),
      ).toEqual([]);
      expect(localNotifications.responsePendingIds(null)).toEqual([]);
    });
  });

  describe('presentAddedOperationsAlert', () => {
    it('schedules a notification carrying the added-operations deep link', async () => {
      await localNotifications.presentAddedOperationsAlert({
        title: '1299 AMD · Sas',
        body: 'Added automatically',
        channelName: 'Bank operations',
      });

      expect(Notifications.setNotificationChannelAsync).toHaveBeenCalled();

      const request = Notifications.scheduleNotificationAsync.mock.calls[0][0];
      expect(request.content.title).toBe('1299 AMD · Sas');
      expect(request.content.data).toEqual({ route: 'addedOperations' });
    });

    it('uses its own identifier so it never replaces the review alert', async () => {
      await localNotifications.presentPendingOperationsAlert({ title: 'p', body: 'p' });
      await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'a' });

      const [pendingRequest] = Notifications.scheduleNotificationAsync.mock.calls[0];
      const [addedRequest] = Notifications.scheduleNotificationAsync.mock.calls[1];
      expect(pendingRequest.identifier).toBeTruthy();
      expect(addedRequest.identifier).toBeTruthy();
      expect(addedRequest.identifier).not.toBe(pendingRequest.identifier);
    });

    it('stacks instead of replacing, so an unread receipt is never erased', async () => {
      // Each run books different operations; reusing one id would let a later
      // booking silently overwrite the notice of an earlier, unread one.
      await localNotifications.presentAddedOperationsAlert({ title: 'first', body: 'b' }, [1]);
      await localNotifications.presentAddedOperationsAlert({ title: 'second', body: 'b' }, [2]);

      const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
      const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
      expect(first.identifier).not.toBe(second.identifier);
    });

    it('stacks per batch when the operations cannot be identified', async () => {
      const nowSpy = jest.spyOn(Date, 'now');
      nowSpy.mockReturnValueOnce(1_000).mockReturnValueOnce(2_000);

      await localNotifications.presentAddedOperationsAlert({ title: 'first', body: 'b' });
      await localNotifications.presentAddedOperationsAlert({ title: 'second', body: 'b' });

      const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
      const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
      expect(first.identifier).not.toBe(second.identifier);
      nowSpy.mockRestore();
    });

    describe('Regression Tests', () => {
      it('collapses a repeat report of the same booking onto one notification', async () => {
        // Two callers observing the same run (a delayed background wakeup
        // overlapping another) each posted a receipt, so one purchase showed up
        // in the shade twice. Keyed on the operations, the second lands on the
        // first instead of stacking.
        const nowSpy = jest.spyOn(Date, 'now');
        nowSpy.mockReturnValueOnce(1_000).mockReturnValueOnce(2_000);

        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [7]);
        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [7]);

        const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
        const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
        expect(first.identifier).toBe(second.identifier);
        nowSpy.mockRestore();
      });

      it('ignores the order the operation ids arrive in', async () => {
        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [3, 11]);
        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [11, 3]);

        const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
        const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
        expect(first.identifier).toBe(second.identifier);
      });

      it('falls back to a per-post id when every operation id is missing', async () => {
        // A batch of unidentifiable operations must not collapse onto a single
        // shared id — that would erase an earlier unread receipt.
        const nowSpy = jest.spyOn(Date, 'now');
        nowSpy.mockReturnValueOnce(1_000).mockReturnValueOnce(2_000);

        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [null]);
        await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [null]);

        const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
        const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
        expect(first.identifier).not.toBe(second.identifier);
        nowSpy.mockRestore();
      });
    });

    it('keeps the review alert replace-in-place', async () => {
      await localNotifications.presentPendingOperationsAlert({ title: 'p1', body: 'b' });
      await localNotifications.presentPendingOperationsAlert({ title: 'p2', body: 'b' });

      const [first] = Notifications.scheduleNotificationAsync.mock.calls[0];
      const [second] = Notifications.scheduleNotificationAsync.mock.calls[1];
      expect(first.identifier).toBe(second.identifier);
    });

    it('never throws when scheduling fails', async () => {
      Notifications.scheduleNotificationAsync.mockRejectedValue(new Error('boom'));
      await expect(
        localNotifications.presentAddedOperationsAlert({ title: 't', body: 'b' }),
      ).resolves.toBeUndefined();
    });

    it('attaches the acknowledge category, registered with the localized label', async () => {
      await localNotifications.presentAddedOperationsAlert({
        title: 'a', body: 'b', actionLabel: 'Прочитано',
      });

      expect(Notifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
        localNotifications.ADDED_ALERT_CATEGORY_ID,
        [
          expect.objectContaining({
            identifier: localNotifications.ACKNOWLEDGE_ACTION_ID,
            buttonTitle: 'Прочитано',
            // Pressing it must never launch the app.
            options: { opensAppToForeground: false },
          }),
        ],
      );
      const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
      expect(request.content.categoryIdentifier).toBe(localNotifications.ADDED_ALERT_CATEGORY_ID);
      // Nothing was named, so the receipt carries no operation to re-categorize.
      expect(request.content.data).not.toHaveProperty(localNotifications.OPERATION_ID_KEY);
    });

    it('adds "Change category" when the receipt names one operation', async () => {
      await localNotifications.presentAddedOperationsAlert(
        { title: 'a', body: 'b', actionLabel: 'Прочитано', changeCategoryLabel: 'Изменить категорию' },
        ['op-1'],
        'op-1',
      );

      expect(Notifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
        localNotifications.ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
        [
          expect.objectContaining({ identifier: localNotifications.ACKNOWLEDGE_ACTION_ID }),
          expect.objectContaining({
            identifier: localNotifications.CHANGE_CATEGORY_ACTION_ID,
            buttonTitle: 'Изменить категорию',
            // Picking a category happens in the app, so this one opens it.
            options: { opensAppToForeground: true },
          }),
        ],
      );
      const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
      expect(request.content.categoryIdentifier).toBe(
        localNotifications.ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
      );
      // The id the button needs to find the operation again.
      expect(request.content.data[localNotifications.OPERATION_ID_KEY]).toBe('op-1');
    });

    describe('suggested category (a shop that spans several categories)', () => {
      const copy = {
        title: 'a',
        body: 'b',
        actionLabel: 'Прочитано',
        changeCategoryLabel: 'Изменить категорию',
        otherCategoryLabel: 'Другая…',
        suggestedCategoryLabel: 'Рестораны',
      };
      const suggestion = { categoryId: 'cat-rest', fromCategoryId: 'cat-groceries' };

      it('offers the category by name between "Acknowledged" and "Other…"', async () => {
        await localNotifications.presentAddedOperationsAlert(copy, ['op-1'], 'op-1', suggestion);

        const setId = localNotifications.suggestCategoryIdentifier('cat-rest');
        expect(setId.startsWith(localNotifications.SUGGEST_CATEGORY_PREFIX)).toBe(true);
        expect(Notifications.setNotificationCategoryAsync).toHaveBeenCalledWith(setId, [
          expect.objectContaining({ identifier: localNotifications.ACKNOWLEDGE_ACTION_ID }),
          expect.objectContaining({
            identifier: localNotifications.APPLY_SUGGESTED_CATEGORY_ACTION_ID,
            buttonTitle: 'Рестораны',
            // Moving the operation needs nothing from the app.
            options: { opensAppToForeground: false },
          }),
          expect.objectContaining({
            // Same action as "Change category", so it routes the same way.
            identifier: localNotifications.CHANGE_CATEGORY_ACTION_ID,
            buttonTitle: 'Другая…',
            options: { opensAppToForeground: true },
          }),
        ]);
        const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
        expect(request.content.categoryIdentifier).toBe(setId);
        expect(request.content.data).toEqual(expect.objectContaining({
          [localNotifications.OPERATION_ID_KEY]: 'op-1',
          [localNotifications.SUGGESTED_CATEGORY_ID_KEY]: 'cat-rest',
          [localNotifications.BOOKED_CATEGORY_ID_KEY]: 'cat-groceries',
        }));
      });

      it('takes down the receipt about one operation once answered in the app', async () => {
        await localNotifications.presentAddedOperationsAlert(copy, [42], '42', suggestion);
        const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];

        // A numeric id and its string form name the same receipt.
        await localNotifications.dismissAddedOperationsAlertFor('42');

        expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith(request.identifier);
      });

      it('gives each suggested category its own button set', () => {
        // Android reads the set when it builds the notification, so one shared
        // set re-registered per post could hand a receipt another's title.
        expect(localNotifications.suggestCategoryIdentifier('cat-rest'))
          .not.toBe(localNotifications.suggestCategoryIdentifier('cat-fast'));
        expect(localNotifications.suggestCategoryIdentifier('cat-rest'))
          .toBe(localNotifications.suggestCategoryIdentifier('cat-rest'));
      });

      it('falls back to "Change category" when the set cannot be registered', async () => {
        Notifications.setNotificationCategoryAsync.mockImplementation(async (id) => {
          if (id.startsWith(localNotifications.SUGGEST_CATEGORY_PREFIX)) throw new Error('nope');
          return null;
        });

        await localNotifications.presentAddedOperationsAlert(copy, ['op-1'], 'op-1', suggestion);

        const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
        expect(request.content.categoryIdentifier).toBe(
          localNotifications.ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
        );
        expect(request.content.data).not.toHaveProperty(localNotifications.SUGGESTED_CATEGORY_ID_KEY);
      });

      it('offers no suggestion without a name for the button', async () => {
        await localNotifications.presentAddedOperationsAlert(
          { ...copy, suggestedCategoryLabel: null }, ['op-1'], 'op-1', suggestion,
        );

        const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
        expect(request.content.categoryIdentifier).toBe(
          localNotifications.ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
        );
      });

      it('offers no suggestion on a receipt that names no operation', async () => {
        await localNotifications.presentAddedOperationsAlert(copy, ['op-1', 'op-2'], null, suggestion);

        const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
        expect(request.content.categoryIdentifier).toBe(localNotifications.ADDED_ALERT_CATEGORY_ID);
      });

      it('reads the pressed button and the category it names', () => {
        const press = {
          actionIdentifier: localNotifications.APPLY_SUGGESTED_CATEGORY_ACTION_ID,
          notification: { request: { content: { data: { suggestedCategoryId: 'cat-rest' } } } },
        };

        expect(localNotifications.isApplySuggestedCategoryResponse(press)).toBe(true);
        expect(localNotifications.responseSuggestedCategoryId(press)).toBe('cat-rest');
        expect(localNotifications.responseBookedCategoryId(press)).toBeNull();
        expect(localNotifications.responseBookedCategoryId({
          notification: { request: { content: { data: { bookedCategoryId: 'cat-groceries' } } } },
        })).toBe('cat-groceries');
        expect(localNotifications.isApplySuggestedCategoryResponse({ actionIdentifier: 'acknowledge' }))
          .toBe(false);
        expect(localNotifications.responseSuggestedCategoryId({ notification: null })).toBeNull();
      });
    });

    it('carries a numeric operation id as a string', async () => {
      // SQLite hands back integer ids; the payload round-trips through the OS,
      // so the matcher reads strings and the id is normalized on the way out.
      await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' }, [42], 42);

      const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
      expect(request.content.data[localNotifications.OPERATION_ID_KEY]).toBe('42');
    });

    it('keeps the acknowledge-only set when no operation is named', async () => {
      await localNotifications.presentAddedOperationsAlert(
        { title: 'a', body: 'b' },
        ['op-1', 'op-2'],
        null,
      );

      const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
      expect(request.content.categoryIdentifier).toBe(localNotifications.ADDED_ALERT_CATEGORY_ID);
    });

    it('still posts when the category cannot be registered', async () => {
      Notifications.setNotificationCategoryAsync.mockRejectedValue(new Error('nope'));

      await localNotifications.presentAddedOperationsAlert({ title: 'a', body: 'b' });

      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalled();
    });

    it('never lends its Acknowledged button to the review alert', async () => {
      // The review alert has its own button set (Reject / Select); the receipt's
      // one-button "seen" set would answer a question it is not asking.
      await localNotifications.presentPendingOperationsAlert({ title: 'p', body: 'b' });

      const [request] = Notifications.scheduleNotificationAsync.mock.calls[0];
      expect(request.content.categoryIdentifier).not.toBe(
        localNotifications.ADDED_ALERT_CATEGORY_ID,
      );
    });
  });

  describe('isChangeCategoryResponse / responseOperationId', () => {
    const response = (actionIdentifier, data = {}) => ({
      actionIdentifier,
      notification: { request: { identifier: 'penny-added-operations-1', content: { data } } },
    });

    it('matches only the change-category action', () => {
      expect(localNotifications.isChangeCategoryResponse(response('change-category'))).toBe(true);
      expect(localNotifications.isChangeCategoryResponse(response('acknowledge'))).toBe(false);
      expect(localNotifications.isChangeCategoryResponse(null)).toBe(false);
    });

    it('reads the operation id the notification carries', () => {
      expect(
        localNotifications.responseOperationId(response('change-category', { operationId: 'op-1' })),
      ).toBe('op-1');
      expect(
        localNotifications.responseOperationId(response('change-category', { operationId: 42 })),
      ).toBe('42');
    });

    it('returns null when no operation is named', () => {
      expect(localNotifications.responseOperationId(response('change-category'))).toBeNull();
      expect(
        localNotifications.responseOperationId(response('change-category', { operationId: '' })),
      ).toBeNull();
      expect(localNotifications.responseOperationId(null)).toBeNull();
    });
  });

  describe('isAcknowledgeResponse / responseNotificationId', () => {
    const response = (actionIdentifier) => ({
      actionIdentifier,
      notification: { request: { identifier: 'penny-added-operations-1', content: { data: {} } } },
    });

    it('matches only the acknowledge action', () => {
      expect(localNotifications.isAcknowledgeResponse(response('acknowledge'))).toBe(true);
      expect(
        localNotifications.isAcknowledgeResponse(
          response('expo.modules.notifications.actions.DEFAULT'),
        ),
      ).toBe(false);
      expect(localNotifications.isAcknowledgeResponse(null)).toBe(false);
      expect(localNotifications.isAcknowledgeResponse({})).toBe(false);
    });

    it('reads the tray id a response belongs to', () => {
      expect(localNotifications.responseNotificationId(response('acknowledge'))).toBe(
        'penny-added-operations-1',
      );
      expect(localNotifications.responseNotificationId(null)).toBeNull();
      expect(localNotifications.responseNotificationId({})).toBeNull();
    });
  });

  describe('dismissNotificationById', () => {
    it('dismisses by identifier', async () => {
      await localNotifications.dismissNotificationById('abc');
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('abc');
    });

    it('is a no-op without an identifier', async () => {
      await localNotifications.dismissNotificationById(null);
      expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
    });

    it('never throws when the dismissal fails', async () => {
      Notifications.dismissNotificationAsync.mockRejectedValue(new Error('boom'));
      await expect(localNotifications.dismissNotificationById('abc')).resolves.toBeUndefined();
    });
  });

  describe('isAddedOperationsResponse', () => {
    it('matches the added-operations deep link only', async () => {
      const withRoute = (route) => ({
        notification: { request: { content: { data: { route } } } },
      });
      expect(localNotifications.isAddedOperationsResponse(withRoute('addedOperations'))).toBe(true);
      expect(localNotifications.isAddedOperationsResponse(withRoute('notificationProcessing'))).toBe(false);
      expect(localNotifications.isAddedOperationsResponse(null)).toBe(false);
      expect(localNotifications.isAddedOperationsResponse({})).toBe(false);
    });
  });
});
