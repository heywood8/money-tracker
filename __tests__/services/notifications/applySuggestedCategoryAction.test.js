/**
 * Tests for the receipt's suggested-category button: it moves the operation the
 * receipt names to the category the button names, clears the receipt once that
 * is done, and acts on nothing else.
 *
 * expo-notifications is mocked globally in jest.setup.js.
 */

import * as Notifications from 'expo-notifications';
import { handleApplySuggestedCategoryResponse } from '../../../app/services/notifications/applySuggestedCategoryAction';
import { applyHintCategory } from '../../../app/services/notifications/categoryHints';
import { appEvents, EVENTS } from '../../../app/services/eventEmitter';

jest.mock('../../../app/services/notifications/categoryHints', () => ({
  applyHintCategory: jest.fn(),
}));

const press = (
  data = { operationId: '41', suggestedCategoryId: 'cat-rest', bookedCategoryId: 'cat-groceries' },
  action = 'apply-suggested-category',
) => ({
  actionIdentifier: action,
  notification: {
    request: {
      identifier: 'penny-added-operations-7',
      content: { data: { route: 'addedOperations', ...data } },
    },
  },
});

describe('handleApplySuggestedCategoryResponse', () => {
  let emitSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    applyHintCategory.mockResolvedValue(true);
    Notifications.dismissNotificationAsync.mockResolvedValue();
    emitSpy = jest.spyOn(appEvents, 'emit').mockImplementation(() => {});
  });

  afterEach(() => emitSpy.mockRestore());

  it('moves the operation, clears the receipt and reloads a running app', async () => {
    await expect(handleApplySuggestedCategoryResponse(press())).resolves.toBe(true);

    // With where it was booked, so a stale receipt cannot undo a later choice.
    expect(applyHintCategory).toHaveBeenCalledWith('41', 'cat-rest', { fromCategoryId: 'cat-groceries' });
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-added-operations-7');
    expect(emitSpy).toHaveBeenCalledWith(EVENTS.RELOAD_ALL);
  });

  it('clears the receipt of an operation that is gone or was moved since', async () => {
    applyHintCategory.mockResolvedValue(false);

    await handleApplySuggestedCategoryResponse(press());

    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-added-operations-7');
    // Nothing moved, nothing to reload.
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('leaves the receipt up when the move fails, so "Other…" is still there', async () => {
    applyHintCategory.mockRejectedValue(new Error('db down'));

    await expect(handleApplySuggestedCategoryResponse(press())).resolves.toBe(true);

    expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
  });

  it('clears a receipt that names nothing to move', async () => {
    await handleApplySuggestedCategoryResponse(press({ operationId: '41' }));

    expect(applyHintCategory).not.toHaveBeenCalled();
    expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('penny-added-operations-7');
  });

  it('ignores every other button and a tap on the body', async () => {
    await expect(handleApplySuggestedCategoryResponse(press(undefined, 'acknowledge'))).resolves.toBe(false);
    await expect(handleApplySuggestedCategoryResponse(press(undefined, 'change-category'))).resolves.toBe(false);
    await expect(handleApplySuggestedCategoryResponse(null)).resolves.toBe(false);

    expect(applyHintCategory).not.toHaveBeenCalled();
    expect(Notifications.dismissNotificationAsync).not.toHaveBeenCalled();
  });
});
