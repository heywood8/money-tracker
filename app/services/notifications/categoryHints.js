/**
 * Category hints: a second guess for a booking whose shop spans several categories.
 *
 * A merchant rule binds a shop to one category, which is what lets the pipeline
 * book its purchases without asking. Most shops are one thing. Some are not: a
 * food-delivery app is groceries one day, a restaurant the next, fast food the
 * day after. Unbinding such a shop ("don't bind to category") sends every
 * purchase to the review queue, which is the inconvenience the binding exists to
 * avoid. So the rule keeps its default and the booking goes ahead; what this
 * module adds is the shop's *other* habits, offered as a one-tap switch.
 *
 * Nothing is configured. The alternatives come from the shop's own history: the
 * categories its past operations (matched by label, like the review card's
 * source ranking) were booked under, other than the default, used at least
 * HINT_MIN_USES times in the last HINT_HISTORY_DAYS. A shop that is always the
 * same thing gets no hint, so nothing changes for it. Every switch the user makes
 * is itself history, so the hints sharpen as they are used.
 *
 * A hint is recorded per booked operation and offered in two places:
 *
 * - the "operations added" receipt, as a button named after the top alternative
 *   (Android shows at most three actions: "Acknowledged", the alternative, and
 *   "Other…" in place of "Change category");
 * - the operations list, as a strip of up to MAX_HINT_ALTERNATIVES chips under
 *   the row (see CategoryHintRow).
 *
 * It is answered by picking an alternative (the operation moves, the hint goes),
 * by "Acknowledged" on the receipt or ✕ under the row (the default was right),
 * or by the user changing the category any other way (a row whose category is no
 * longer the booked one shows no hint). Unanswered, it lapses after HINT_TTL_MS:
 * it is a question about a purchase made moments ago, not a standing task.
 *
 * Hints live in one preference (BANK_NOTIFICATIONS_CATEGORY_HINTS), bounded and
 * pruned on write. They are transient state like the booked-operations registry:
 * losing them loses nothing but the offer. Writes run through one queue so a
 * booking and an answer landing in the same process cannot overwrite each other.
 * The merchant rule itself is never changed here: picking an alternative books
 * that one operation elsewhere, it does not move the shop. A hint remembers its
 * shop (merchant, bank app, the names it goes by), so that when the alternative
 * picked has become the shop's usual category, defaultCategoryOffers.js can ask
 * whether to make it the default.
 */

import * as OperationsDB from '../OperationsDB';
import * as CategoriesDB from '../CategoriesDB';
import * as PreferencesDB from '../PreferencesDB';
import { appEvents, EVENTS } from '../eventEmitter';
import { formatLocalDate } from '../../utils/dateUtils';
import { withTidiedPayees } from '../../utils/categoryHintUtils';
import { noteDefaultOffer } from './defaultCategoryOffers';

/** How many alternatives a hint carries (the receipt shows the first). */
export const MAX_HINT_ALTERNATIVES = 2;

/**
 * How often the shop must have been booked under a category for it to be
 * offered. One stray booking (a mis-tap, a one-off gift) is not a habit.
 */
export const HINT_MIN_USES = 2;

/** How far back the shop's history is read, in days. */
export const HINT_HISTORY_DAYS = 180;

/** How long an unanswered hint is offered. */
export const HINT_TTL_MS = 3 * 24 * 60 * 60 * 1000;

// Bound on stored hints. Each lapses within days, so this is only a backstop.
const HINTS_MAX = 50;

const HINTS_KEY = () => PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_CATEGORY_HINTS;

let writeQueue = Promise.resolve();

/**
 * Run a read-modify-write of the stored hints after every earlier one finished.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
const serialize = (task) => {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => {});
  return run;
};

const isLiveEntry = (entry, now) => !!entry
  && entry.operationId != null
  && entry.categoryId != null
  && Array.isArray(entry.alternatives)
  && entry.alternatives.length > 0
  && now - (Number(entry.at) || 0) < HINT_TTL_MS;

/**
 * The stored hints that have not lapsed. A failed read is no hints.
 * @param {number} now - epoch ms
 * @returns {Promise<Array<Object>>}
 */
const readLiveHints = async (now) => {
  try {
    const stored = await PreferencesDB.getJsonPreference(HINTS_KEY(), []);
    return (Array.isArray(stored) ? stored : []).filter((entry) => isLiveEntry(entry, now));
  } catch (error) {
    console.warn('[categoryHints] Failed to read hints:', error);
    return [];
  }
};

/**
 * The categories a shop's booking could also belong to: those its history uses,
 * other than the one it was booked under, most-used first.
 *
 * `offerable`, when given, is the set of category ids that may be offered at all
 * (see offerableCategoryIdsFor). It is applied before the cut to
 * MAX_HINT_ALTERNATIVES, so a deleted or hidden category in the history never
 * takes the place of one the user could pick, and the receipt (which shows the
 * first alternative) and the row (which shows them all) offer the same ones.
 *
 * @param {{ type: string, payees: Array<string|null|undefined>,
 *   bookedCategoryId: string|null, offerable?: Set<string>, now?: Date }} input -
 *   `payees` are the names the shop goes by (learned label, raw merchant)
 * @returns {Promise<string[]>} at most MAX_HINT_ALTERNATIVES category ids
 */
export const findAlternativeCategoryIds = async ({
  type, payees, bookedCategoryId, offerable = null, now = new Date(),
}) => {
  if ((type !== 'expense' && type !== 'income') || bookedCategoryId == null) return [];
  const names = (payees || []).filter(Boolean);
  if (names.length === 0) return [];
  const since = formatLocalDate(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - HINT_HISTORY_DAYS),
  );
  const usage = (await OperationsDB.getCategoryUsageForPayees(type, names, { since })) || [];
  return usage
    .filter((entry) => entry
      && entry.categoryId != null
      && String(entry.categoryId) !== String(bookedCategoryId)
      && entry.count >= HINT_MIN_USES
      && (!offerable || offerable.has(String(entry.categoryId))))
    .slice(0, MAX_HINT_ALTERNATIVES)
    .map((entry) => String(entry.categoryId));
};

/**
 * The ids of the categories an operation of this type may be moved to: existing,
 * visible (getAllCategories leaves hidden "shadow" categories out) and of the
 * operation's own kind, so an expense is never offered an income category.
 *
 * @param {string} type - 'expense' | 'income'
 * @returns {Promise<Set<string>>}
 */
export const offerableCategoryIdsFor = async (type) => {
  const categories = (await CategoriesDB.getAllCategories()) || [];
  return new Set(categories
    .filter((category) => category && category.id != null
      && !category.isShadow
      && (!category.categoryType || category.categoryType === type))
    .map((category) => String(category.id)));
};

/**
 * Remember the alternatives offered for one booked operation.
 *
 * `shop` names whose booking it was: the rule's lookup (merchant, bank app), the
 * names its history is matched by, and the operation's type. Optional; a hint
 * without it is still offered, it just never leads to a default-category offer.
 *
 * @param {string|number} operationId
 * @param {string} categoryId - the category it was booked under
 * @param {string[]} alternatives - see findAlternativeCategoryIds
 * @param {{ type?: string, merchant?: string|null, packageName?: string|null,
 *   payees?: Array<string|null|undefined> }|null} [shop]
 * @returns {Promise<void>}
 */
export const recordCategoryHint = (operationId, categoryId, alternatives, shop = null) => serialize(async () => {
  if (operationId == null || categoryId == null) return;
  const ids = (Array.isArray(alternatives) ? alternatives : []).filter((id) => id != null).map(String);
  if (ids.length === 0) return;
  try {
    const now = Date.now();
    const kept = (await readLiveHints(now))
      .filter((entry) => String(entry.operationId) !== String(operationId));
    kept.push({
      operationId: String(operationId),
      categoryId: String(categoryId),
      alternatives: ids.slice(0, MAX_HINT_ALTERNATIVES),
      ...(shop && shop.merchant ? {
        type: shop.type || null,
        merchant: shop.merchant,
        packageName: shop.packageName || null,
        payees: (shop.payees || []).filter(Boolean).map(String),
      } : {}),
      at: now,
    });
    await PreferencesDB.setJsonPreference(HINTS_KEY(), kept.slice(-HINTS_MAX));
    appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED);
  } catch (error) {
    console.warn('[categoryHints] Failed to record a hint:', error);
  }
});

/**
 * Work out and remember the hint for an operation the pipeline just booked.
 * Best-effort: a failure means no hint, never a failed booking.
 *
 * @param {{ operationId: string|number|null, type: string,
 *   categoryId: string|null, payees: Array<string|null|undefined>,
 *   merchant?: string|null, packageName?: string|null }} booking -
 *   `merchant` and `packageName` are the rule's lookup, kept with the hint
 * @returns {Promise<string[]>} the alternatives recorded (empty for none)
 */
export const noteCategoryHint = async ({
  operationId, type, categoryId, payees, merchant = null, packageName = null,
}) => {
  if (operationId == null) return [];
  try {
    const alternatives = await findAlternativeCategoryIds({
      type,
      payees: withTidiedPayees(payees),
      bookedCategoryId: categoryId,
      offerable: await offerableCategoryIdsFor(type),
    });
    if (alternatives.length > 0) {
      await recordCategoryHint(operationId, categoryId, alternatives, { type, merchant, packageName, payees });
    }
    return alternatives;
  } catch (error) {
    console.warn('[categoryHints] Failed to work out a hint:', error);
    return [];
  }
};

/**
 * Every live hint, keyed by operation id (as a string).
 * @returns {Promise<Object<string, { categoryId: string, alternatives: string[], at: number }>>}
 */
export const loadCategoryHints = async () => {
  const hints = {};
  for (const entry of await readLiveHints(Date.now())) {
    hints[String(entry.operationId)] = {
      categoryId: String(entry.categoryId),
      alternatives: entry.alternatives.map(String),
      at: Number(entry.at) || 0,
    };
  }
  return hints;
};

/**
 * Forget the hint for one operation and hand back what it was.
 * @param {string|number} operationId
 * @returns {Promise<Object|null>} the stored entry, or null when there was none
 */
const takeCategoryHint = (operationId) => serialize(async () => {
  if (operationId == null) return null;
  try {
    const stored = await PreferencesDB.getJsonPreference(HINTS_KEY(), []);
    const list = Array.isArray(stored) ? stored : [];
    const entry = list.find((item) => item && String(item.operationId) === String(operationId)) || null;
    if (!entry) return null;
    await PreferencesDB.setJsonPreference(
      HINTS_KEY(),
      list.filter((item) => item && String(item.operationId) !== String(operationId)),
    );
    appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED);
    return isLiveEntry(entry, Date.now()) ? entry : null;
  } catch (error) {
    console.warn('[categoryHints] Failed to clear a hint:', error);
    return null;
  }
});

/**
 * Settle a hint the user answered by moving the operation to `categoryId`: forget
 * the hint, and if the category picked has become the shop's usual one, offer to
 * make it the default (see defaultCategoryOffers.js). The move itself is the
 * caller's: OperationsDB headless, the operations context in the app.
 *
 * @param {string|number} operationId
 * @param {string|number} categoryId - the category the operation now carries
 * @returns {Promise<boolean>} whether a default-category offer was made
 */
export const settleMovedHint = async (operationId, categoryId) => {
  const hint = await takeCategoryHint(operationId);
  if (!hint || categoryId == null) return false;
  return noteDefaultOffer({ operationId, categoryId, hint });
};

/**
 * Forget the hint for one operation (answered, or no longer applicable).
 * @param {string|number} operationId
 * @returns {Promise<boolean>} whether a hint was removed
 */
export const clearCategoryHint = (operationId) => serialize(async () => {
  if (operationId == null) return false;
  try {
    const stored = await PreferencesDB.getJsonPreference(HINTS_KEY(), []);
    const list = Array.isArray(stored) ? stored : [];
    const kept = list.filter((entry) => entry && String(entry.operationId) !== String(operationId));
    if (kept.length === list.length) return false;
    await PreferencesDB.setJsonPreference(HINTS_KEY(), kept);
    appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED);
    return true;
  } catch (error) {
    console.warn('[categoryHints] Failed to clear a hint:', error);
    return false;
  }
});

/**
 * Move an operation to the category the user picked from its hint, then forget
 * the hint. Runs without the app (a receipt button pressed from the shade) as
 * well as in it, so it writes through OperationsDB rather than a context.
 *
 * `fromCategoryId` is the category the hint was about (the one the operation was
 * booked under). A receipt can outlive its question: the user may have moved the
 * operation in the app since, and a press on the stale receipt must not undo that
 * choice. So when the operation is no longer there, nothing moves.
 *
 * A category change moves no money, so no balance needs refreshing; a caller in
 * a running app reloads its lists.
 *
 * @param {string|number} operationId
 * @param {string} categoryId - the alternative picked
 * @param {{ fromCategoryId?: string|number|null }} [options]
 * @returns {Promise<boolean>} whether the operation now carries that category
 */
export const applyHintCategory = async (operationId, categoryId, { fromCategoryId = null } = {}) => {
  if (operationId == null || categoryId == null || categoryId === '') return false;
  const operation = await OperationsDB.getOperationById(operationId);
  if (!operation || operation.type === 'transfer') {
    // Gone, or nothing to categorize: the hint has nothing left to offer.
    await clearCategoryHint(operationId);
    return false;
  }
  if (fromCategoryId != null
    && String(operation.categoryId) !== String(fromCategoryId)
    && String(operation.categoryId) !== String(categoryId)) {
    // Moved elsewhere since the hint was offered: that answer stands.
    await clearCategoryHint(operationId);
    return false;
  }
  if (String(operation.categoryId) !== String(categoryId)) {
    await OperationsDB.updateOperation(operation.id, { categoryId: String(categoryId) });
  }
  await settleMovedHint(operationId, categoryId);
  return true;
};
