/**
 * Thin wrapper around expo-notifications for Penny's local (non-push) alerts.
 *
 * Only local, immediately-presented notifications are used — no push tokens and
 * no FCM setup. Two alerts are posted, both from the background task:
 *
 * - **transactions to review** — new items landed in the review queue; tapping
 *   deep-links to the quick-add surface on the operations page, where the queue
 *   is stacked as binding cards over the form (see useNotificationResponseRouter).
 *   It carries two buttons — "Select" (the same deep link, spelled out) and,
 *   when the alert is about a single transaction, "Reject", which drops that
 *   transaction from the queue without opening the app.
 * - **operations added** — the run booked fully-matched operations on its own.
 *   Without it the silent auto-create path is invisible until the user next opens
 *   the app; tapping lands on the operations list where the new rows are. When the
 *   run booked exactly one categorizable operation the receipt also carries
 *   "Change category", which opens that operation's form with the category picker
 *   already up — the one thing an auto-guessed booking usually gets wrong. When
 *   the shop is known to span several categories, the receipt instead offers the
 *   likeliest other one as a button of its own, beside "Other…" (see the
 *   suggestion set below and categoryHints.js).
 *
 * They are separate notifications (distinct identifiers) because they ask for
 * different things: one is a task, the other is a receipt.
 */

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

/** Android channel the pending-operations alert is posted on. */
export const BANK_ALERTS_CHANNEL_ID = 'bank-operations';

/**
 * Data key + value used to route a tapped notification to the review surface.
 * The value keeps its original 'notificationProcessing' wording so an alert
 * posted by an older build (still sitting in the tray across an update) keeps
 * routing after the destination moved to the operations page.
 */
export const NOTIFICATION_ROUTE_KEY = 'route';
export const ROUTE_PENDING_OPERATIONS = 'notificationProcessing';

/**
 * Route value for the "operations added" alert. Distinct from the review route:
 * there is nothing to resolve, so the tap opens the operations list rather than
 * the suggestion deck.
 */
export const ROUTE_ADDED_OPERATIONS = 'addedOperations';

/**
 * Categories (action-button sets) attached to the "transactions to review" alert,
 * and the ids of their actions.
 *
 * The alert asks a question — what is this transaction? — so its buttons are the
 * two answers a user can give without reading the whole queue: "Select" opens the
 * review surface (the same place a tap on the body lands, spelled out as a
 * button), and "Reject" drops the transaction without opening the app at all.
 *
 * Rejecting is offered only for an alert about a *single* transaction, which is
 * why there are two categories: a button that silently discards several
 * transactions at once — some of which the collapsed row does not even name — is
 * not a choice anyone can make from the shade. A multi-transaction alert
 * therefore gets the select-only set, and rejecting stays a per-card action in
 * the review surface.
 *
 * "Reject" declares `opensAppToForeground: false` (Android broadcasts the press
 * and the handlers act on it headless, as with the receipt's "Acknowledged"),
 * while "Select" opens the app precisely because picking a category is what it
 * is for.
 */
export const PENDING_ALERT_CATEGORY_ID = 'bank-operations-review';
export const PENDING_ALERT_SELECT_ONLY_CATEGORY_ID = 'bank-operations-review-select';
export const REJECT_PENDING_ACTION_ID = 'reject-pending';
export const SELECT_PENDING_ACTION_ID = 'select-pending';

/**
 * Data key carrying the ids of the pending rows an alert is about, so the
 * "Reject" handler knows what to drop. Only populated for the single-transaction
 * alert (see the categories above).
 */
export const PENDING_IDS_KEY = 'pendingIds';

/**
 * The "operations added" receipt's default button set, and the id of its action.
 *
 * The receipt is a statement, not a task, so its one useful reply is "seen" —
 * the messenger "mark as read" gesture. The action declares
 * `opensAppToForeground: false`, so pressing it never launches the app: Android
 * broadcasts the response, and the handlers below clear the notification.
 * Pressing an action button does **not** dismiss the notification by itself
 * (Android's auto-cancel only covers a tap on the body), so the dismissal is
 * ours to do — see acknowledgeTask.js for the app-not-running path.
 */
export const ADDED_ALERT_CATEGORY_ID = 'bank-operations-added';
export const ACKNOWLEDGE_ACTION_ID = 'acknowledge';

/**
 * The receipt's other button set: "Acknowledged" plus "Change category".
 *
 * A booking the pipeline made on its own guessed the category from the merchant,
 * and that guess is the part a user most often wants to correct — but correcting
 * it meant finding the row in the list first. The button jumps straight to that
 * operation's form with the category picker open.
 *
 * It names *one* operation, so it is offered only on a receipt about a single
 * booking (a batch receipt does not say which row the button would edit), and
 * only when that operation has a category at all — a transfer does not, so its
 * receipt keeps the acknowledge-only set. Unlike "Acknowledged" it declares
 * `opensAppToForeground: true`: picking a category happens in the app.
 */
export const ADDED_ALERT_RECATEGORIZE_CATEGORY_ID = 'bank-operations-added-category';
export const CHANGE_CATEGORY_ACTION_ID = 'change-category';

/**
 * Data key carrying the id of the operation "Change category" edits. Only
 * populated for the single-booking receipt (see the category above).
 */
export const OPERATION_ID_KEY = 'operationId';

/**
 * The receipt's button set for a shop that spans several categories:
 * "Acknowledged", the shop's likeliest other category by name, and "Other…".
 *
 * The booking went to the shop's default category (its merchant rule), and the
 * shop's history says it is often something else too — a delivery app booked
 * under groceries that is just as often a restaurant. The middle button moves the
 * operation there without opening the app (`opensAppToForeground: false`, handled
 * headless like "Acknowledged"); "Other…" is "Change category" under a shorter
 * title, since Android gives three buttons one row and a long title is cut off.
 * It keeps that action's id, so it routes exactly as "Change category" does.
 *
 * The middle button's title is a category name, so the set differs per category:
 * each suggested category registers its own set (SUGGEST_CATEGORY_PREFIX plus a
 * hash of its id). One shared set re-registered before every post would let two
 * receipts posted close together trade titles, since Android reads the set when
 * the notification is built. A posted notification keeps the buttons it was
 * built with, so re-registering a set later (a language change) leaves it alone.
 */
export const SUGGEST_CATEGORY_PREFIX = 'bank-operations-added-suggest';
export const APPLY_SUGGESTED_CATEGORY_ACTION_ID = 'apply-suggested-category';

/**
 * Data keys carrying the category the suggestion button moves the operation to,
 * and the one it was booked under. Only populated alongside OPERATION_ID_KEY on
 * the suggestion set. The booked one lets a press on a receipt that outlived its
 * question (the operation was moved in the app since) leave that choice alone.
 */
export const SUGGESTED_CATEGORY_ID_KEY = 'suggestedCategoryId';
export const BOOKED_CATEGORY_ID_KEY = 'bookedCategoryId';

// A fixed identifier so a fresh alert replaces the previous one instead of
// stacking a new row every background run.
const PENDING_ALERT_IDENTIFIER = 'penny-pending-operations';

// The auto-added receipt does NOT replace in place: each run's receipt describes
// different operations, so reusing one identifier would let a later booking
// silently erase an unread notice of an earlier one — the exact thing this alert
// exists to prevent. A per-batch identifier stacks them instead (Android groups
// them under the channel once there are several), and the prefix keeps them
// recognizable as ours.
const ADDED_ALERT_PREFIX = 'penny-added-operations';

/**
 * Identifier for a receipt describing exactly these operations.
 *
 * Two runs that book *different* operations must not share an id, or the later
 * would erase the earlier, still-unread notice (see ADDED_ALERT_PREFIX). But two
 * reports of the *same* booking must share one: the ingestion pipeline coalesces
 * overlapping calls into a single run and hands every caller the same summary, so
 * two background wakeups landing together (Doze holds wakeups back and releases
 * several at once) both describe one booking — and minting a fresh id per post is
 * how a single purchase appeared in the shade twice. Keying the id on the
 * operations themselves collapses the repeat onto the row already posted.
 *
 * This is a guard against reporting one booking twice, not against *making* one
 * twice: two operations genuinely booked for the same purchase carry different
 * ids and rightly get their own receipts. Not double-booking is the ingestion
 * pipeline's job (see findExistingOperation).
 *
 * Falls back to a per-post id when no operation ids are known, which keeps the
 * never-erase-an-unread-receipt property for callers that cannot identify them.
 *
 * @param {Array<string|number>} [operationIds] - ids the receipt describes
 * @returns {string}
 */
const addedAlertIdentifier = (operationIds) => {
  const ids = (Array.isArray(operationIds) ? operationIds : [])
    .filter((id) => id != null)
    .map(String)
    .sort();
  if (ids.length === 0) return `${ADDED_ALERT_PREFIX}-${Date.now()}`;
  return `${ADDED_ALERT_PREFIX}-${hashString(ids.join(','))}`;
};

/** djb2 over a string, as an unsigned 32-bit number. */
const hashString = (value) => {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
};

/**
 * The button set id for a receipt suggesting this category (see
 * SUGGEST_CATEGORY_PREFIX for why there is one per category).
 * @param {string|number} categoryId
 * @returns {string}
 */
export const suggestCategoryIdentifier = (categoryId) =>
  `${SUGGEST_CATEGORY_PREFIX}-${hashString(String(categoryId))}`;

// Foreground presentation: show the alert as a banner + in the tray even while
// the app is open, but stay quiet (no sound/badge) — it is a low-urgency nudge.
// Set once at module load so it is in effect for both foreground and headless
// (background task) presentations.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Create (or update the name of) the Android notification channel. No-op on
 * platforms without channels. Safe to call repeatedly.
 *
 * @param {string} [name] - localized channel name shown in system settings
 * @returns {Promise<void>}
 */
export const ensureBankAlertsChannelAsync = async (name) => {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(BANK_ALERTS_CHANNEL_ID, {
      name: name || 'Bank operations',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  } catch (error) {
    // Non-fatal: the notification can still post to the default channel.
  }
};

/**
 * Register (or relabel) the two categories carrying the receipt's buttons — the
 * acknowledge-only set and the one that adds "Change category". Safe to call
 * repeatedly — re-setting an existing category overwrites it, which is how the
 * labels follow a language change.
 *
 * Best-effort: if it fails the receipt still posts, just without its buttons.
 *
 * @param {{ actionLabel?: string, changeCategoryLabel?: string }} [labels]
 * @returns {Promise<void>}
 */
const acknowledgeActionFor = (labels) => ({
  identifier: ACKNOWLEDGE_ACTION_ID,
  buttonTitle: labels.actionLabel || 'Acknowledged',
  // Never launch the app: acknowledging is done with the notification, not
  // in the app. Android delivers the press as a broadcast instead.
  options: { opensAppToForeground: false },
});

const changeCategoryActionFor = (title) => ({
  identifier: CHANGE_CATEGORY_ACTION_ID,
  buttonTitle: title,
  // Picking a category is done in the app, so this one opens it.
  options: { opensAppToForeground: true },
});

export const ensureAddedAlertCategoriesAsync = async (labels = {}) => {
  const acknowledgeAction = acknowledgeActionFor(labels);
  const changeCategoryAction = changeCategoryActionFor(labels.changeCategoryLabel || 'Change category');
  try {
    await Promise.all([
      Notifications.setNotificationCategoryAsync(
        ADDED_ALERT_CATEGORY_ID,
        [acknowledgeAction],
      ),
      Notifications.setNotificationCategoryAsync(
        ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
        [acknowledgeAction, changeCategoryAction],
      ),
    ]);
  } catch (error) {
    // Non-fatal — the receipt is still worth posting without its buttons.
  }
};

/**
 * Register (or relabel) the receipt's suggestion set for one category:
 * "Acknowledged", the category's name, and "Other…" (see SUGGEST_CATEGORY_PREFIX).
 *
 * @param {string|number} categoryId - the suggested category
 * @param {{ actionLabel?: string, suggestedCategoryLabel: string,
 *   otherCategoryLabel?: string }} labels
 * @returns {Promise<boolean>} whether the set is registered; without it the
 *   caller posts the plain "Change category" set instead
 */
export const ensureSuggestCategoryAsync = async (categoryId, labels = {}) => {
  if (categoryId == null || !labels.suggestedCategoryLabel) return false;
  try {
    await Notifications.setNotificationCategoryAsync(
      suggestCategoryIdentifier(categoryId),
      [
        acknowledgeActionFor(labels),
        {
          identifier: APPLY_SUGGESTED_CATEGORY_ACTION_ID,
          buttonTitle: labels.suggestedCategoryLabel,
          // Moving the operation needs nothing from the app: Android broadcasts
          // the press and the handlers update it headless.
          options: { opensAppToForeground: false },
        },
        changeCategoryActionFor(labels.otherCategoryLabel || labels.changeCategoryLabel || 'Other…'),
      ],
    );
    return true;
  } catch (error) {
    return false;
  }
};

/**
 * Register (or relabel) the two categories carrying the review alert's buttons.
 * Safe to call repeatedly — re-setting an existing category overwrites it, which
 * is how the labels follow a language change.
 *
 * Best-effort: if it fails the alert still posts, just without its buttons.
 *
 * @param {{ rejectLabel?: string, selectLabel?: string }} [labels]
 * @returns {Promise<void>}
 */
export const ensurePendingAlertCategoriesAsync = async (labels = {}) => {
  const selectAction = {
    identifier: SELECT_PENDING_ACTION_ID,
    buttonTitle: labels.selectLabel || 'Select',
    // Picking an account/category is done in the app, so this one opens it.
    options: { opensAppToForeground: true },
  };
  const rejectAction = {
    identifier: REJECT_PENDING_ACTION_ID,
    buttonTitle: labels.rejectLabel || 'Reject',
    // Rejecting needs nothing from the app: Android broadcasts the press and the
    // response handlers drop the queued row headless.
    options: { opensAppToForeground: false },
  };
  try {
    await Promise.all([
      Notifications.setNotificationCategoryAsync(
        PENDING_ALERT_CATEGORY_ID,
        [rejectAction, selectAction],
      ),
      Notifications.setNotificationCategoryAsync(
        PENDING_ALERT_SELECT_ONLY_CATEGORY_ID,
        [selectAction],
      ),
    ]);
  } catch (error) {
    // Non-fatal — the alert is still worth posting without its buttons.
  }
};

/**
 * Remove a notification from the tray by id. Best-effort.
 * @param {string} identifier
 * @returns {Promise<void>}
 */
export const dismissNotificationById = async (identifier) => {
  if (!identifier) return;
  try {
    await Notifications.dismissNotificationAsync(identifier);
  } catch (error) {
    // Non-fatal — the user can still swipe the notification away.
  }
};

/**
 * Whether the OS notification permission is currently granted.
 * @returns {Promise<boolean>}
 */
export const areNotificationsGranted = async () => {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch (error) {
    return false;
  }
};

/**
 * Ensure the OS notification permission, prompting the user if it has not been
 * decided yet. Resolves to whether permission is granted afterwards.
 * @returns {Promise<boolean>}
 */
export const requestNotificationsPermission = async () => {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return true;
    const requested = await Notifications.requestPermissionsAsync();
    return requested.status === 'granted';
  } catch (error) {
    return false;
  }
};

/**
 * Post one of the bank alerts. Reusing an identifier updates that notification
 * in place instead of stacking a second row; see each caller for which it wants.
 *
 * The body may be multi-line (one line per transaction): expo-notifications wraps
 * the Android notification in a BigTextStyle, so the collapsed row shows the first
 * line and expanding the shade reveals the rest.
 *
 * @param {string} identifier - notification id
 * @param {string} route - deep-link route value carried in the payload
 * @param {{ title: string, body: string, channelName?: string }} copy
 * @param {string} [categoryIdentifier] - action-button set to attach
 * @param {object} [extraData] - additional payload merged into `data`
 * @returns {Promise<void>}
 */
const presentBankAlert = async (
  identifier,
  route,
  { title, body, channelName },
  categoryIdentifier,
  extraData,
) => {
  await ensureBankAlertsChannelAsync(channelName);
  try {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title,
        body,
        data: { [NOTIFICATION_ROUTE_KEY]: route, ...extraData },
        ...(categoryIdentifier ? { categoryIdentifier } : null),
      },
      // `null` presents the notification immediately, but assigns it to the
      // Android channel above (channelId is read from the content on 8.0+).
      trigger: Platform.OS === 'android'
        ? { channelId: BANK_ALERTS_CHANNEL_ID }
        : null,
    });
  } catch (error) {
    // Non-fatal: a failed alert must never crash the background task.
  }
};

/**
 * Post (or refresh) the "transactions to review" alert.
 *
 * Carries the "Select" button always and "Reject" only when `pendingIds` names
 * exactly one queued row — the alert then describes that one transaction, so
 * rejecting it is a decision the shade actually shows the user enough to make.
 * Anything else (several ids, or none because the caller could not identify
 * them) gets the select-only button set; see the category docs above.
 *
 * @param {{ title: string, body: string, channelName?: string,
 *   rejectLabel?: string, selectLabel?: string }} copy
 * @param {Array<string>} [pendingIds] - queued rows this alert is about
 * @returns {Promise<void>}
 */
export const presentPendingOperationsAlert = async (copy, pendingIds) => {
  const ids = (Array.isArray(pendingIds) ? pendingIds : [])
    .filter((id) => id != null)
    .map(String);
  const rejectable = ids.length === 1;
  await ensurePendingAlertCategoriesAsync(copy);
  return presentBankAlert(
    PENDING_ALERT_IDENTIFIER,
    ROUTE_PENDING_OPERATIONS,
    copy,
    rejectable ? PENDING_ALERT_CATEGORY_ID : PENDING_ALERT_SELECT_ONLY_CATEGORY_ID,
    rejectable ? { [PENDING_IDS_KEY]: ids } : null,
  );
};

/**
 * Post the "operations added" alert — the receipt for operations a background run
 * booked on its own, which would otherwise happen invisibly. A receipt for a new
 * batch stacks rather than replacing the last (see ADDED_ALERT_PREFIX), while a
 * repeat report of the same batch lands on the notification already posted (see
 * addedAlertIdentifier). Carries the "Acknowledged" button that clears it without
 * opening the app.
 *
 * Carries "Change category" on top of "Acknowledged" when `categoryOperationId`
 * names the one operation the receipt is about; the caller decides that (see
 * runBackgroundBankCheck), because only it knows whether the booking has a
 * category to change.
 *
 * With a `suggestion` as well (and its name in the copy), the receipt carries the
 * suggestion set instead: "Acknowledged", that category, "Other…". Should
 * registering it fail, the plain "Change category" set stands in.
 *
 * @param {{ title: string, body: string, channelName?: string, actionLabel?: string,
 *   changeCategoryLabel?: string, suggestedCategoryLabel?: string|null,
 *   otherCategoryLabel?: string }} copy
 * @param {Array<string|number>} [operationIds] - the operations this receipt
 *   describes; supplying them makes a duplicate report collapse instead of
 *   posting a second identical row.
 * @param {string|number|null} [categoryOperationId] - the single operation whose
 *   category the receipt's button edits, or null for the acknowledge-only set
 * @param {{ categoryId: string|number, fromCategoryId?: string|number|null }|null}
 *   [suggestion] - the category to offer by name and the one the operation was
 *   booked under, or null for none
 * @returns {Promise<void>}
 */
export const presentAddedOperationsAlert = async (
  copy,
  operationIds,
  categoryOperationId = null,
  suggestion = null,
) => {
  const suggestedCategoryId = suggestion ? suggestion.categoryId : null;
  await ensureAddedAlertCategoriesAsync(copy);
  const identifier = addedAlertIdentifier(operationIds);
  if (categoryOperationId == null) {
    return presentBankAlert(identifier, ROUTE_ADDED_OPERATIONS, copy, ADDED_ALERT_CATEGORY_ID, null);
  }
  const operationData = { [OPERATION_ID_KEY]: String(categoryOperationId) };
  const suggests = suggestedCategoryId != null
    && await ensureSuggestCategoryAsync(suggestedCategoryId, copy);
  if (suggests) {
    return presentBankAlert(
      identifier,
      ROUTE_ADDED_OPERATIONS,
      copy,
      suggestCategoryIdentifier(suggestedCategoryId),
      {
        ...operationData,
        [SUGGESTED_CATEGORY_ID_KEY]: String(suggestedCategoryId),
        ...(suggestion.fromCategoryId != null
          ? { [BOOKED_CATEGORY_ID_KEY]: String(suggestion.fromCategoryId) }
          : null),
      },
    );
  }
  return presentBankAlert(
    identifier,
    ROUTE_ADDED_OPERATIONS,
    copy,
    ADDED_ALERT_RECATEGORIZE_CATEGORY_ID,
    operationData,
  );
};

/**
 * Clear the receipt about this one operation, if it is still in the tray.
 *
 * A receipt about a single booking has a known identifier (see
 * addedAlertIdentifier), so the app can take it down once the question it asked
 * was answered in the app instead: a category hint picked or dismissed under the
 * row. Best-effort, like every dismissal.
 *
 * @param {string|number} operationId
 * @returns {Promise<void>}
 */
export const dismissAddedOperationsAlertFor = async (operationId) => {
  if (operationId == null) return;
  await dismissNotificationById(addedAlertIdentifier([operationId]));
};

/**
 * Dismiss the "transactions to review" alert from the tray.
 *
 * Used when the review queue empties — every queued item resolved, dismissed, or
 * pruned as a duplicate of an operation the user already recorded — so the shade
 * no longer nags about transactions that are no longer waiting. Best-effort: a
 * failed dismissal is non-fatal (the alert is low-urgency and self-replaces on
 * the next background run).
 *
 * @returns {Promise<void>}
 */
export const dismissPendingOperationsAlert = async () => {
  try {
    await Notifications.dismissNotificationAsync(PENDING_ALERT_IDENTIFIER);
  } catch (error) {
    // Non-fatal — the alert is a low-urgency nudge and will refresh on its own.
  }
};

/**
 * The route a tapped notification carries, or null when it is not one of ours.
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {string|null}
 */
const routeOf = (response) => {
  const data = response?.notification?.request?.content?.data;
  return data ? data[NOTIFICATION_ROUTE_KEY] || null : null;
};

/**
 * Whether a tapped-notification response is Penny's review-queue deep link.
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isPendingOperationsResponse = (response) =>
  routeOf(response) === ROUTE_PENDING_OPERATIONS;

/**
 * Whether a tapped-notification response is the auto-added receipt's deep link.
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isAddedOperationsResponse = (response) =>
  routeOf(response) === ROUTE_ADDED_OPERATIONS;

/**
 * Whether a tapped-notification response is the "Acknowledged" button rather
 * than a tap on the notification itself. Checked before the route matchers: the
 * button means "I've seen it, go away", so it must never also navigate.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isAcknowledgeResponse = (response) =>
  response?.actionIdentifier === ACKNOWLEDGE_ACTION_ID;

/**
 * Whether a response is the review alert's "Reject" button. Checked before the
 * route matchers for the same reason "Acknowledged" is: the press means "drop
 * this one", so it must never also navigate.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isRejectPendingResponse = (response) =>
  response?.actionIdentifier === REJECT_PENDING_ACTION_ID;

/**
 * Whether a response is the review alert's "Select" button rather than a tap on
 * the notification body. Both go to the same place; they differ only in that
 * Android auto-cancels the notification for a body tap and not for a button.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isSelectPendingResponse = (response) =>
  response?.actionIdentifier === SELECT_PENDING_ACTION_ID;

/**
 * Whether a response is the receipt's "Change category" button. Checked before
 * the route matchers like its siblings: it asks for one operation's form, not
 * for the operations list the receipt's body tap opens.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isChangeCategoryResponse = (response) =>
  response?.actionIdentifier === CHANGE_CATEGORY_ACTION_ID;

/**
 * Whether a response is the receipt's suggested-category button. Checked before
 * the route matchers like its siblings: the press answers the receipt where it
 * stands, so it must never also navigate.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {boolean}
 */
export const isApplySuggestedCategoryResponse = (response) =>
  response?.actionIdentifier === APPLY_SUGGESTED_CATEGORY_ACTION_ID;

/**
 * The category a response's suggestion button moves its operation to, as a
 * string, or null when the notification carried none.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {string|null}
 */
export const responseSuggestedCategoryId = (response) => {
  const id = response?.notification?.request?.content?.data?.[SUGGESTED_CATEGORY_ID_KEY];
  return id == null || id === '' ? null : String(id);
};

/**
 * The category a response's receipt says its operation was booked under, as a
 * string, or null when it carried none.
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {string|null}
 */
export const responseBookedCategoryId = (response) => {
  const id = response?.notification?.request?.content?.data?.[BOOKED_CATEGORY_ID_KEY];
  return id == null || id === '' ? null : String(id);
};

/**
 * The operation id a response's notification names, as a string, or null when it
 * carried none (see presentAddedOperationsAlert).
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {string|null}
 */
export const responseOperationId = (response) => {
  const id = response?.notification?.request?.content?.data?.[OPERATION_ID_KEY];
  return id == null || id === '' ? null : String(id);
};

/**
 * The pending-queue row ids a response's notification is about, as strings.
 * Empty when the alert carried none (see presentPendingOperationsAlert).
 *
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {Array<string>}
 */
export const responsePendingIds = (response) => {
  const ids = response?.notification?.request?.content?.data?.[PENDING_IDS_KEY];
  if (!Array.isArray(ids)) return [];
  return ids.filter((id) => id != null).map(String);
};

/**
 * The tray id of the notification a response belongs to, or null.
 * @param {object|null} response - a Notifications.NotificationResponse
 * @returns {string|null}
 */
export const responseNotificationId = (response) =>
  response?.notification?.request?.identifier || null;
