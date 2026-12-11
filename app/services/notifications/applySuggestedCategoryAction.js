/**
 * Handler for the receipt's suggested-category button (see the suggestion set in
 * localNotifications.js and categoryHints.js).
 *
 * The receipt said where a purchase was booked; the button, named after the
 * shop's likeliest other category, says "no, there". It moves the operation and
 * answers the hint, without opening the app: the action declares
 * `opensAppToForeground: false`, so the same handler serves both paths, like
 * "Reject" — `useNotificationResponseRouter` while the app runs, the headless
 * response task (acknowledgeTask.js) when it does not. Both may fire for a
 * backgrounded-but-alive app; the second run finds the operation already moved
 * and the hint gone, so the overlap is harmless.
 *
 * A button press does not clear its notification, so the receipt is cleared
 * here once the move is made: it names a category the operation no longer has.
 * A failed move leaves it up, with "Other…" still there to pick by hand.
 *
 * A receipt can outlive its question: an operation moved in the app since stays
 * where the user put it (see applyHintCategory's `fromCategoryId`), and the
 * receipt is cleared all the same.
 *
 * The move is written straight to the database, so RELOAD_ALL tells a running
 * app (this task can run inside a backgrounded one) to re-read its lists. A
 * headless context has nobody listening, which is harmless.
 */

import {
  dismissNotificationById,
  isApplySuggestedCategoryResponse,
  responseBookedCategoryId,
  responseNotificationId,
  responseOperationId,
  responseSuggestedCategoryId,
} from './localNotifications';
import { applyHintCategory } from './categoryHints';
import { appEvents, EVENTS } from '../eventEmitter';

/**
 * Move the receipt's operation to the suggested category and clear the receipt.
 *
 * The payload is either a NotificationResponse (a press) or a
 * received-notification payload; only our action id is acted on.
 *
 * @param {object|null} payload - a NotificationResponse or TaskManager task data
 * @returns {Promise<boolean>} whether the press was ours to handle
 */
export const handleApplySuggestedCategoryResponse = async (payload) => {
  if (!isApplySuggestedCategoryResponse(payload)) return false;

  const operationId = responseOperationId(payload);
  const categoryId = responseSuggestedCategoryId(payload);
  if (operationId == null || categoryId == null) {
    // Nothing to move: the receipt can only mislead from here on.
    await dismissNotificationById(responseNotificationId(payload));
    return true;
  }

  let moved = false;
  try {
    // False means there is nothing to move: the operation is gone, became a
    // transfer, or was moved elsewhere since. The receipt has nothing left to say.
    moved = await applyHintCategory(operationId, categoryId, {
      fromCategoryId: responseBookedCategoryId(payload),
    });
  } catch (error) {
    console.warn('[applySuggestedCategory] Failed to move the operation:', error);
    return true;
  }
  await dismissNotificationById(responseNotificationId(payload));
  if (moved) appEvents.emit(EVENTS.RELOAD_ALL);
  return true;
};

export default handleApplySuggestedCategoryResponse;
