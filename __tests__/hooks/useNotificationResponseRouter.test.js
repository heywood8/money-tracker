/**
 * Tests for the notification deep-link router hook: it emits
 * OPEN_PENDING_OPERATIONS for a matching tapped notification (cold start and
 * while running), ignores unrelated responses, and cleans up its subscription.
 */

import { renderHook, waitFor, act } from '@testing-library/react-native';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import useNotificationResponseRouter from '../../app/hooks/useNotificationResponseRouter';
import { dismissPendingNotification } from '../../app/services/notifications/processBankNotifications';
import { handleApplySuggestedCategoryResponse } from '../../app/services/notifications/applySuggestedCategoryAction';
import { clearCategoryHint } from '../../app/services/notifications/categoryHints';

jest.mock('../../app/services/notifications/processBankNotifications', () => ({
  dismissPendingNotification: jest.fn(async () => {}),
}));
jest.mock('../../app/services/notifications/applySuggestedCategoryAction', () => ({
  handleApplySuggestedCategoryResponse: jest.fn(async () => true),
}));
jest.mock('../../app/services/notifications/categoryHints', () => ({
  clearCategoryHint: jest.fn(async () => true),
}));

const matchResponse = {
  notification: { request: { content: { data: { route: 'notificationProcessing' } } } },
};

describe('useNotificationResponseRouter', () => {
  let emitSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    emitSpy = jest.spyOn(appEvents, 'emit').mockImplementation(() => {});
    // mockReset (not just clear) so an implementation set by a previous test
    // cannot leak into the next one.
    Notifications.getLastNotificationResponseAsync.mockReset().mockResolvedValue(null);
    Notifications.addNotificationResponseReceivedListener
      .mockReset()
      .mockReturnValue({ remove: jest.fn() });
    Notifications.dismissNotificationAsync.mockReset().mockResolvedValue();
    Notifications.clearLastNotificationResponse.mockReset();
    dismissPendingNotification.mockReset().mockResolvedValue();
  });

  afterEach(() => {
    emitSpy.mockRestore();
  });

  it('emits when launched by tapping the alert (cold start)', async () => {
    Notifications.getLastNotificationResponseAsync.mockResolvedValue(matchResponse);

    const { unmount } = await renderHook(() => useNotificationResponseRouter());

    await waitFor(() =>
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS),
    );
    await unmount();
  });

  it('emits when the alert is tapped while running', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    // The listener is an external event callback and only calls appEvents.emit
    // (no React state update), so it needs no act() wrapper.
    listener(matchResponse);

    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
    await unmount();
  });

  it('emits the added-operations event for the auto-added receipt', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({ notification: { request: { content: { data: { route: 'addedOperations' } } } } });

    // Those operations are already booked, so the review deck must stay closed.
    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_ADDED_OPERATIONS);
    expect(emitSpy).not.toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
    await unmount();
  });

  it('opens the booked operation on "Change category"', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({
      actionIdentifier: 'change-category',
      notification: {
        request: {
          identifier: 'penny-added-operations-1',
          content: { data: { route: 'addedOperations', operationId: 'op-7' } },
        },
      },
    });

    // The press asks for one operation's form, not the list the receipt's body
    // tap opens.
    expect(emitSpy).toHaveBeenCalledWith(
      EVENTS.OPEN_OPERATION_CATEGORY,
      { operationId: 'op-7' },
    );
    expect(emitSpy).not.toHaveBeenCalledWith(EVENTS.OPEN_ADDED_OPERATIONS);
    // Android auto-cancels a body tap but not a button press.
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-added-operations-1');
    await unmount();
  });

  it('falls back to the operations list when the receipt names no operation', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({
      actionIdentifier: 'change-category',
      notification: {
        request: {
          identifier: 'penny-added-operations-1',
          content: { data: { route: 'addedOperations' } },
        },
      },
    });

    // There is no form to open, but the press still asked for the app — landing
    // on the list beats swallowing it.
    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_ADDED_OPERATIONS);
    expect(emitSpy).not.toHaveBeenCalledWith(
      EVENTS.OPEN_OPERATION_CATEGORY,
      expect.anything(),
    );
    await unmount();
  });

  it('delivers "Change category" pressed from a cold start', async () => {
    // Unlike "Reject", this press is what launched the app, so the cold-start
    // replay is the only way it arrives.
    Notifications.getLastNotificationResponseAsync.mockResolvedValue({
      actionIdentifier: 'change-category',
      notification: {
        request: {
          identifier: 'penny-added-operations-1',
          content: { data: { route: 'addedOperations', operationId: 'op-7' } },
        },
      },
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());

    await waitFor(() => expect(emitSpy).toHaveBeenCalledWith(
      EVENTS.OPEN_OPERATION_CATEGORY,
      { operationId: 'op-7' },
    ));
    await unmount();
  });

  it('clears the notification and navigates nowhere on "Acknowledged"', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({
      actionIdentifier: 'acknowledge',
      notification: {
        request: { identifier: 'penny-added-operations-1', content: { data: { route: 'addedOperations' } } },
      },
    });

    // The button means "seen, dismiss it" — pulling the user into the app would
    // defeat its purpose, even though the response carries the added route.
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-added-operations-1');
    expect(emitSpy).not.toHaveBeenCalled();
    await unmount();
  });

  it('opens the review deck and clears the alert on "Select"', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({
      actionIdentifier: 'select-pending',
      notification: {
        request: {
          identifier: 'penny-pending-operations',
          content: { data: { route: 'notificationProcessing' } },
        },
      },
    });

    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
    // Android auto-cancels a tap on the body but not a button press, so the
    // alert would otherwise outlive the review it asked for.
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-pending-operations');
    await unmount();
  });

  it('drops the queued item and navigates nowhere on "Reject"', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({
      actionIdentifier: 'reject-pending',
      notification: {
        request: {
          identifier: 'penny-pending-operations',
          content: { data: { route: 'notificationProcessing', pendingIds: ['pending-1'] } },
        },
      },
    });

    await waitFor(() => expect(dismissPendingNotification).toHaveBeenCalledWith('pending-1'));
    // Rejecting is an answer, not a deep link: it must not pull the user in.
    expect(emitSpy).not.toHaveBeenCalled();
    await unmount();
  });

  it('leaves the body tap alone — only the button needs dismissing', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener(matchResponse);

    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
    expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
    await unmount();
  });

  it('ignores a Reject press replayed on cold start', async () => {
    // Reject never launches the app, so the response the launch hands back is
    // always one the headless task already performed. Re-running it would clear
    // whatever review alert is in the tray now, about another transaction.
    Notifications.getLastNotificationResponseAsync.mockResolvedValue({
      actionIdentifier: 'reject-pending',
      notification: {
        request: {
          identifier: 'penny-pending-operations',
          content: { data: { route: 'notificationProcessing', pendingIds: ['pending-1'] } },
        },
      },
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());

    await waitFor(() => expect(Notifications.getLastNotificationResponseAsync).toHaveBeenCalled());
    expect(dismissPendingNotification).not.toHaveBeenCalled();
    expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
    await unmount();
  });

  it('ignores an unrelated notification response', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({ notification: { request: { content: { data: { route: 'other' } } } } });

    expect(emitSpy).not.toHaveBeenCalled();
    await unmount();
  });

  it('clears a routed deep link so a later launch does not replay it', async () => {
    Notifications.getLastNotificationResponseAsync.mockResolvedValue(matchResponse);

    const { unmount } = await renderHook(() => useNotificationResponseRouter());

    await waitFor(() => expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS));
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
    await unmount();
  });

  it('holds a cold-start deep link until the screens that act on it are mounted', async () => {
    Notifications.getLastNotificationResponseAsync.mockResolvedValue(matchResponse);

    const { rerender, unmount } = await renderHook(
      ({ enabled }) => useNotificationResponseRouter({ enabled }),
      { initialProps: { enabled: false } },
    );
    await waitFor(() => expect(Notifications.getLastNotificationResponseAsync).toHaveBeenCalled());
    // Let the lookup resolve. AppInitializer renders nothing until the database
    // is up, so nobody is subscribed yet and the event must not fire into a void.
    await act(async () => {});
    expect(emitSpy).not.toHaveBeenCalled();

    await act(async () => { rerender({ enabled: true }); });

    expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
    await unmount();
  });

  it('routes a press handed over twice while the screens are unmounted once', async () => {
    // The launch replay and the listener can both carry the press that opened
    // the app; queued before anyone can hear them, they must still collapse
    // into one delivery.
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });
    Notifications.getLastNotificationResponseAsync.mockResolvedValue(matchResponse);

    const { rerender, unmount } = await renderHook(
      ({ enabled }) => useNotificationResponseRouter({ enabled }),
      { initialProps: { enabled: false } },
    );
    await act(async () => {});
    listener(matchResponse);

    await act(async () => { rerender({ enabled: true }); });

    expect(emitSpy).toHaveBeenCalledTimes(1);
    await unmount();
  });

  // The listener is expected to fire for a press that brings a backgrounded app
  // forward, but nothing guarantees it — so the last response is read again on
  // every return to the foreground and routed if it has not been already.
  describe('foreground re-check', () => {
    const selectResponse = {
      actionIdentifier: 'select-pending',
      notification: {
        date: 1700000000000,
        request: {
          identifier: 'penny-pending-operations',
          content: { data: { route: 'notificationProcessing' } },
        },
      },
    };
    const originalState = AppState.currentState;
    let appStateHandler;

    beforeEach(() => {
      appStateHandler = null;
      AppState.currentState = 'background';
      jest.spyOn(AppState, 'addEventListener').mockImplementation((event, callback) => {
        if (event === 'change') appStateHandler = callback;
        return { remove: jest.fn() };
      });
    });

    afterEach(() => {
      AppState.addEventListener.mockRestore();
      AppState.currentState = originalState;
    });

    it('routes a Select press the listener never delivered, once', async () => {
      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await waitFor(() =>
        expect(Notifications.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1),
      );

      // The press brought the app forward; the native side holds the response
      // but no listener callback came with it.
      Notifications.getLastNotificationResponseAsync.mockResolvedValue(selectResponse);
      await act(async () => { appStateHandler('active'); });

      expect(emitSpy).toHaveBeenCalledTimes(1);
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-pending-operations');
      expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();

      // The native side still hands the same response back on the next return
      // (clearing failed or is unsupported): it must not route a second time.
      await act(async () => { appStateHandler('background'); appStateHandler('active'); });
      expect(emitSpy).toHaveBeenCalledTimes(1);
      await unmount();
    });

    it('skips a press the listener already delivered', async () => {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      listener(selectResponse);
      expect(emitSpy).toHaveBeenCalledTimes(1);

      Notifications.getLastNotificationResponseAsync.mockResolvedValue(selectResponse);
      await act(async () => { appStateHandler('active'); });

      expect(emitSpy).toHaveBeenCalledTimes(1);
      await unmount();
    });

    it('never re-runs Reject from a foreground return', async () => {
      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await waitFor(() =>
        expect(Notifications.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1),
      );

      // Reject was performed headless when it was pressed; the row it named is
      // gone, and re-running it would act on whatever alert is in the tray now.
      Notifications.getLastNotificationResponseAsync.mockResolvedValue({
        actionIdentifier: 'reject-pending',
        notification: {
          request: {
            identifier: 'penny-pending-operations',
            content: { data: { route: 'notificationProcessing', pendingIds: ['pending-1'] } },
          },
        },
      });
      await act(async () => { appStateHandler('active'); });

      expect(dismissPendingNotification).not.toHaveBeenCalled();
      expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
      expect(emitSpy).not.toHaveBeenCalled();
      await unmount();
    });
  });

  describe('the receipt\'s suggested-category button', () => {
    const suggestPress = {
      actionIdentifier: 'apply-suggested-category',
      notification: {
        date: 1000,
        request: {
          identifier: 'penny-added-operations-7',
          content: { data: { route: 'addedOperations', operationId: '41', suggestedCategoryId: 'cat-rest' } },
        },
      },
    };

    beforeEach(() => {
      handleApplySuggestedCategoryResponse.mockReset().mockResolvedValue(true);
      clearCategoryHint.mockReset().mockResolvedValue(true);
    });

    it('moves the operation and navigates nowhere', async () => {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      listener(suggestPress);

      expect(handleApplySuggestedCategoryResponse).toHaveBeenCalledWith(suggestPress);
      await act(async () => {});
      // The press answers the receipt; it must not also open a screen.
      expect(emitSpy).not.toHaveBeenCalledWith(EVENTS.OPEN_ADDED_OPERATIONS);
      expect(emitSpy).not.toHaveBeenCalledWith(EVENTS.OPEN_OPERATION_CATEGORY, expect.anything());
      await unmount();
    });

    it('does not re-run a press replayed at a cold start', async () => {
      // The headless task already performed it when it happened.
      Notifications.getLastNotificationResponseAsync.mockResolvedValue(suggestPress);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await waitFor(() => expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled());

      expect(handleApplySuggestedCategoryResponse).not.toHaveBeenCalled();
      await unmount();
    });

    it('is not re-read as a deep link on a return to the foreground', async () => {
      let foreground;
      const addListener = jest.spyOn(AppState, 'addEventListener').mockImplementation((event, cb) => {
        if (event === 'change') foreground = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await act(async () => {});
      Notifications.getLastNotificationResponseAsync.mockResolvedValue(suggestPress);
      await act(async () => {
        foreground('background');
        foreground('active');
      });

      expect(handleApplySuggestedCategoryResponse).not.toHaveBeenCalled();
      addListener.mockRestore();
      await unmount();
    });

    it('answers the category hint when the receipt is acknowledged', async () => {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      listener({ ...suggestPress, actionIdentifier: 'acknowledge' });

      await waitFor(() => expect(clearCategoryHint).toHaveBeenCalledWith('41'));
      expect(handleApplySuggestedCategoryResponse).not.toHaveBeenCalled();
      await unmount();
    });
  });

  // Regression: only deep links used to clear the native "last response" slot,
  // so an answered "Acknowledged" or "Reject" stayed in it. The 2026-09-07 log
  // has one from 06:00:25 still coming back at 10:27:18, replayed at two cold
  // starts in between — and while it sits there it answers the launch lookup
  // that a real "Select" press should have answered, so the app opens on its
  // default tab with no review deck.
  describe('the native last-response slot', () => {
    const terminalPress = (actionIdentifier, identifier, route) => ({
      actionIdentifier,
      notification: { request: { identifier, content: { data: { route } } } },
    });

    it('is cleared after "Acknowledged"', async () => {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      listener(terminalPress('acknowledge', 'penny-added-operations-1', 'addedOperations'));

      // Cleared after a verifying re-read of the slot, so this settles a tick later.
      await waitFor(() => expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled());
      await unmount();
    });

    it('is cleared after "Reject"', async () => {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      listener(terminalPress('reject-pending', 'penny-pending-operations', 'notificationProcessing'));

      await waitFor(() => expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled());
      await unmount();
    });

    it('never performs the same terminal press twice', async () => {
      const press = terminalPress('acknowledge', 'penny-added-operations-1', 'addedOperations');
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });
      // The slot keeps handing the same press back — a clear that silently
      // failed, or a platform that ignores it.
      Notifications.getLastNotificationResponseAsync.mockResolvedValue(press);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await waitFor(() => expect(Notifications.dismissNotificationAsync).toHaveBeenCalled());
      listener(press);
      await act(async () => {});

      expect(Notifications.dismissNotificationAsync).toHaveBeenCalledTimes(1);
      await unmount();
    });
  });

  // The other half of clearing the slot: it must never take a press with it.
  // `clearLastNotificationResponse` empties whatever is there, and the gap
  // between reading a response and finishing with it was measured at one
  // millisecond in the log — long enough for the OS to write the press the user
  // just made.
  it('leaves a newer press in the slot alone when settling an older one', async () => {
    jest.useFakeTimers();
    try {
      let listener;
      Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
        listener = cb;
        return { remove: jest.fn() };
      });
      let slot = null;
      Notifications.getLastNotificationResponseAsync.mockImplementation(async () => slot);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await act(async () => {});

      // The user presses "Select" just as the older Acknowledged is being settled.
      slot = {
        actionIdentifier: 'select-pending',
        notification: {
          request: {
            identifier: 'penny-pending-operations',
            content: { data: { route: 'notificationProcessing' } },
          },
        },
      };
      listener({
        actionIdentifier: 'acknowledge',
        notification: {
          request: { identifier: 'penny-added-operations-1', content: { data: { route: 'addedOperations' } } },
        },
      });
      await act(async () => {});

      expect(Notifications.clearLastNotificationResponse).not.toHaveBeenCalled();
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('settles a response it has no route for, instead of leaving it in the slot', async () => {
    let listener;
    Notifications.addNotificationResponseReceivedListener.mockImplementation((cb) => {
      listener = cb;
      return { remove: jest.fn() };
    });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    listener({ notification: { request: { identifier: 'someone-elses', content: { data: {} } } } });

    await waitFor(() => expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled());
    expect(emitSpy).not.toHaveBeenCalled();
    await unmount();
  });

  it('keeps retrying the lookup after a read fails', async () => {
    jest.useFakeTimers();
    try {
      Notifications.getLastNotificationResponseAsync
        .mockRejectedValueOnce(new Error('slot unavailable'))
        .mockResolvedValue(matchResponse);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await act(async () => {});
      expect(emitSpy).not.toHaveBeenCalled();

      await act(async () => { jest.advanceTimersByTime(300); });
      await act(async () => {});

      expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  // The slot is filled asynchronously: on 2026-09-07 a read returned a stale
  // response one millisecond before the listener delivered the real one. On a
  // cold start the listener can miss its window altogether, so an empty lookup
  // is retried rather than treated as "the app was opened from the launcher".
  it('picks up a launch deep link that lands in the slot after the first read', async () => {
    jest.useFakeTimers();
    try {
      Notifications.getLastNotificationResponseAsync
        .mockResolvedValueOnce(null)
        .mockResolvedValue(matchResponse);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await act(async () => {});
      expect(emitSpy).not.toHaveBeenCalled();

      await act(async () => { jest.advanceTimersByTime(300); });
      await act(async () => {});

      expect(emitSpy).toHaveBeenCalledWith(EVENTS.OPEN_PENDING_OPERATIONS);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops re-reading the slot once a deep link has been routed', async () => {
    jest.useFakeTimers();
    try {
      Notifications.getLastNotificationResponseAsync.mockResolvedValue(matchResponse);

      const { unmount } = await renderHook(() => useNotificationResponseRouter());
      await act(async () => {});
      const readsAfterHit = Notifications.getLastNotificationResponseAsync.mock.calls.length;

      await act(async () => { jest.advanceTimersByTime(3000); });
      await act(async () => {});

      expect(Notifications.getLastNotificationResponseAsync).toHaveBeenCalledTimes(readsAfterHit);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('removes the response listener on unmount', async () => {
    const remove = jest.fn();
    Notifications.addNotificationResponseReceivedListener.mockReturnValue({ remove });

    const { unmount } = await renderHook(() => useNotificationResponseRouter());
    await unmount();

    expect(remove).toHaveBeenCalled();
  });
});
