/**
 * Tests for the background bank checker: the periodic-run work, both alerts it
 * posts (queued-for-review and auto-added), the enable/disable preference, and OS
 * task registration/reconciliation.
 *
 * The expo-task-manager / expo-background-task native modules are mocked globally
 * in jest.setup.js; the pipeline, notification, and copy ports are mocked here so
 * the orchestration is exercised in isolation.
 */

import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import * as backgroundBankTask from '../../../app/services/notifications/backgroundBankTask';
import * as processMod from '../../../app/services/notifications/processBankNotifications';
import * as localNotifications from '../../../app/services/notifications/localNotifications';
import * as notificationStrings from '../../../app/services/notifications/notificationStrings';
import { collectPendingAlertDetails } from '../../../app/services/notifications/pendingAlertItems';
import { collectAddedAlertDetails } from '../../../app/services/notifications/addedAlertItems';
import { isAppInForeground } from '../../../app/services/notifications/appForeground';
import { getPendingCount } from '../../../app/services/PendingNotificationsDB';
import * as PreferencesDB from '../../../app/services/PreferencesDB';
import { refreshBalanceForecastWidgets } from '../../../app/widgets/balanceForecastWidgetRender';

jest.mock('../../../app/services/notifications/processBankNotifications', () => ({
  isBankNotificationsEnabled: jest.fn(),
  processBankNotifications: jest.fn(),
}));
jest.mock('../../../app/services/notifications/localNotifications', () => ({
  areNotificationsGranted: jest.fn(),
  presentPendingOperationsAlert: jest.fn(),
  presentAddedOperationsAlert: jest.fn(),
}));
jest.mock('../../../app/services/notifications/notificationStrings', () => ({
  // isSingleItemAlert is a pure predicate over the copy's own shape; the run
  // reads it to decide whether the alert may carry a Reject button, so the real
  // one keeps the two in step.
  ...jest.requireActual('../../../app/services/notifications/notificationStrings'),
  getPendingAlertCopy: jest.fn(),
  getAddedAlertCopy: jest.fn(),
}));
jest.mock('../../../app/services/notifications/pendingAlertItems', () => ({
  collectPendingAlertDetails: jest.fn(),
}));
jest.mock('../../../app/services/notifications/addedAlertItems', () => ({
  collectAddedAlertDetails: jest.fn(),
}));
jest.mock('../../../app/services/notifications/appForeground', () => ({
  isAppInForeground: jest.fn(),
}));
jest.mock('../../../app/widgets/balanceForecastWidgetRender', () => ({
  refreshBalanceForecastWidgets: jest.fn(),
}));
jest.mock('../../../app/services/PendingNotificationsDB', () => ({
  getPendingCount: jest.fn(),
}));
jest.mock('../../../app/services/PreferencesDB', () => ({
  PREF_KEYS: {
    BANK_NOTIFICATIONS_BACKGROUND_ALERTS: 'bank_notifications_background_alerts',
    BANK_NOTIFICATIONS_TASK_INTERVAL: 'bank_notifications_task_interval',
  },
  getPreference: jest.fn(),
  getNumberPreference: jest.fn(),
  setPreference: jest.fn(),
}));

// Capture the executor registered at import time, before any mock is cleared.
const defineCall = TaskManager.defineTask.mock.calls.find(
  (c) => c[0] === backgroundBankTask.BACKGROUND_BANK_TASK,
);
const taskExecutor = defineCall ? defineCall[1] : null;

// Enable both gates unless a test overrides them.
const enableBothGates = () => {
  processMod.isBankNotificationsEnabled.mockResolvedValue(true);
  PreferencesDB.getPreference.mockResolvedValue('1'); // background alerts on
};

describe('backgroundBankTask', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    BackgroundTask.getStatusAsync.mockResolvedValue(BackgroundTask.BackgroundTaskStatus.Available);
    TaskManager.isTaskRegisteredAsync.mockResolvedValue(false);
    localNotifications.areNotificationsGranted.mockResolvedValue(true);
    notificationStrings.getPendingAlertCopy.mockResolvedValue({
      title: 'Transactions to review',
      body: '2 transactions are waiting to be added',
      channelName: 'Bank operations',
    });
    notificationStrings.getAddedAlertCopy.mockResolvedValue({
      title: 'Operation added',
      body: 'Added automatically',
      channelName: 'Bank operations',
    });
    getPendingCount.mockResolvedValue(2);
    collectPendingAlertDetails.mockResolvedValue([]);
    collectAddedAlertDetails.mockResolvedValue([]);
    // The interesting case for the background task is a run the user is not
    // watching, so default to the app being off screen.
    isAppInForeground.mockReturnValue(false);
    // No interval recorded → nothing has been registered by this build yet.
    PreferencesDB.getNumberPreference.mockResolvedValue(null);
  });

  describe('task definition', () => {
    it('registers a task executor at module load', () => {
      expect(taskExecutor).toEqual(expect.any(Function));
    });

    it('executor returns Success on a normal run', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 0, skipped: 0 });

      const result = await taskExecutor();

      expect(result).toBe(BackgroundTask.BackgroundTaskResult.Success);
    });

    it('executor returns Failed when the run throws', async () => {
      processMod.isBankNotificationsEnabled.mockRejectedValue(new Error('boom'));

      const result = await taskExecutor();

      expect(result).toBe(BackgroundTask.BackgroundTaskResult.Failed);
    });
  });

  describe('isBackgroundAlertsEnabled / setBackgroundAlertsEnabled', () => {
    it('reads the stored flag ("1" is on)', async () => {
      PreferencesDB.getPreference.mockResolvedValue('1');
      await expect(backgroundBankTask.isBackgroundAlertsEnabled()).resolves.toBe(true);
      expect(PreferencesDB.getPreference).toHaveBeenCalledWith(
        'bank_notifications_background_alerts',
        '0',
      );
    });

    it('defaults to off', async () => {
      PreferencesDB.getPreference.mockResolvedValue('0');
      await expect(backgroundBankTask.isBackgroundAlertsEnabled()).resolves.toBe(false);
    });

    it('persists "1"/"0"', async () => {
      await backgroundBankTask.setBackgroundAlertsEnabled(true);
      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(
        'bank_notifications_background_alerts',
        '1',
      );
      await backgroundBankTask.setBackgroundAlertsEnabled(false);
      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(
        'bank_notifications_background_alerts',
        '0',
      );
    });
  });

  describe('runBackgroundBankCheck', () => {
    it('is a no-op when bank processing is disabled', async () => {
      processMod.isBankNotificationsEnabled.mockResolvedValue(false);

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(processMod.processBankNotifications).not.toHaveBeenCalled();
      expect(localNotifications.presentPendingOperationsAlert).not.toHaveBeenCalled();
      expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
      expect(result.notified).toBe(false);
      expect(result.notifiedAdded).toBe(false);
    });

    it('is a no-op when background alerts are off', async () => {
      processMod.isBankNotificationsEnabled.mockResolvedValue(true);
      PreferencesDB.getPreference.mockResolvedValue('0');

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(processMod.processBankNotifications).not.toHaveBeenCalled();
      expect(result.notified).toBe(false);
    });

    it('posts an alert when the run queues new items and permission is granted', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 1, pending: 2, skipped: 0 });

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(getPendingCount).toHaveBeenCalled();
      expect(notificationStrings.getPendingAlertCopy).toHaveBeenCalledWith(2, []);
      expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalledWith(
        {
          title: 'Transactions to review',
          body: '2 transactions are waiting to be added',
          channelName: 'Bank operations',
        },
        // Two are waiting, so the alert summarizes rather than names one — no
        // row for a Reject button to drop.
        [],
      );
      expect(result.notified).toBe(true);
    });

    it('describes the items this run queued and passes them to the copy', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 2, skipped: 0 });
      const details = [
        { amount: '1299', currency: 'AMD', merchant: 'SAS', missing: 'category' },
        { amount: '4500', currency: 'AMD', merchant: null, missing: 'account_category' },
      ];
      collectPendingAlertDetails.mockResolvedValue(details);

      await backgroundBankTask.runBackgroundBankCheck();

      // Detail collection is scoped to the items this run added, not the queue.
      expect(collectPendingAlertDetails).toHaveBeenCalledWith(2);
      expect(notificationStrings.getPendingAlertCopy).toHaveBeenCalledWith(2, details);
    });

    it('hands the alert the row to reject when one transaction is waiting', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 1, skipped: 0 });
      getPendingCount.mockResolvedValue(1);
      collectPendingAlertDetails.mockResolvedValue([
        { id: 'pending-1', amount: '8074', currency: 'AMD', merchant: 'SAS', missing: 'category' },
      ]);

      await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalledWith(
        expect.any(Object),
        ['pending-1'],
      );
    });

    it('withholds the row when the queue holds more than this run described', async () => {
      // The alert is a summary then: rejecting from it would discard
      // transactions its collapsed row never named.
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 1, skipped: 0 });
      getPendingCount.mockResolvedValue(3);
      collectPendingAlertDetails.mockResolvedValue([
        { id: 'pending-3', amount: '8074', currency: 'AMD', merchant: 'SAS', missing: 'category' },
      ]);

      await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalledWith(
        expect.any(Object),
        [],
      );
    });

    it('still alerts when no details could be described', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 1, skipped: 0 });
      collectPendingAlertDetails.mockResolvedValue([]);

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(notificationStrings.getPendingAlertCopy).toHaveBeenCalledWith(2, []);
      expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalled();
      expect(result.notified).toBe(true);
    });

    it('does not raise the review alert when the run queued nothing new', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 3, pending: 0, skipped: 1, createdItems: [],
      });

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentPendingOperationsAlert).not.toHaveBeenCalled();
      expect(result.notified).toBe(false);
    });

    it('does not alert when notification permission is missing', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 1, pending: 1, skipped: 0 });
      localNotifications.areNotificationsGranted.mockResolvedValue(false);

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentPendingOperationsAlert).not.toHaveBeenCalled();
      expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
      expect(result.notified).toBe(false);
      expect(result.notifiedAdded).toBe(false);
    });

    it('does not check permission at all on a run with nothing to report', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 0, pending: 0, skipped: 4, createdItems: [],
      });

      await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.areNotificationsGranted).not.toHaveBeenCalled();
    });
  });

  describe('task executor — balance-forecast widgets', () => {
    it('redraws them after the run books operations, once its alerts are posted', async () => {
      enableBothGates();
      const order = [];
      localNotifications.presentAddedOperationsAlert.mockImplementation(async () => { order.push('receipt'); });
      refreshBalanceForecastWidgets.mockImplementation(async () => { order.push('widgets'); });
      processMod.processBankNotifications.mockResolvedValue({ created: 2, pending: 0, skipped: 0, createdItems: [] });

      await expect(taskExecutor()).resolves.toBe(BackgroundTask.BackgroundTaskResult.Success);

      expect(order).toEqual(['receipt', 'widgets']);
    });

    it('waits for the draws before the task ends', async () => {
      enableBothGates();
      let drawn;
      refreshBalanceForecastWidgets.mockReturnValue(new Promise((resolve) => { drawn = resolve; }));
      processMod.processBankNotifications.mockResolvedValue({ created: 1, pending: 0, skipped: 0, createdItems: [] });

      let finished = false;
      const task = taskExecutor().then(() => { finished = true; });
      await new Promise((resolve) => setImmediate(resolve));
      expect(finished).toBe(false);

      drawn();
      await task;
      expect(finished).toBe(true);
    });

    it('redraws them even when it may not post the receipt', async () => {
      enableBothGates();
      localNotifications.areNotificationsGranted.mockResolvedValue(false);
      processMod.processBankNotifications.mockResolvedValue({ created: 1, pending: 0, skipped: 0, createdItems: [] });

      await taskExecutor();

      expect(refreshBalanceForecastWidgets).toHaveBeenCalledTimes(1);
    });

    it('leaves them alone when nothing was booked', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({ created: 0, pending: 1, skipped: 0 });

      await taskExecutor();

      expect(refreshBalanceForecastWidgets).not.toHaveBeenCalled();
    });
  });

  describe('categorySuggestionFor', () => {
    const detail = { suggestedCategoryId: 'cat-rest', suggestedCategoryName: 'Restaurants' };
    const items = [{ operationId: 'op-1', categoryId: 'cat-groceries' }];
    const suggest = backgroundBankTask.categorySuggestionFor;

    it('names the single booking\'s first alternative and where it was booked', () => {
      expect(suggest('op-1', items, [detail]))
        .toEqual({ categoryId: 'cat-rest', fromCategoryId: 'cat-groceries' });
      // A built-in category is named through its translation key.
      expect(suggest('op-1', items, [{ suggestedCategoryId: 7, suggestedCategoryNameKey: 'restaurants' }]))
        .toEqual({ categoryId: '7', fromCategoryId: 'cat-groceries' });
      expect(suggest('op-1', [], [detail])).toEqual({ categoryId: 'cat-rest', fromCategoryId: null });
    });

    it('offers nothing where the receipt carries no category buttons', () => {
      expect(suggest(null, items, [detail])).toBeNull();
    });

    it('offers nothing for a batch, a booking without a hint, or a category with no name', () => {
      expect(suggest('op-1', items, [detail, detail])).toBeNull();
      expect(suggest('op-1', items, [{ merchant: 'Sas' }])).toBeNull();
      // The category is gone, so there is nothing to title the button with.
      expect(suggest('op-1', items, [{ suggestedCategoryId: 'x' }])).toBeNull();
      expect(suggest('op-1', items, [])).toBeNull();
      expect(suggest('op-1', items, null)).toBeNull();
    });
  });

  describe('runBackgroundBankCheck — auto-added alert', () => {
    const createdItem = {
      operationId: 'op-1',
      type: 'expense',
      amount: '1299.00',
      currency: 'AMD',
      merchant: 'Sas',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      date: '2026-08-12',
    };

    it('posts a receipt for operations the run auto-created', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 1, pending: 0, skipped: 0, createdItems: [createdItem],
      });
      const details = [{ amount: '1299.00', currency: 'AMD', merchant: 'Sas' }];
      collectAddedAlertDetails.mockResolvedValue(details);

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(collectAddedAlertDetails).toHaveBeenCalledWith([createdItem]);
      expect(notificationStrings.getAddedAlertCopy).toHaveBeenCalledWith(1, details);
      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalledWith(
        {
          title: 'Operation added',
          body: 'Added automatically',
          channelName: 'Bank operations',
        },
        // Keyed on the operations, so a repeat report of this same booking
        // replaces the receipt rather than stacking a second one.
        ['op-1'],
        // One categorizable booking, so the receipt may carry "Change category".
        'op-1',
        // No category hint on the booking, so no category is offered by name.
        null,
      );
      expect(result.notifiedAdded).toBe(true);
      // Nothing was queued, so the review alert stays silent.
      expect(localNotifications.presentPendingOperationsAlert).not.toHaveBeenCalled();
    });

    it('does not post a receipt when nothing was auto-created', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 0, pending: 1, skipped: 0, createdItems: [],
      });

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
      expect(result.notifiedAdded).toBe(false);
    });

    it('posts both alerts when a run books some and queues others', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 2, pending: 1, skipped: 0, createdItems: [createdItem, createdItem],
      });

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalled();
      expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalled();
      expect(notificationStrings.getAddedAlertCopy).toHaveBeenCalledWith(2, []);
      expect(result).toMatchObject({ notified: true, notifiedAdded: true });
    });

    it('still posts the receipt when no details could be described', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 1, pending: 0, skipped: 0, createdItems: [createdItem],
      });
      collectAddedAlertDetails.mockResolvedValue([]);

      const result = await backgroundBankTask.runBackgroundBankCheck();

      expect(notificationStrings.getAddedAlertCopy).toHaveBeenCalledWith(1, []);
      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalled();
      expect(result.notifiedAdded).toBe(true);
    });

    describe('app on screen', () => {
      it('skips the receipt for an operation booked while the app is open', async () => {
        // The receipt exists to surface an otherwise-invisible auto-create; with
        // the app on screen the operation is already in the list the user is
        // looking at, so the tray row would only repeat it.
        enableBothGates();
        isAppInForeground.mockReturnValue(true);
        processMod.processBankNotifications.mockResolvedValue({
          created: 1, pending: 0, skipped: 0, createdItems: [createdItem],
        });

        const result = await backgroundBankTask.runBackgroundBankCheck();

        expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
        expect(result.notifiedAdded).toBe(false);
        // The booking itself still happened and is still reported to the caller.
        expect(result.created).toBe(1);
      });

      it('does not build the receipt copy it is not going to post', async () => {
        enableBothGates();
        isAppInForeground.mockReturnValue(true);
        processMod.processBankNotifications.mockResolvedValue({
          created: 1, pending: 0, skipped: 0, createdItems: [createdItem],
        });

        await backgroundBankTask.runBackgroundBankCheck();

        expect(collectAddedAlertDetails).not.toHaveBeenCalled();
        expect(notificationStrings.getAddedAlertCopy).not.toHaveBeenCalled();
        // Nothing is being posted, so permission is not worth asking about.
        expect(localNotifications.areNotificationsGranted).not.toHaveBeenCalled();
      });

      it('still raises the review alert for items queued while the app is open', async () => {
        // A queued item is a task the user has to come back to, not a receipt for
        // something already done, so it is worth a tray row either way.
        enableBothGates();
        isAppInForeground.mockReturnValue(true);
        processMod.processBankNotifications.mockResolvedValue({
          created: 1, pending: 1, skipped: 0, createdItems: [createdItem],
        });

        const result = await backgroundBankTask.runBackgroundBankCheck();

        expect(localNotifications.presentPendingOperationsAlert).toHaveBeenCalled();
        expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
        expect(result).toMatchObject({ notified: true, notifiedAdded: false });
      });

      it('reads the state at reporting time, not at run start', async () => {
        // The case this feature is really about: a wakeup starts while the app is
        // backgrounded and finishes under an app the user has since opened. The
        // state flips mid-run, so checking it before the pipeline would post a
        // receipt for an operation the user just watched land.
        enableBothGates();
        isAppInForeground.mockReturnValue(false);
        processMod.processBankNotifications.mockImplementation(async () => {
          isAppInForeground.mockReturnValue(true); // user opened the app mid-run
          return { created: 1, pending: 0, skipped: 0, createdItems: [createdItem] };
        });

        const result = await backgroundBankTask.runBackgroundBankCheck();

        expect(localNotifications.presentAddedOperationsAlert).not.toHaveBeenCalled();
        expect(result.notifiedAdded).toBe(false);
      });

      it('posts the receipt when the app is backgrounded again by reporting time', async () => {
        // The mirror case: on screen when the run started, gone by the time it
        // reports — the user has not seen the operation land, so the receipt is
        // still the only way they learn about it.
        enableBothGates();
        isAppInForeground.mockReturnValue(true);
        processMod.processBankNotifications.mockImplementation(async () => {
          isAppInForeground.mockReturnValue(false); // user left the app mid-run
          return { created: 1, pending: 0, skipped: 0, createdItems: [createdItem] };
        });

        const result = await backgroundBankTask.runBackgroundBankCheck();

        expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalled();
        expect(result.notifiedAdded).toBe(true);
      });
    });

    it('offers "Change category" only for the booking the receipt names', async () => {
      // Two bookings under one receipt: the button would not say which row it
      // opens, so it is withheld and the receipt keeps its acknowledge-only set.
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 2,
        pending: 0,
        skipped: 0,
        createdItems: [createdItem, { ...createdItem, operationId: 'op-2' }],
      });

      await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalledWith(
        expect.any(Object),
        ['op-1', 'op-2'],
        null,
        null,
      );
    });

    it('offers the booking\'s likeliest other category by name', async () => {
      // A shop known to span several categories (see categoryHints): the
      // receipt carries the alternative as a button of its own.
      enableBothGates();
      const hinted = { ...createdItem, alternativeCategoryIds: ['cat-rest', 'cat-fast'] };
      processMod.processBankNotifications.mockResolvedValue({
        created: 1, pending: 0, skipped: 0, createdItems: [hinted],
      });
      collectAddedAlertDetails.mockResolvedValue([{
        merchant: 'Sas', suggestedCategoryId: 'cat-rest', suggestedCategoryName: 'Restaurants',
      }]);

      await backgroundBankTask.runBackgroundBankCheck();

      expect(collectAddedAlertDetails).toHaveBeenCalledWith([hinted]);
      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalledWith(
        expect.any(Object), ['op-1'], 'op-1',
        // With the category it was booked under, so a stale press can tell.
        { categoryId: 'cat-rest', fromCategoryId: 'cat-1' },
      );
    });

    it('withholds "Change category" for a transfer, which has no category', async () => {
      enableBothGates();
      processMod.processBankNotifications.mockResolvedValue({
        created: 1,
        pending: 0,
        skipped: 0,
        createdItems: [{ ...createdItem, type: 'transfer', toAccountId: 'acc-2' }],
      });

      await backgroundBankTask.runBackgroundBankCheck();

      expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalledWith(
        expect.any(Object),
        ['op-1'],
        null,
        null,
      );
    });

    describe('Regression Tests', () => {
      it('reports a run it shares with another caller under one receipt id', async () => {
        // Two wakeups landing together are handed the same run's summary and both
        // report it — the caller that performed the run is often an app-open
        // ingestion that posts nothing, so staying quiet would lose the alert.
        // Keying the receipt on the operations is what stops the second report
        // from stacking a second identical row in the shade.
        enableBothGates();
        processMod.processBankNotifications.mockResolvedValue({
          created: 1, pending: 0, skipped: 0, createdItems: [createdItem],
        });

        await backgroundBankTask.runBackgroundBankCheck();
        await backgroundBankTask.runBackgroundBankCheck();

        const [, firstIds] = localNotifications.presentAddedOperationsAlert.mock.calls[0];
        const [, secondIds] = localNotifications.presentAddedOperationsAlert.mock.calls[1];
        expect(firstIds).toEqual(['op-1']);
        expect(secondIds).toEqual(firstIds);
      });

      it('reports operations it could not identify rather than dropping them', async () => {
        enableBothGates();
        processMod.processBankNotifications.mockResolvedValue({
          created: 1, pending: 0, skipped: 0, createdItems: [{ ...createdItem, operationId: null }],
        });

        const result = await backgroundBankTask.runBackgroundBankCheck();

        expect(localNotifications.presentAddedOperationsAlert).toHaveBeenCalledWith(
          expect.any(Object),
          [null],
          // Without an id the button has nothing to open, so it is not offered.
          null,
          null,
        );
        expect(result.notifiedAdded).toBe(true);
      });
    });
  });

  describe('registerBackgroundBankTaskAsync', () => {
    // The interval is a request for "as soon as the OS is willing"; WorkManager
    // still enforces its own 15-minute floor on periodic work.
    it('registers with a 1-minute minimum interval when not yet registered', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(false);

      const ok = await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledWith(
        backgroundBankTask.BACKGROUND_BANK_TASK,
        { minimumInterval: 1 },
      );
      expect(ok).toBe(true);
    });

    it('records the interval it registered with', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(false);

      await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(
        'bank_notifications_task_interval',
        '1',
      );
    });

    it('does not re-register a task already running at the current interval', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(true);
      PreferencesDB.getNumberPreference.mockResolvedValue(1);

      const ok = await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(BackgroundTask.registerTaskAsync).not.toHaveBeenCalled();
      expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
      expect(ok).toBe(true);
    });

    // The OS persists the registration across app updates, so a build that
    // changes the cadence has to tear down the old registration or existing
    // installs keep the old interval forever.
    it('re-registers when the stored interval differs from the current one', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(true);
      PreferencesDB.getNumberPreference.mockResolvedValue(15); // previous build

      const ok = await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalledWith(
        backgroundBankTask.BACKGROUND_BANK_TASK,
      );
      expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledWith(
        backgroundBankTask.BACKGROUND_BANK_TASK,
        { minimumInterval: 1 },
      );
      expect(ok).toBe(true);
    });

    it('re-registers a task registered before the interval was ever recorded', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(true);
      PreferencesDB.getNumberPreference.mockResolvedValue(null);

      await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(BackgroundTask.registerTaskAsync).toHaveBeenCalled();
    });

    it('does nothing when background execution is restricted', async () => {
      BackgroundTask.getStatusAsync.mockResolvedValue(BackgroundTask.BackgroundTaskStatus.Restricted);

      const ok = await backgroundBankTask.registerBackgroundBankTaskAsync();

      expect(BackgroundTask.registerTaskAsync).not.toHaveBeenCalled();
      expect(ok).toBe(false);
    });
  });

  describe('unregisterBackgroundBankTaskAsync', () => {
    it('unregisters a registered task', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(true);

      await backgroundBankTask.unregisterBackgroundBankTaskAsync();

      expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalledWith(
        backgroundBankTask.BACKGROUND_BANK_TASK,
      );
    });

    it('is a no-op when not registered', async () => {
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(false);

      await backgroundBankTask.unregisterBackgroundBankTaskAsync();

      expect(BackgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();
    });
  });

  describe('syncBackgroundBankTaskRegistrationAsync', () => {
    it('registers when both gates are on', async () => {
      enableBothGates();
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(false);

      const registered = await backgroundBankTask.syncBackgroundBankTaskRegistrationAsync();

      expect(BackgroundTask.registerTaskAsync).toHaveBeenCalled();
      expect(registered).toBe(true);
    });

    it('unregisters when a gate is off', async () => {
      processMod.isBankNotificationsEnabled.mockResolvedValue(true);
      PreferencesDB.getPreference.mockResolvedValue('0'); // alerts off
      TaskManager.isTaskRegisteredAsync.mockResolvedValue(true);

      const registered = await backgroundBankTask.syncBackgroundBankTaskRegistrationAsync();

      expect(BackgroundTask.unregisterTaskAsync).toHaveBeenCalled();
      expect(registered).toBe(false);
    });
  });
});
