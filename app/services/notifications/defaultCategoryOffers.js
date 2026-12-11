/**
 * Default-category offers: when a shop's other category has become its usual one.
 *
 * A category hint (categoryHints.js) moves one operation and leaves the shop's
 * rule alone. That is right while the default is the shop's most common category.
 * Habits drift, though: a delivery app bound to Groceries can turn into mostly
 * Restaurants, and then every purchase needs the same move. So when the user
 * answers a hint by moving the operation, this module checks whether the
 * category picked now leads the shop's recent history, and if so asks once,
 * under the same row: "Always book as Restaurants? [Make default]".
 *
 * The question is asked only when the category picked:
 * - leads the shop's operations of the last DEFAULT_OFFER_HISTORY_DAYS (the
 *   move just made counts),
 * - was used at least DEFAULT_OFFER_MIN_USES times there, and
 * - was used strictly more often than the rule's category.
 * It is also skipped when the rule no longer holds the category the operation was
 * booked under (edited since), and when the user declined the same switch for the
 * same shop in the last DEFAULT_OFFER_SNOOZE_MS.
 *
 * "Make default" rebinds the shop's rule to that category (the one rule the
 * booking used, scoped as getMerchantRule reads it); from then on, its purchases
 * book there and the old default becomes one of the hints. ✕ keeps the rule and
 * snoozes the question. An unanswered offer lapses after DEFAULT_OFFER_TTL_MS,
 * and the row shows it only while the operation still sits in the category
 * picked.
 *
 * Offers and declines live in one preference (BANK_NOTIFICATIONS_DEFAULT_OFFERS),
 * bounded and pruned on write, behind one write queue. Like hints, they are
 * transient: losing them loses only the question. A change is announced as
 * CATEGORY_HINTS_CHANGED, so the list re-reads hints and offers together.
 */

import * as OperationsDB from '../OperationsDB';
import * as NotificationRulesDB from '../NotificationRulesDB';
import * as PreferencesDB from '../PreferencesDB';
import { appEvents, EVENTS } from '../eventEmitter';
import { formatLocalDate } from '../../utils/dateUtils';
import { withTidiedPayees } from '../../utils/categoryHintUtils';

/** How often the shop must have been booked under the category for an offer. */
export const DEFAULT_OFFER_MIN_USES = 3;

/** How far back "the shop's usual category" looks, in days. */
export const DEFAULT_OFFER_HISTORY_DAYS = 90;

/** How long an unanswered offer is shown under its row. */
export const DEFAULT_OFFER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** How long a declined switch is not offered again for the same shop. */
export const DEFAULT_OFFER_SNOOZE_MS = 90 * 24 * 60 * 60 * 1000;

// Backstops on what is stored. Offers lapse within a week, declines in months.
const OFFERS_MAX = 20;
const DECLINES_MAX = 50;

const OFFERS_KEY = () => PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_DEFAULT_OFFERS;

let writeQueue = Promise.resolve();

/**
 * Run a read-modify-write of the stored offers after every earlier one finished.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
const serialize = (task) => {
  const run = writeQueue.then(task, task);
  writeQueue = run.catch(() => {});
  return run;
};

/**
 * One shop, as its rule is looked up: the merchant key and the bank app.
 * @param {string|null|undefined} merchant
 * @param {string|null|undefined} packageName
 * @returns {string} '' when there is no merchant
 */
export const shopKey = (merchant, packageName) => {
  const key = NotificationRulesDB.normalizeMerchant(merchant);
  return key ? `${key}|${packageName || ''}` : '';
};

const isLiveOffer = (entry, now) => !!entry
  && entry.operationId != null
  && entry.merchant
  && entry.fromCategoryId != null
  && entry.toCategoryId != null
  && now - (Number(entry.at) || 0) < DEFAULT_OFFER_TTL_MS;

const isLiveDecline = (entry, now) => !!entry
  && entry.shop
  && entry.categoryId != null
  && now - (Number(entry.at) || 0) < DEFAULT_OFFER_SNOOZE_MS;

/**
 * The stored offers and declines that have not lapsed. A failed read is none.
 * @param {number} now - epoch ms
 * @returns {Promise<{ offers: Array<Object>, declined: Array<Object> }>}
 */
const readState = async (now) => {
  try {
    const stored = await PreferencesDB.getJsonPreference(OFFERS_KEY(), {});
    const offers = stored && Array.isArray(stored.offers) ? stored.offers : [];
    const declined = stored && Array.isArray(stored.declined) ? stored.declined : [];
    return {
      offers: offers.filter((entry) => isLiveOffer(entry, now)),
      declined: declined.filter((entry) => isLiveDecline(entry, now)),
    };
  } catch (error) {
    console.warn('[defaultCategoryOffers] Failed to read offers:', error);
    return { offers: [], declined: [] };
  }
};

const writeState = async ({ offers, declined }) => {
  await PreferencesDB.setJsonPreference(OFFERS_KEY(), {
    offers: offers.slice(-OFFERS_MAX),
    declined: declined.slice(-DECLINES_MAX),
  });
  appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED);
};

/**
 * The shop's recent history: how often each category was used in the last
 * DEFAULT_OFFER_HISTORY_DAYS, most used first (ties: most recent first).
 */
const recentUsage = async (type, payees, now) => {
  const names = (payees || []).filter(Boolean);
  if (names.length === 0) return [];
  const since = formatLocalDate(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - DEFAULT_OFFER_HISTORY_DAYS),
  );
  return (await OperationsDB.getCategoryUsageForPayees(type, names, { since })) || [];
};

const usesOf = (usage, categoryId) => {
  const entry = usage.find((item) => item && String(item.categoryId) === String(categoryId));
  return entry ? entry.count : 0;
};

/**
 * Whether `categoryId` has overtaken the default in this history: it shares the
 * lead (a tie at the top counts, since only recency orders ties), was used at
 * least DEFAULT_OFFER_MIN_USES times, and strictly more than the default.
 */
const overtakes = (usage, categoryId, defaultCategoryId) => {
  if (categoryId == null || String(categoryId) === String(defaultCategoryId)) return false;
  const top = usage[0];
  if (!top) return false;
  const uses = usesOf(usage, categoryId);
  return uses === top.count && uses >= DEFAULT_OFFER_MIN_USES && uses > usesOf(usage, defaultCategoryId);
};

/**
 * The category that has overtaken a shop's default, or null.
 *
 * @param {{ type: string, payees: Array<string|null|undefined>,
 *   defaultCategoryId: string|number|null, now?: Date }} input
 * @returns {Promise<string|null>}
 */
export const findDefaultCategoryWinner = async ({ type, payees, defaultCategoryId, now = new Date() }) => {
  if ((type !== 'expense' && type !== 'income') || defaultCategoryId == null) return null;
  const usage = await recentUsage(type, payees, now);
  const top = usage[0];
  return top && overtakes(usage, top.categoryId, defaultCategoryId) ? String(top.categoryId) : null;
};

/**
 * After a hint was answered by a move, offer to make the category picked the
 * shop's default if it has become the shop's usual one. Best-effort: a failure
 * means no offer, never a failed move.
 *
 * @param {{ operationId: string|number, categoryId: string|number,
 *   hint: { categoryId: string, type?: string, merchant?: string|null,
 *     packageName?: string|null, payees?: string[] }|null }} answer -
 *   `hint` is the hint just answered, `categoryId` the category picked
 * @returns {Promise<boolean>} whether an offer was recorded
 */
export const noteDefaultOffer = async ({ operationId, categoryId, hint }) => {
  if (operationId == null || categoryId == null || !hint || !hint.merchant || hint.categoryId == null) {
    return false;
  }
  const from = String(hint.categoryId);
  const to = String(categoryId);
  if (from === to) return false;
  const shop = shopKey(hint.merchant, hint.packageName);
  if (!shop) return false;
  try {
    const { declined } = await readState(Date.now());
    if (declined.some((entry) => entry.shop === shop && String(entry.categoryId) === to)) return false;

    // The rule must still book where this operation was booked: an edit in the
    // bindings since then is the user's answer already.
    const rule = await NotificationRulesDB.getMerchantRule(hint.merchant, hint.packageName || null);
    if (!rule || rule.skipCategory || String(rule.categoryId) !== from) return false;

    if (hint.type !== 'expense' && hint.type !== 'income') return false;
    const usage = await recentUsage(hint.type, withTidiedPayees(hint.payees), new Date());
    if (!overtakes(usage, to, from)) return false;

    return await serialize(async () => {
      const now = Date.now();
      const state = await readState(now);
      // A decline may have landed while the history was read.
      if (state.declined.some((entry) => entry.shop === shop && String(entry.categoryId) === to)) return false;
      // One question per shop: a newer move asks it afresh under its own row.
      const offers = state.offers.filter((entry) => String(entry.operationId) !== String(operationId)
        && shopKey(entry.merchant, entry.packageName) !== shop);
      offers.push({
        operationId: String(operationId),
        merchant: hint.merchant,
        packageName: hint.packageName || null,
        fromCategoryId: from,
        toCategoryId: to,
        at: now,
      });
      await writeState({ offers, declined: state.declined });
      return true;
    });
  } catch (error) {
    console.warn('[defaultCategoryOffers] Failed to work out an offer:', error);
    return false;
  }
};

/**
 * Every live offer, keyed by operation id (as a string).
 * @returns {Promise<Object<string, { fromCategoryId: string, toCategoryId: string, at: number }>>}
 */
export const loadDefaultOffers = async () => {
  const offers = {};
  for (const entry of (await readState(Date.now())).offers) {
    offers[String(entry.operationId)] = {
      fromCategoryId: String(entry.fromCategoryId),
      toCategoryId: String(entry.toCategoryId),
      at: Number(entry.at) || 0,
    };
  }
  return offers;
};

const takeOffer = (state, operationId) => {
  const offer = state.offers.find((entry) => String(entry.operationId) === String(operationId));
  if (!offer) return { offer: null, rest: state.offers };
  const shop = shopKey(offer.merchant, offer.packageName);
  return { offer, rest: state.offers.filter((entry) => shopKey(entry.merchant, entry.packageName) !== shop) };
};

/**
 * "Make default": rebind the shop's rule to the offered category.
 *
 * Nothing changes when the rule was edited since the offer was made (it no
 * longer holds the old default); the offer goes either way. A failed write keeps
 * the offer, so the row can ask again.
 *
 * @param {string|number} operationId
 * @returns {Promise<boolean>} whether the shop now books under that category
 */
export const acceptDefaultOffer = (operationId) => serialize(async () => {
  if (operationId == null) return false;
  const state = await readState(Date.now());
  const { offer, rest } = takeOffer(state, operationId);
  if (!offer) return false;
  try {
    const rule = await NotificationRulesDB.getMerchantRule(offer.merchant, offer.packageName || null);
    const current = rule && !rule.skipCategory ? String(rule.categoryId) : null;
    let switched = current === String(offer.toCategoryId);
    if (!switched && current === String(offer.fromCategoryId)) {
      await NotificationRulesDB.upsertMerchantRule(offer.merchant, offer.toCategoryId, offer.packageName || null);
      switched = true;
    }
    await writeState({ offers: rest, declined: state.declined });
    return switched;
  } catch (error) {
    console.warn('[defaultCategoryOffers] Failed to make the category the default:', error);
    return false;
  }
});

/**
 * ✕: keep the rule, and do not offer the same switch for this shop again for
 * DEFAULT_OFFER_SNOOZE_MS.
 *
 * @param {string|number} operationId
 * @returns {Promise<boolean>} whether an offer was answered
 */
export const declineDefaultOffer = (operationId) => serialize(async () => {
  if (operationId == null) return false;
  try {
    const now = Date.now();
    const state = await readState(now);
    const { offer, rest } = takeOffer(state, operationId);
    if (!offer) return false;
    const shop = shopKey(offer.merchant, offer.packageName);
    const declined = state.declined.filter((entry) => !(entry.shop === shop
      && String(entry.categoryId) === String(offer.toCategoryId)));
    declined.push({ shop, categoryId: String(offer.toCategoryId), at: now });
    await writeState({ offers: rest, declined });
    return true;
  } catch (error) {
    console.warn('[defaultCategoryOffers] Failed to decline an offer:', error);
    return false;
  }
});
