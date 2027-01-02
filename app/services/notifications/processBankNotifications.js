/**
 * Ingestion pipeline: read recent bank notifications, parse them, resolve
 * account/category, and either create an operation (when fully matched) or
 * enqueue the item for review.
 *
 * Processing model (per the feature design): auto-create when the card resolves to
 * an account and the merchant resolves to both a category and a display-name (label)
 * binding; otherwise queue. Already-processed notifications are skipped
 * using a rolling set of signatures persisted in preferences, because the native
 * listener exposes a pull-only rolling window with no per-item "seen" state.
 *
 * That signature is keyed on the notification's post time, so a bank that
 * re-posts or updates a notification presents it as new — and the signature
 * window is bounded, so an old one eventually rolls off. Either way the same
 * transaction can reach this pipeline twice, which is why a rejected one is also
 * remembered by content (DismissedNotificationsDB) and skipped here.
 */

import { getRecentNotifications } from '../NotificationAccess';
import * as PreferencesDB from '../PreferencesDB';
import * as OperationsDB from '../OperationsDB';
import * as AccountsDB from '../AccountsDB';
import * as Currency from '../currency';
import * as NotificationRulesDB from '../NotificationRulesDB';
import * as PendingNotificationsDB from '../PendingNotificationsDB';
import * as DismissedNotificationsDB from '../DismissedNotificationsDB';
import {
  serializeLabels, sanitizeLabel, normalizeMerchantLabel, serializeSanitizedLabels, prependPrimaryLabel,
} from '../../utils/labelUtils';
import { appEvents, EVENTS } from '../eventEmitter';
import { parseBankNotification, itemRequiresCategory } from './parseBankNotification';
import { createChargeDetails, isFacelessCharge } from './chargeDetails';
import { ensureCustomTemplatesLoaded } from './customTemplates';
import { resolveNotification } from './resolveNotification';
import { learnAccountBinding } from './accountBindings';
import { findMatchingOperation, reconcilePendingNotifications, rememberBookedOperation, loadBookedPayees } from './duplicateOperations';
import { dismissPendingOperationsAlert } from './localNotifications';
import { noteCategoryHint } from './categoryHints';
import { startTrace, traceAsync } from '../perfTrace';
import { localDateOf, todayLocalDate } from '../../utils/dateUtils';

// A pass that found nothing new to do is held to a much higher bar before it is
// worth a log line. The feed re-runs this every three seconds while it is open,
// so an idle pass logging at the normal threshold would emit a line every tick —
// rewriting the day's log file, evicting the 500-entry ring within the hour, and
// burying the one slow run somebody actually opened the log to find.
const IDLE_PASS_LOG_MS = 3000;

// Cap on remembered signatures. The native side keeps a rolling window of 50
// notifications, and saveSignatures always keeps the signature of every one of
// them; the rest of the room holds the newest older ones.
const MAX_SIGNATURES = 100;

/**
 * Stable, compact signature for a raw notification so re-processing the same
 * one is a no-op. Combines post time with a hash of the text.
 * @param {{ postTime?: number, text?: string }} notification
 * @returns {string}
 */
export const notificationSignature = (notification) => {
  const text = notification?.text || '';
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return `${notification?.postTime || 0}:${hash}`;
};

/**
 * Whether bank-notification processing is enabled (default off).
 * @returns {Promise<boolean>}
 */
export const isBankNotificationsEnabled = async () => {
  const value = await PreferencesDB.getPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_ENABLED,
    '0',
  );
  return value === '1' || value === 'true';
};

/**
 * Enable/disable bank-notification processing.
 * @param {boolean} enabled
 * @returns {Promise<void>}
 */
export const setBankNotificationsEnabled = async (enabled) => {
  await PreferencesDB.setPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_ENABLED,
    enabled ? '1' : '0',
  );
};

const loadSignatures = async () => {
  const sigs = await PreferencesDB.getJsonPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_PROCESSED_SIGS,
    [],
  );
  return Array.isArray(sigs) ? sigs : [];
};

const saveSignatures = async (sigs, currentWindow = []) => {
  // A blind tail trim did not keep the newest 50 notifications covered: the
  // native window replaces an updated notification in place, but each update of
  // an ongoing one (music, navigation, a download) arrives with a new post time
  // and so a new signature, and a hundred of those pushed out the signature of a
  // bank notification still sitting in the window. It was then processed again:
  // booked a second time if its operation had been deleted or edited, or queued
  // as a second review card. Keep every signature of the current window, then
  // fill the remaining room with the newest others.
  const inWindow = new Set(currentWindow);
  const current = sigs.filter(sig => inWindow.has(sig));
  const older = sigs.filter(sig => !inWindow.has(sig));
  const room = Math.max(0, MAX_SIGNATURES - current.length);
  const trimmed = [...older.slice(Math.max(0, older.length - room)), ...current];
  await PreferencesDB.setJsonPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_PROCESSED_SIGS,
    trimmed,
  );
};

/**
 * Local "YYYY-MM-DD" for an epoch-millis post time, or null if unusable.
 *
 * Local, not UTC: a purchase at 01:00 in UTC+4 is the user's today, and the rest
 * of the app (operation dates, balance history, month keys) agrees.
 */
const isoDateFromPostTime = (postTime) => (postTime ? localDateOf(postTime) : null);

/**
 * Build the amount + multi-currency fields for booking a parsed notification
 * against an account whose currency may differ from the notification's.
 *
 * A bank notification can be charged in a currency other than the card's account
 * currency (e.g. a 129.99 EUR purchase on an AMD card). This mirrors how a
 * manually-entered foreign-currency operation is stored so the balance is hit in
 * the account currency while the original foreign value is preserved:
 *   amount              = value in the account currency (what hits the balance)
 *   destinationAmount   = original notification amount (foreign currency)
 *   exchangeRate        = account→foreign rate
 *   sourceCurrency      = foreign currency
 *   destinationCurrency = account currency
 *
 * The conversion uses the *current* exchange rate (live, with offline fallback),
 * the same source the operation form uses. When the currencies already match (or
 * either is unknown) the amount is booked as-is.
 *
 * @param {{ amount: string, currency: string }} item - parsed descriptor / pending row
 * @param {string|null|undefined} accountCurrency - currency of the booking account
 * @returns {Promise<Object|null>} operation field overrides, or null when a
 *   conversion is required but no exchange rate is available (caller must not
 *   book a wrong amount — leave it for manual review).
 */
export const buildOperationCurrencyFields = async (item, accountCurrency) => {
  if (!accountCurrency || !item.currency || item.currency === accountCurrency) {
    // Same currency (or unknown account): book as-is, but normalize to the
    // account currency's decimal places when known, matching the manual-entry
    // path (useOperationForm) so notification and hand-entered amounts agree.
    return {
      amount: accountCurrency
        ? Currency.formatAmount(item.amount, accountCurrency)
        : item.amount,
    };
  }

  // foreign → account rate (e.g. EUR→AMD), at the current rate.
  const { rate } = await Currency.fetchLiveExchangeRate(item.currency, accountCurrency);
  if (!rate) return null;

  const convertedAmount = Currency.convertAmount(item.amount, item.currency, accountCurrency, rate);
  if (!convertedAmount) return null;

  // Store the account→foreign rate, inverted with decimal precision.
  const exchangeRate = Currency.invertRate(rate);
  if (!exchangeRate) return null;

  return {
    amount: convertedAmount,                                              // account currency
    destinationAmount: Currency.formatAmount(item.amount, item.currency), // foreign currency
    exchangeRate,                                                         // account→foreign
    sourceCurrency: item.currency,                                        // foreign currency
    destinationCurrency: accountCurrency,                                 // account currency
  };
};

/**
 * Build the amount + multi-currency fields for booking an ATM-withdrawal transfer
 * from the card (source) account into the bound cash (target) account.
 *
 * The notification amount is charged in `item.currency`. It becomes the transfer's
 * source-side `amount` (in the source account currency); when the target account's
 * currency differs it is additionally converted to a `destinationAmount` at the
 * current rate, mirroring how a manual multi-currency transfer is stored:
 *   amount            = value leaving the source account (source currency)
 *   destinationAmount = value entering the target account (target currency)
 *   exchangeRate      = source -> target rate
 *
 * When every currency already agrees the amount is booked as-is and the balance
 * layer mirrors it to the target side.
 *
 * @param {{ amount: string, currency: string }} item - parsed descriptor / pending row
 * @param {string|null|undefined} sourceCurrency - currency of the card account
 * @param {string|null|undefined} targetCurrency - currency of the cash account
 * @returns {Promise<Object|null>} operation field overrides, or null when a
 *   required exchange rate is unavailable (caller must not book a wrong amount).
 */
export const buildTransferCurrencyFields = async (item, sourceCurrency, targetCurrency) => {
  // 1. Amount leaving the source account, expressed in the source currency.
  let sourceAmount;
  if (!sourceCurrency || !item.currency || item.currency === sourceCurrency) {
    sourceAmount = sourceCurrency
      ? Currency.formatAmount(item.amount, sourceCurrency)
      : item.amount;
  } else {
    const { rate } = await Currency.fetchLiveExchangeRate(item.currency, sourceCurrency);
    if (!rate) return null;
    const converted = Currency.convertAmount(item.amount, item.currency, sourceCurrency, rate);
    if (!converted) return null;
    sourceAmount = converted;
  }

  // 2. Same-currency transfer: the target receives the identical amount (the
  //    balance layer defaults destinationAmount to amount), so no extra fields.
  if (!targetCurrency || !sourceCurrency || targetCurrency === sourceCurrency) {
    return { amount: sourceAmount };
  }

  // 3. Cross-currency transfer: convert to the target currency at the current rate.
  const { rate } = await Currency.fetchLiveExchangeRate(sourceCurrency, targetCurrency);
  if (!rate) return null;
  const destinationAmount = Currency.convertAmount(sourceAmount, sourceCurrency, targetCurrency, rate);
  if (!destinationAmount) return null;

  return {
    amount: sourceAmount,             // source account currency
    destinationAmount,                // target account currency
    exchangeRate: rate,               // source -> target
    sourceCurrency,
    destinationCurrency: targetCurrency,
  };
};

/**
 * The account bound as the destination for ATM cash-withdrawal transfers, or null
 * when none is bound yet (or the bound account was since deleted). Resolved from
 * a preference set the first time the user reviews an ATM CASH notification.
 * @returns {Promise<Object|null>} the account row, or null
 */
export const resolveAtmTargetAccount = async () => {
  const id = await PreferencesDB.getNumberPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_ATM_ACCOUNT,
    null,
  );
  if (id == null) return null;
  try {
    const account = await AccountsDB.getAccountById(id);
    // Deleting an account only soft-deletes it, and getAccountById still returns
    // the row: without this a withdrawal was transferred into a deleted cash
    // account and vanished from every visible balance.
    return account && !account.deletedAt ? account : null;
  } catch (error) {
    return null;
  }
};

/** Bind the cash account that ATM-withdrawal transfers move money into. */
export const setAtmTargetAccount = async (accountId) => {
  if (accountId == null) return;
  await PreferencesDB.setPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_ATM_ACCOUNT,
    String(accountId),
  );
};

/**
 * Forget the bound ATM cash target account. The next ATM CASH notification will
 * ask the user to pick a target again. Used by the bindings-management UI.
 */
export const clearAtmTargetAccount = async () => {
  await PreferencesDB.deletePreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_ATM_ACCOUNT,
  );
};

/**
 * Packages whose notifications are trusted to auto-create operations. A package
 * is added the first time the user resolves one of its notifications from the
 * review queue, so an unknown/forged source can never silently book money — it
 * can only ever produce a pending item the user must approve.
 * @returns {Promise<string[]>}
 */
export const getAllowedPackages = async () => {
  const list = await PreferencesDB.getJsonPreference(
    PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_PACKAGES,
    [],
  );
  return Array.isArray(list) ? list : [];
};

/** Remember a package as a trusted auto-create source. */
export const learnSourcePackage = async (packageName) => {
  if (!packageName) return;
  const list = await getAllowedPackages();
  if (!list.includes(packageName)) {
    await PreferencesDB.setJsonPreference(
      PreferencesDB.PREF_KEYS.BANK_NOTIFICATIONS_PACKAGES,
      [...list, packageName],
    );
  }
};

const isAllowedSource = (packageName, allowed) =>
  !!packageName && allowed.includes(packageName);

/**
 * The operation the user has already recorded by hand that this notification
 * duplicates — matched on the resolved account, date, amount, and type — or null.
 * Returns null when the account didn't resolve (nothing to match against) or when
 * the caller opted out via `checkDuplicate: false` (an explicit re-add).
 *
 * `options.claimedOpIds` (when supplied) both excludes operations already paired
 * with an earlier notification in this run and receives no writes here — the
 * caller records the pairing so two distinct same-day/same-amount charges don't
 * collapse onto one operation.
 *
 * @param {Object} descriptor - parsed notification
 * @param {Object} resolution - resolveNotification() result
 * @param {string} date - resolved ISO date
 * `options.bookedPayees` is the booked-operations registry read once per run
 * (see duplicateOperations.loadBookedPayees); omitted, it is read per call.
 *
 * @param {{ checkDuplicate?: boolean, claimedOpIds?: Set, bookedPayees?: Map }} options
 * @returns {Promise<Object|null>}
 */
const findExistingOperation = async (descriptor, resolution, date, options) => {
  if (options.checkDuplicate === false || resolution.accountId == null) return null;
  return findMatchingOperation(
    {
      type: descriptor.type,
      amount: descriptor.amount,
      currency: descriptor.currency,
      date,
      accountId: resolution.accountId,
      merchant: descriptor.merchant || null,
      labelOverride: resolution.labelOverride || null,
      raw: descriptor.raw || null,
    },
    {
      currency: resolution.accountCurrency,
      autoTxnRounding: resolution.accountRounding,
      autoTxnRoundingMode: resolution.accountRoundingMode,
    },
    options.claimedOpIds || null,
    options.bookedPayees,
  );
};

/**
 * The text to recognize a booked charge by when its payee comes from a second
 * notification, which the next reading of the same charge may not see.
 */
const rawOfFaceless = (item) => (isFacelessCharge(item) ? item.raw : null);

/**
 * Remember what an auto-create just booked, so the background task can tell the
 * user about it (the silent create is otherwise invisible until they next open
 * the app). Only ids are recorded — account/category names are resolved in one
 * batch afterwards (see addedAlertItems) rather than per operation on the hot
 * path. A caller that passes no `createdItems` array opts out entirely.
 *
 * `operationId` identifies the booked row itself, which lets the alert layer key
 * a receipt on the operations it describes and so recognize a repeat report of
 * the same booking (see presentAddedOperationsAlert).
 *
 * @param {{ createdItems?: Array }} summary
 * @param {Object} record - { operationId, type, amount, currency, merchant,
 *   accountId, categoryId, alternativeCategoryIds, toAccountId, date }.
 *   `alternativeCategoryIds` is the booking's category hint (see categoryHints),
 *   empty when the shop has no other habits.
 * @returns {void}
 */
const recordCreated = (summary, record) => {
  if (Array.isArray(summary.createdItems)) summary.createdItems.push(record);
};

/**
 * Book a parsed expense/income notification on its own: auto-create the operation when
 * the card resolves to an account, the merchant resolves to a category *and* a display
 * name (label) binding, and the source is trusted. A merchant with a category but no
 * name binding is not silently booked, so the user can set the name at review time.
 * Mutates `summary`.
 *
 * @param {Object} descriptor - parsed notification
 * @param {Object} resolution - resolveNotification() result
 * @param {string} date - resolved ISO date (never null)
 * @param {string[]} allowedPackages - trusted-source allowlist
 * @param {{ created: number, pending: number }} summary
 * @param {{ checkDuplicate?: boolean }} [options] - when checkDuplicate is false,
 *   book even if a matching operation already exists (explicit re-add).
 *   `isCancelled()` is asked last thing before the operation is created
 * @returns {Promise<boolean>} true when nothing is left to do: it was booked, or the
 *   user had already recorded it. False when it needs the user.
 */
const bookExpense = async (descriptor, resolution, date, allowedPackages, summary, options = {}) => {
  // Skip a charge the user has already recorded by hand: neither auto-create nor
  // queue a duplicate. Claim the matched operation so a sibling notification in
  // this run pairs with a different one. Counted as skipped; the caller still
  // marks the notification seen so it isn't re-checked every run.
  const duplicate = await findExistingOperation(descriptor, resolution, date, options);
  if (duplicate) {
    if (options.claimedOpIds && duplicate.id != null) options.claimedOpIds.add(duplicate.id);
    summary.skipped += 1;
    return true;
  }

  // Everything an auto-create needs except the currency match. Auto-create only
  // for trusted sources; kinds that require a manual category (C2C transfers,
  // DEBIT ACCOUNT) always wait in the queue.
  //
  // A learned display-name (label) binding is required too, alongside the account
  // and category: without one the item is routed to the review queue so the user
  // can set/confirm the name there, instead of silently booking the raw merchant
  // string. (Saving a new source from review with the name left blank confirms the
  // suggested, tidied name and binds it — see resolvePendingNotification.) Bank
  // merchant names arrive truncated to varying lengths (e.g.
  // "YEREVAN CITY HANRAPETUTYU" vs "…TYUN"), so a name bound to one spelling
  // wouldn't match another; gating the silent create on a resolved name means such
  // a purchase surfaces for review rather than being booked with a name that
  // doesn't reflect the user's binding.
  const eligibleForAutoCreate =
    resolution.matchedAccount &&
    resolution.matchedCategory &&
    resolution.matchedLabel &&
    !descriptor.requiresCategory &&
    isAllowedSource(descriptor.packageName, allowedPackages);

  // When the account currency differs from the notification currency, convert the
  // amount at the current exchange rate. A failed conversion (no rate) means we
  // must not book a wrong amount — leave it for manual review. A same-currency
  // amount is still normalized to the account currency's precision, as the review
  // save does: a 1 234,56 ₽ charge on a whole-unit RUB account books 1235, not a
  // fractional 1234.56.
  let currencyFields = { amount: descriptor.amount };
  let currencyResolved = resolution.currencyMatch;
  if (eligibleForAutoCreate && resolution.currencyMatch && resolution.accountCurrency) {
    currencyFields = { amount: Currency.formatAmount(descriptor.amount, resolution.accountCurrency) };
  } else if (eligibleForAutoCreate && !resolution.currencyMatch) {
    const built = await buildOperationCurrencyFields(descriptor, resolution.accountCurrency);
    if (built) {
      currencyFields = built;
      currencyResolved = true;
    }
  }

  if (!eligibleForAutoCreate || !currencyResolved) return false;

  // Apply the account's automatic-transaction rounding (10/100/1000) to the
  // amount that hits the balance. Only the booked `amount` is rounded; any
  // preserved foreign `destinationAmount` keeps the original charged value.
  if (resolution.accountRounding) {
    currencyFields = {
      ...currencyFields,
      amount: Currency.roundToStep(
        currencyFields.amount,
        resolution.accountRounding,
        resolution.accountRoundingMode,
        resolution.accountCurrency,
      ),
    };
  }

  // A learned label override (e.g. "ECOSENSE BYUZAND" -> "Ecosense") wins over
  // the raw merchant for the operation's label. Otherwise the raw shop name is
  // tidied from ALL CAPS to first-capital ("GURMAN" -> "Gurman"). Secondary
  // labels are never part of a binding, so an auto-created operation carries
  // the name alone.
  const label = resolution.labelOverride || normalizeMerchantLabel(descriptor.merchant);
  if (options.isCancelled && options.isCancelled()) return false;
  const created = await OperationsDB.createOperation({
    type: descriptor.type,
    ...currencyFields,
    accountId: resolution.accountId,
    categoryId: resolution.categoryId,
    date,
    description: label ? serializeLabels([label]) : null,
    fromNotification: 'automatic',
  });
  // Claim the new operation so a later duplicate notification in this run pairs
  // with a different existing operation rather than re-matching this one.
  if (options.claimedOpIds && created && created.id != null) options.claimedOpIds.add(created.id);
  // ...and remember whose it is, so a later notification for a different payee
  // (or a queued card for one) is never absorbed by it.
  await rememberBookedOperation(created && created.id, [label, descriptor.merchant], rawOfFaceless(descriptor));
  // A shop that is several things (a delivery app: groceries, restaurants,
  // fast food) is still booked under its rule's one category; its history's
  // other categories ride along as a one-tap switch on the receipt and under
  // the row. Empty for a shop that is always the same thing.
  const alternativeCategoryIds = await noteCategoryHint({
    operationId: created && created.id != null ? created.id : null,
    type: descriptor.type,
    categoryId: resolution.categoryId,
    payees: [label, descriptor.merchant],
    // The rule this booking used, should the shop's default need to change.
    merchant: descriptor.merchant,
    packageName: descriptor.packageName,
  });
  summary.created += 1;
  recordCreated(summary, {
    operationId: created && created.id != null ? created.id : null,
    type: descriptor.type,
    // The booked amount (converted and rounded), in the account's currency —
    // what the user will see on the operation, not the raw notification value.
    amount: currencyFields.amount,
    currency: resolution.accountCurrency || descriptor.currency,
    merchant: label || descriptor.merchant || null,
    accountId: resolution.accountId,
    categoryId: resolution.categoryId,
    alternativeCategoryIds,
    date,
  });

  // Float the merchant's binding to the top of the bindings list on this
  // auto-create (no-op when no rule exists). Best-effort: a failed bookkeeping
  // update must not abort the run and re-book this notification next pass.
  if (descriptor.merchant) {
    try {
      await NotificationRulesDB.touchMerchantRuleMatch(descriptor.merchant, descriptor.packageName);
    } catch (error) {
      console.error('[bookExpense] Failed to bump merchant rule match:', error);
    }
  }
  return true;
};

/**
 * Book a parsed expense/income notification, or enqueue it for review when it needs
 * the user (see bookExpense, which takes the same arguments). A row queued by an
 * explicit re-add (`checkDuplicate: false`) is marked force-added so the
 * reconciliation pass doesn't delete it against the very duplicate the re-add chose
 * to ignore.
 * @returns {Promise<void>}
 */
const bookExpenseOrQueue = async (descriptor, resolution, date, allowedPackages, summary, options = {}) => {
  if (await bookExpense(descriptor, resolution, date, allowedPackages, summary, options)) return;
  await PendingNotificationsDB.addPendingNotification({
    ...descriptor,
    date,
    accountId: resolution.accountId,
    // Pre-fill the learned category whenever the merchant rule resolved one,
    // regardless of whether the account matched. The category is derived from
    // the merchant, not the account, so dropping it when the account is unknown
    // (an as-yet-unbound card, or several non-hidden accounts sharing the
    // notification's currency so the single-account fallback can't fire) throws
    // away a binding the user already trained — forcing them to re-pick it on
    // every notification even though it shows up in the bindings list.
    categoryId: resolution.categoryId,
    // An explicit re-add skipped the duplicate check on the way in; mark the
    // row so the reconciliation pass doesn't delete it on the way out.
    forceAdded: options.checkDuplicate === false,
  });
  summary.pending += 1;
};

/**
 * Book a parsed transfer notification (e.g. an ATM cash withdrawal): auto-create
 * the transfer when the card resolves to a source account, a target "cash" account
 * is bound, and the source is trusted; otherwise enqueue it for review so the user
 * can pick/confirm the source and target accounts (binding the target for next
 * time). Mutates `summary`.
 *
 * @param {Object} descriptor - parsed notification (type 'transfer')
 * @param {Object} resolution - resolveNotification() result (source account)
 * @param {string} date - resolved ISO date (never null)
 * @param {string[]} allowedPackages - trusted-source allowlist
 * @param {{ created: number, pending: number }} summary
 * @param {{ checkDuplicate?: boolean }} [options] - when checkDuplicate is false,
 *   book even if a matching operation already exists (explicit re-add); a row
 *   queued under that flag is marked force-added so the reconciliation pass
 *   doesn't delete it against the very duplicate the re-add chose to ignore.
 */
const bookTransferOrQueue = async (descriptor, resolution, date, allowedPackages, summary, options = {}) => {
  // Skip an ATM withdrawal the user has already recorded by hand, mirroring the
  // expense/income path (matched on the source account, date, amount, and type).
  const duplicate = await findExistingOperation(descriptor, resolution, date, options);
  if (duplicate) {
    if (options.claimedOpIds && duplicate.id != null) options.claimedOpIds.add(duplicate.id);
    summary.skipped += 1;
    return;
  }

  const target = await resolveAtmTargetAccount();
  const eligibleForAutoCreate =
    resolution.matchedAccount &&
    !!target &&
    target.id !== resolution.accountId &&
    isAllowedSource(descriptor.packageName, allowedPackages);

  // Convert across the source/target currencies at the current rate when needed;
  // a missing rate leaves the transfer for manual review rather than booking a
  // wrong amount.
  let transferFields = null;
  if (eligibleForAutoCreate) {
    transferFields = await buildTransferCurrencyFields(
      descriptor,
      resolution.accountCurrency,
      target.currency,
    );
  }

  if (eligibleForAutoCreate && transferFields) {
    // Round the source-side amount only for a same-currency transfer, where the
    // target receives the identical amount; a cross-currency transfer keeps its
    // rate-derived destinationAmount intact so both sides stay consistent.
    if (resolution.accountRounding && !transferFields.destinationAmount) {
      transferFields = {
        ...transferFields,
        amount: Currency.roundToStep(
          transferFields.amount,
          resolution.accountRounding,
          resolution.accountRoundingMode,
          resolution.accountCurrency,
        ),
      };
    }
    const created = await OperationsDB.createOperation({
      type: 'transfer',
      ...transferFields,
      accountId: resolution.accountId,
      toAccountId: target.id,
      date,
      description: descriptor.merchant
        ? serializeLabels([normalizeMerchantLabel(descriptor.merchant)])
        : null,
      fromNotification: 'automatic',
    });
    if (options.claimedOpIds && created && created.id != null) options.claimedOpIds.add(created.id);
    await rememberBookedOperation(created && created.id, [descriptor.merchant]);
    summary.created += 1;
    recordCreated(summary, {
      operationId: created && created.id != null ? created.id : null,
      type: 'transfer',
      amount: transferFields.amount,
      currency: resolution.accountCurrency || descriptor.currency,
      merchant: descriptor.merchant ? normalizeMerchantLabel(descriptor.merchant) : null,
      accountId: resolution.accountId,
      categoryId: null,
      // The cash account the withdrawal landed in — a transfer's counterpart to
      // the category, and the part the user most wants confirmed.
      toAccountId: target.id,
      date,
    });
  } else {
    await PendingNotificationsDB.addPendingNotification({
      ...descriptor,
      date,
      accountId: resolution.accountId,
      // Transfers carry no category; the target account is chosen at review time.
      categoryId: null,
      // See bookExpenseOrQueue: an explicit re-add must survive reconciliation.
      forceAdded: options.checkDuplicate === false,
    });
    summary.pending += 1;
  }
};

// Queue rows the user is saving or rejecting, and rows being paired with their details,
// by id. Both can happen to one card in the same moment, and only one may decide it.
const _userRows = new Set();
const _pairingRows = new Map();

/**
 * Do what the user asked of a queued card. From here on a pairing leaves the row alone;
 * one that is already creating the operation is waited for, and `work` then finds the
 * row gone.
 */
const actOnRow = async (id, work) => {
  _userRows.add(id);
  try {
    await _pairingRows.get(id)?.catch(() => {});
    return await work();
  } finally {
    _userRows.delete(id);
  }
};

/**
 * Give a queued charge the payee its details have named since, and book it if that
 * payee's bindings say how.
 * @returns {Promise<boolean>} whether the row changed
 */
const settleQueuedCharge = async (row, payee, allowedPackages, summary, options) => {
  // Saved or dismissed since the queue was read.
  if (!(await PendingNotificationsDB.getPendingNotificationById(row.id))) return false;
  const descriptor = {
    ...row,
    merchant: payee,
    statedMerchant: row.detailPayee ? row.statedMerchant : row.merchant,
    detailPayee: payee,
    requiresCategory: false,
    isTransfer: false,
    // What the row was queued with is its template's default, still good for a payee
    // with no category of its own. Later it may be the category of the payee before.
    defaultCategoryId: row.detailPayee ? null : row.categoryId,
  };
  const resolution = await resolveNotification(descriptor);
  const date = row.date || localDateOf(row.createdAt) || todayLocalDate();
  const isCancelled = () => _userRows.has(row.id);
  // A charge the user added again is not checked for duplicates, so nothing would stop
  // a second booking if this one broke off before the row is deleted. It only takes its
  // payee, and the user, who has just asked for it, saves it.
  const settled = !row.forceAdded
    && await bookExpense(descriptor, resolution, date, allowedPackages, summary, { ...options, isCancelled });
  if (!settled && isCancelled()) return false;
  if (settled) {
    await PendingNotificationsDB.deletePendingNotification(row.id);
  } else {
    await PendingNotificationsDB.setPendingDetails(row.id, {
      detailPayee: payee,
      categoryId: resolution.categoryId,
    });
  }
  return true;
};

/**
 * Look again at the queued charges that name nobody: the notification that says who
 * was paid can come after the charge, or after the pass that queued it.
 * @returns {Promise<number>} how many rows changed
 */
const pairQueuedCharges = async (details, allowedPackages, summary, options) => {
  let changed = 0;
  let rows = [];
  try {
    rows = (await PendingNotificationsDB.getPendingNotifications()) || [];
  } catch (error) {
    // The queue can wait for the next pass; what is new must not.
    console.error('[processBankNotifications] Failed to read the queue for pairing:', error);
  }
  for (const row of rows) {
    try {
      const payee = details.payeeForQueued(row);
      if (!payee || payee === row.detailPayee || _userRows.has(row.id)) continue;
      const pairing = settleQueuedCharge(row, payee, allowedPackages, summary, options);
      _pairingRows.set(row.id, pairing);
      if (await pairing) changed += 1;
    } catch (error) {
      // The card stays as it was; the next pass tries again.
      console.error('[processBankNotifications] Failed to pair a queued charge:', error);
    } finally {
      _pairingRows.delete(row.id);
    }
  }
  return changed;
};

// Guards against overlapping runs (foreground listener + panel mount/refresh)
// double-creating operations: a second call awaits the first instead of racing.
let _inFlight = null;

/**
 * Process all currently-available bank notifications once.
 *
 * Safe to call repeatedly (e.g. on app foreground): already-seen notifications
 * are skipped, and overlapping invocations share a single run. Does nothing when
 * the feature is disabled.
 *
 * `createdItems` describes each operation the run auto-created (see recordCreated);
 * the background task turns it into the "operations added" alert.
 *
 * Note that overlapping callers all receive the *same* summary, describing work
 * only one of them performed. Anything that reports a summary to the user must
 * therefore be idempotent in what it posts — see presentAddedOperationsAlert.
 *
 * @returns {Promise<{ created: number, pending: number, skipped: number,
 *   createdItems: Array<Object> }>}
 */
export const processBankNotifications = async () => {
  if (_inFlight) return _inFlight;
  _inFlight = runProcess();
  try {
    return await _inFlight;
  } finally {
    _inFlight = null;
  }
};

/**
 * Dismiss the tray "transactions to review" alert once the review queue is empty,
 * so a resolved/dismissed/pruned queue stops nagging from the shade. Best-effort.
 * @returns {Promise<void>}
 */
const syncPendingOperationsAlert = async () => {
  try {
    const remaining = await PendingNotificationsDB.getPendingCount();
    if (remaining === 0) {
      await dismissPendingOperationsAlert();
    }
  } catch (error) {
    // Non-fatal — the alert self-replaces on the next background run.
  }
};

const runProcess = async () => {
  // `createdItems` describes each auto-created operation for the background
  // task's "operations added" alert; the counters alone can't say what was booked.
  const summary = { created: 0, pending: 0, skipped: 0, createdItems: [] };

  // This pass is what makes "open the notifications tab" feel slow when it is
  // slow: reading the notifications themselves is a SharedPreferences lookup,
  // but booking them touches the database once per item, can wait on a GPS fix,
  // and can wait on an exchange-rate lookup over the network. The trace records
  // where the time actually went so the log answers that instead of a guess.
  const trace = startTrace('notifications.process');

  if (!(await isBankNotificationsEnabled())) {
    return summary;
  }
  trace.mark('flag');

  // The parser reads the user's templates from a synchronous cache, so they have
  // to be in it before the first parse. This matters most for the background
  // task, which starts a fresh JS context on every wakeup and would otherwise
  // run every pass with no custom templates at all — silently ingesting nothing
  // for the banks only a template can read. A no-op once loaded.
  await ensureCustomTemplatesLoaded();
  trace.mark('templates');

  // Drop any queued review item the user has already recorded by hand since it
  // was enqueued, before parsing new notifications.
  const prunedExisting = await reconcilePendingNotifications();
  trace.mark('reconcile');

  const notifications = await getRecentNotifications();
  trace.mark('read');
  if (!notifications || notifications.length === 0) {
    if (prunedExisting > 0) {
      appEvents.emit(EVENTS.RELOAD_ALL);
      await syncPendingOperationsAlert();
    }
    trace.end('(no notifications)', { threshold: IDLE_PASS_LOG_MS });
    return summary;
  }

  const seen = new Set(await loadSignatures());
  // Transactions the user rejected in the review queue. Read once per pass and
  // consulted before anything is booked or queued, so a notification that comes
  // back (a bank re-post carries a new post time, and the signature window is
  // bounded) does not resurrect a card the user already said no to.
  const dismissed = await DismissedNotificationsDB.loadDismissedFingerprints();
  const allowedPackages = await getAllowedPackages();
  const newlySeen = [];
  trace.mark('signatures');

  // Operations paired with a notification this run (matched-as-duplicate or
  // freshly auto-created), so a second identical charge in the same batch pairs
  // with a different operation instead of being absorbed by the first.
  const claimedOpIds = new Set();
  // The registry is read once for the whole window. An operation booked
  // earlier in this same run is excluded by `claimedOpIds`, so the map not
  // knowing it yet cannot make it absorb a later notification.
  const bookOptions = { claimedOpIds, bookedPayees: await loadBookedPayees() };

  // Oldest first so operations are created in chronological order.
  const ordered = [...notifications].sort(
    (a, b) => (a.postTime || 0) - (b.postTime || 0),
  );

  // Who was paid by a charge that names nobody is in another notification of the
  // same window. First for the charges already queued, then for each new one below.
  const details = createChargeDetails(ordered);
  const pairedQueued = await pairQueuedCharges(details, allowedPackages, summary, bookOptions);

  const windowSignatures = ordered.map(notificationSignature);
  for (const [index, notification] of ordered.entries()) {
    const signature = windowSignatures[index];
    if (seen.has(signature)) {
      continue;
    }

    const parsed = parseBankNotification(notification);
    if (!parsed) {
      // Not a recognized transaction — mark seen so we don't re-parse it. The
      // details of a charge are among these: they book nothing, and the charge
      // finds them in the window by itself.
      seen.add(signature);
      newlySeen.push(signature);
      summary.skipped += 1;
      continue;
    }
    const descriptor = details.describe(notification, parsed);

    // The user already rejected this transaction. Drop it before resolution, so
    // it is neither re-queued for review nor auto-created behind their back when
    // its bindings have since become resolvable. Marked seen so the check does
    // not have to run again for as long as the signature holds. The explicit
    // "Re-add operation" path clears the rejection first, so the user keeps a way
    // back in.
    if (dismissed.size > 0
      && dismissed.has(DismissedNotificationsDB.notificationFingerprint(descriptor))) {
      seen.add(signature);
      newlySeen.push(signature);
      summary.skipped += 1;
      continue;
    }

    // operations.date is NOT NULL — always supply a valid date.
    const date = descriptor.date || isoDateFromPostTime(notification.postTime) || todayLocalDate();

    try {
      // Per-item timing, logged only for an item that was slow on its own. One
      // notification stalling on a rate lookup or a GPS fix is the shape of the
      // problem this is here to catch, and it is invisible in the run total when
      // the other forty items were instant.
      await traceAsync(`notifications.book ${descriptor.kind || descriptor.type}`, async () => {
        const resolution = await resolveNotification(descriptor);

        // Transfers (ATM cash withdrawals) move money between the user's own
        // accounts, so they resolve a *target* account (a bound "cash" account)
        // instead of a category. Everything else books as expense/income.
        if (descriptor.isTransfer) {
          await bookTransferOrQueue(descriptor, resolution, date, allowedPackages, summary, bookOptions);
        } else {
          await bookExpenseOrQueue(descriptor, resolution, date, allowedPackages, summary, bookOptions);
        }
      });

      seen.add(signature);
      newlySeen.push(signature);
    } catch (error) {
      // Leave the signature unrecorded so a transient failure is retried next run.
      console.error('[processBankNotifications] Failed to process notification:', error);
    }
  }

  trace.mark('book');

  if (newlySeen.length > 0) {
    await saveSignatures([...seen], windowSignatures);
  }

  // Refresh on any change so a pending badge updates too, not just on creates.
  // A prune (a queued item matched an already-recorded operation) counts too.
  if (summary.created > 0 || summary.pending > 0 || prunedExisting > 0 || pairedQueued > 0) {
    appEvents.emit(EVENTS.RELOAD_ALL);
  }

  // Clear the tray nudge if the review queue is now empty (e.g. every queued item
  // was pruned as a duplicate this run, or booked once its details arrived).
  if (prunedExisting > 0 || pairedQueued > 0) {
    await syncPendingOperationsAlert();
  }

  trace.mark('finish');
  trace.end(
    `(read=${notifications.length} new=${newlySeen.length} created=${summary.created} `
    + `pending=${summary.pending} skipped=${summary.skipped})`,
    // A pass that booked, pruned or newly recognized something is worth a line as
    // soon as it is perceptible; one that had nothing to do is on the auto-refresh
    // timer and must not narrate every tick.
    { threshold: newlySeen.length > 0 || prunedExisting > 0 ? undefined : IDLE_PASS_LOG_MS },
  );

  return summary;
};

// The types a review card may book a notification as.
const BOOKABLE_TYPES = ['expense', 'income', 'transfer'];

/**
 * Resolve a pending notification from the review queue: create the operation
 * with the user's chosen account/category, learn the bindings for next time,
 * then remove the pending row.
 *
 * A source bound for the first time with its name left blank also gets a name
 * binding: the suggested (tidied) shop name the review field showed.
 *
 * @param {string} pendingId
 * @param {Object} choices - { type?, accountId, categoryId, labelOverride?,
 *   secondaryLabels?, skipCategoryBinding?, learnCardMask?, learnMerchant?,
 *   learnAccountBinding?, learnSource? }.
 *   `type` ('expense' | 'income' | 'transfer') books the notification as that type
 *   instead of the one it was parsed as; a transfer then needs `toAccountId`.
 *   `labelOverride` omitted keeps any learned name; a string (blank included) is
 *   authoritative, and a blank one clears a learned name.
 *   `secondaryLabels` (serialized or an array) are booked after the name on this
 *   operation only. Unlike the name they are never learned: the merchant's next
 *   notification starts without them.
 *   `skipCategoryBinding: true` books the chosen category for this operation only
 *   and marks the merchant "don't bind to category" from now on.
 * @returns {Promise<Object|null>} the created operation, or null if not found
 * @throws when an expense or income ends up with no account or no category
 */
export const resolvePendingNotification = (pendingId, choices = {}) =>
  actOnRow(pendingId, () => savePendingNotification(pendingId, choices));

const savePendingNotification = async (pendingId, choices) => {
  const pending = await PendingNotificationsDB.getPendingNotificationById(pendingId);
  if (!pending) return null;

  // The user may re-type a notification on the review card (a "payment" that is
  // really a move between their own accounts). An unknown value is ignored.
  const type = BOOKABLE_TYPES.includes(choices.type) ? choices.type : pending.type;

  // Transfers (ATM cash withdrawals, or one the user re-typed) resolve to a source
  // + target account instead of an account + category, so they take a dedicated
  // path.
  if (type === 'transfer') {
    // The ATM target is learned from ATM withdrawals only: a transfer the user
    // re-typed by hand must not bind its target as where future cash goes.
    return resolvePendingTransfer(
      pending,
      pending.type === 'transfer' ? choices : { learnTargetAccount: false, ...choices },
    );
  }

  const accountId = choices.accountId ?? pending.accountId;
  // A category passed (null included) is the user's choice; only an omitted
  // one falls back to the category the queue pre-filled.
  const categoryId = choices.categoryId !== undefined ? choices.categoryId : pending.categoryId;

  if (accountId == null) {
    throw new Error('Cannot resolve pending notification without an account');
  }
  // An expense or income booked without a category shows up as "?" and falls
  // out of every chart and budget, so the review save never books one.
  if (categoryId == null || categoryId === '') {
    throw new Error('Cannot resolve pending notification without a category');
  }

  // Resolve the operation's label. When the review UI supplies a `labelOverride`
  // (always a string from that flow) it is authoritative: its text is the label,
  // and a blank field means "no override — use the raw shop name". Programmatic
  // callers that omit the field fall back to any previously-learned override.
  const hasLabelChoice = typeof choices.labelOverride === 'string';
  const typedLabel = sanitizeLabel(choices.labelOverride); // '' when blank/absent
  const learnedLabel = pending.merchant
    ? (await NotificationRulesDB.getLabelForMerchant(pending.merchant, pending.packageName)) || ''
    : '';
  const chosenLabel = hasLabelChoice ? typedLabel : learnedLabel;
  // Fall back to the raw shop name, tidied from ALL CAPS to first-capital
  // ("GURMAN" -> "Gurman"), when neither a typed nor a learned label is present.
  const label = chosenLabel || normalizeMerchantLabel(pending.merchant);

  // Secondary labels typed on the review card follow the name on this operation
  // only. They are deliberately not part of the binding: they describe this
  // purchase (what was bought at a marketplace, what a transfer was for), not the
  // merchant, which is also why they matter most for a merchant marked "don't
  // bind to category".
  const secondaryLabels = serializeSanitizedLabels(choices.secondaryLabels);

  // Fetch the chosen account once: its currency drives conversion and its
  // rounding setting is applied to the booked amount below.
  const account = await AccountsDB.getAccountById(accountId);
  const accountCurrency = account ? account.currency : null;

  // Convert to the chosen account's currency at the current rate when they
  // differ (e.g. a EUR purchase booked against an AMD account). Unlike the
  // auto-create path (which silently re-queues when no rate is available), this
  // is a user-driven save with no further fallback — so a missing rate throws
  // rather than booking a wrong amount, surfacing the failure to the caller.
  let currencyFields = { amount: pending.amount };
  if (pending.currency) {
    const built = await buildOperationCurrencyFields(pending, accountCurrency);
    if (built) {
      currencyFields = built;
    } else {
      throw new Error(
        `Cannot resolve pending notification ${pendingId}: no exchange rate for ${pending.currency}→${accountCurrency}`,
      );
    }
  }

  // Apply the account's automatic-transaction rounding (10/100/1000) to the
  // amount that hits the balance, matching the auto-create path. Only the booked
  // `amount` is rounded; any preserved foreign `destinationAmount` keeps the
  // original charged value.
  const accountRounding = account ? account.autoTxnRounding : null;
  const accountRoundingMode = account ? account.autoTxnRoundingMode : null;
  if (accountRounding) {
    currencyFields = {
      ...currencyFields,
      amount: Currency.roundToStep(currencyFields.amount, accountRounding, accountRoundingMode, accountCurrency),
    };
  }

  const operation = await OperationsDB.createOperation({
    type,
    ...currencyFields,
    accountId,
    categoryId: categoryId || null,
    // operations.date is NOT NULL — fall back to the row's creation date / today.
    date: pending.date || localDateOf(pending.createdAt) || todayLocalDate(),
    description: prependPrimaryLabel(label, secondaryLabels) || null,
    fromNotification: 'confirmed',
  });
  await rememberBookedOperation(operation && operation.id, [label, pending.merchant], rawOfFaceless(pending));

  // Persist an override change only when the user actually changed it in the
  // review UI: a new/edited name is learned, a blanked field clears the override.
  // An unchanged value writes nothing — avoiding updated_at churn that would
  // reorder the rules list. A label is a display name, so — unlike the category —
  // it is learned for every kind, including C2C transfers.
  if (hasLabelChoice && pending.merchant && typedLabel !== learnedLabel) {
    try {
      await NotificationRulesDB.upsertMerchantLabel(
        pending.merchant,
        typedLabel,
        pending.packageName,
      );
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn merchant label:', error);
    }
  }

  // Learn the card -> account binding (default on when a card mask is present).
  if (choices.learnCardMask !== false && pending.cardMask && accountId != null) {
    try {
      await AccountsDB.addAccountCardMask(accountId, pending.cardMask);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn card mask:', error);
    }
  }

  // Learn the (source app + currency) -> account binding for a card-less
  // notification (SBP / account-level messages carry no card number), so future
  // card-less notifications from this bank in this currency resolve without a
  // manual pick. Only when the chosen account's currency matches the notification
  // currency — otherwise the currency key would point at a mismatched account and
  // mis-book later notifications.
  if (
    choices.learnAccountBinding !== false &&
    !pending.cardMask &&
    pending.packageName &&
    pending.currency &&
    accountId != null &&
    accountCurrency === pending.currency
  ) {
    try {
      await learnAccountBinding(pending.packageName, pending.currency, accountId);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn account binding:', error);
    }
  }

  // Learn the merchant -> category rule (default on when both are present).
  // Never learn a rule for kinds that must always be categorized manually
  // (C2C): a transfer to a friend has no stable category to remember.
  //
  // A source bound for the first time also learns the name the operation was
  // booked under. With the field left blank that is the suggested name shown as
  // its placeholder (the tidied shop name), so saving blank confirms it the same
  // way typing it would. An existing rule keeps its name (or its lack of one: the
  // user may have removed it) — `labelIfNew` only applies when the rule is created.
  //
  // "Don't bind to category" replaces the category with a flag on the same rule:
  // the operation keeps the category picked for it, but the merchant never learns
  // one. A merchant already flagged stays flagged whatever this save says —
  // upsertMerchantRule leaves such a rule alone; only the bindings UI lifts it.
  //
  // A notification the user re-typed learns nothing either: auto-create books
  // the type the merchant is parsed as, so a rule pointing at a category of the
  // other type would book the next one under it.
  const canLearnMerchant =
    choices.learnMerchant !== false &&
    pending.merchant &&
    type === pending.type &&
    !itemRequiresCategory(pending);
  if (canLearnMerchant && choices.skipCategoryBinding === true) {
    try {
      await NotificationRulesDB.upsertMerchantSkipCategory(
        pending.merchant,
        pending.packageName,
        { labelIfNew: label },
      );
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn skip-category rule:', error);
    }
  } else if (canLearnMerchant && categoryId) {
    try {
      await NotificationRulesDB.upsertMerchantRule(
        pending.merchant,
        categoryId,
        pending.packageName,
        { labelIfNew: label },
      );
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn merchant rule:', error);
    }
  }

  // Trust this source for auto-create going forward (default on).
  if (choices.learnSource !== false && pending.packageName) {
    try {
      await learnSourcePackage(pending.packageName);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn source package:', error);
    }
  }

  // Float the merchant's binding to the top of the bindings list on this
  // approval (no-op when no rule exists). Runs after the learn calls above so a
  // rule just learned this approval is stamped too. Best-effort.
  if (pending.merchant) {
    try {
      await NotificationRulesDB.touchMerchantRuleMatch(pending.merchant, pending.packageName);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to bump merchant rule match:', error);
    }
  }

  await PendingNotificationsDB.deletePendingNotification(pendingId);
  await syncPendingOperationsAlert();
  // Last: the caller swaps its placeholder row for `operation` before the reload this
  // starts can bring the same row under its own id.
  appEvents.emit(EVENTS.RELOAD_ALL);
  return operation;
};

/**
 * Resolve a pending transfer (ATM cash withdrawal) from the review queue: create
 * a transfer from the chosen source (card) account to the chosen target (cash)
 * account, learn the card -> source binding, and remember the target account so
 * future ATM withdrawals auto-create. Then remove the pending row.
 *
 * @param {Object} pending - the pending row (type 'transfer')
 * @param {Object} choices - { accountId, toAccountId, labelOverride?,
 *   learnCardMask?, learnTargetAccount?, learnSource? }
 * @returns {Promise<Object>} the created operation
 */
const resolvePendingTransfer = async (pending, choices = {}) => {
  const accountId = choices.accountId ?? pending.accountId;
  const toAccountId = choices.toAccountId ?? null;

  if (accountId == null) {
    throw new Error('Cannot resolve pending transfer without a source account');
  }
  if (toAccountId == null) {
    throw new Error('Cannot resolve pending transfer without a target account');
  }
  if (accountId === toAccountId) {
    throw new Error('Cannot resolve pending transfer with the same source and target account');
  }

  const [sourceAccount, targetAccount] = await Promise.all([
    AccountsDB.getAccountById(accountId),
    AccountsDB.getAccountById(toAccountId),
  ]);
  const sourceCurrency = sourceAccount ? sourceAccount.currency : null;
  const targetCurrency = targetAccount ? targetAccount.currency : null;

  // Convert across the source/target currencies at the current rate when needed.
  // Unlike auto-create (which re-queues on a missing rate) this is a user-driven
  // save with no further fallback, so a missing rate throws rather than booking a
  // wrong amount.
  let transferFields = await buildTransferCurrencyFields(pending, sourceCurrency, targetCurrency);
  if (!transferFields) {
    throw new Error(
      `Cannot resolve pending transfer ${pending.id}: no exchange rate for ${pending.currency}→${sourceCurrency}→${targetCurrency}`,
    );
  }

  // Round the source-side amount only for a same-currency transfer, where the
  // target receives the identical amount; a cross-currency transfer keeps its
  // rate-derived destinationAmount intact so both sides stay consistent. Mirrors
  // the auto-create transfer path.
  const accountRounding = sourceAccount ? sourceAccount.autoTxnRounding : null;
  const accountRoundingMode = sourceAccount ? sourceAccount.autoTxnRoundingMode : null;
  if (accountRounding && !transferFields.destinationAmount) {
    transferFields = {
      ...transferFields,
      amount: Currency.roundToStep(transferFields.amount, accountRounding, accountRoundingMode, sourceCurrency),
    };
  }

  // An optional custom name typed in the review UI becomes the operation label;
  // otherwise the raw ATM location (merchant) is used. No merchant rule is learned
  // for a transfer — an ATM location is not a category to remember.
  const typedLabel = sanitizeLabel(choices.labelOverride);
  const label = typedLabel || normalizeMerchantLabel(pending.merchant);

  const operation = await OperationsDB.createOperation({
    type: 'transfer',
    ...transferFields,
    accountId,
    toAccountId,
    // operations.date is NOT NULL — fall back to the row's creation date / today.
    date: pending.date || localDateOf(pending.createdAt) || todayLocalDate(),
    description: label ? serializeLabels([label]) : null,
    fromNotification: 'confirmed',
  });
  await rememberBookedOperation(operation && operation.id, [label, pending.merchant]);

  // Learn the card -> source-account binding (default on when a card is present).
  if (choices.learnCardMask !== false && pending.cardMask && accountId != null) {
    try {
      await AccountsDB.addAccountCardMask(accountId, pending.cardMask);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn card mask:', error);
    }
  }

  // Bind the target "cash" account so future ATM withdrawals auto-create (default
  // on). This is the "bind target account on first time" behavior.
  if (choices.learnTargetAccount !== false && toAccountId != null) {
    try {
      await setAtmTargetAccount(toAccountId);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to bind ATM target account:', error);
    }
  }

  // Trust this source for auto-create going forward (default on).
  if (choices.learnSource !== false && pending.packageName) {
    try {
      await learnSourcePackage(pending.packageName);
    } catch (error) {
      console.error('[resolvePendingNotification] Failed to learn source package:', error);
    }
  }

  await PendingNotificationsDB.deletePendingNotification(pending.id);
  await syncPendingOperationsAlert();
  // Last, as in resolvePendingNotification.
  appEvents.emit(EVENTS.RELOAD_ALL);
  return operation;
};

/**
 * Re-process a single already-seen notification on explicit user request
 * ("Re-add operation" from the recent-notifications feed). Bypasses both the
 * seen-signature dedup and the learn-on-trust allowlist — the user is explicitly
 * asking for this one — so it books the operation when it fully resolves and
 * otherwise enqueues it for review. An enqueued item is marked force-added so
 * reconciliation leaves it in the queue: it was very likely re-added *because*
 * the automatic pass had skipped it as a duplicate, and pruning it again would
 * make the re-add report "added to review queue" over an empty queue. A no-op
 * (skipped) when the notification does not parse as a bank transaction.
 *
 * A rejection recorded for this same transaction is forgotten first, for the same
 * reason the duplicate check is bypassed: the user is explicitly asking for it.
 *
 * @param {{ title?: string, text?: string, packageName?: string, postTime?: number }} notification
 * @returns {Promise<{ created: number, pending: number, skipped: number }>}
 */
export const reAddNotification = async (notification) => {
  // No `createdItems`: a re-add is an explicit foreground action whose result the
  // UI reports inline, so it must not also raise the background "added" alert.
  const summary = { created: 0, pending: 0, skipped: 0 };

  await ensureCustomTemplatesLoaded();
  const parsed = parseBankNotification(notification);
  if (!parsed) {
    summary.skipped += 1;
    return summary;
  }
  const descriptor = isFacelessCharge(parsed)
    ? createChargeDetails(await getRecentNotifications()).describe(notification, parsed)
    : parsed;

  // operations.date is NOT NULL — always supply a valid date.
  const date = descriptor.date || isoDateFromPostTime(notification.postTime) || todayLocalDate();

  // The user is asking for this notification back, so clear any rejection they
  // recorded for it — otherwise the item would be booked or queued here and then
  // dropped again by the very next automatic pass.
  await DismissedNotificationsDB.forgetDismissedNotification(descriptor);

  const resolution = await resolveNotification(descriptor);

  // The user explicitly asked to re-add this, so treat its own source as trusted
  // for this booking regardless of the learn-on-trust allowlist.
  const trustedAllowlist = descriptor.packageName ? [descriptor.packageName] : [];

  // The user explicitly asked to re-add this notification, so book it even if a
  // matching operation already exists (they may be intentionally recording a
  // second identical charge, or re-adding one they deleted).
  const options = { checkDuplicate: false };
  if (descriptor.isTransfer) {
    await bookTransferOrQueue(descriptor, resolution, date, trustedAllowlist, summary, options);
  } else {
    await bookExpenseOrQueue(descriptor, resolution, date, trustedAllowlist, summary, options);
  }

  if (summary.created > 0 || summary.pending > 0) {
    appEvents.emit(EVENTS.RELOAD_ALL);
  }
  return summary;
};

/**
 * Dismiss a pending notification without creating an operation.
 *
 * The rejection is remembered by content before the row is deleted, so the next
 * ingestion pass drops the same transaction instead of re-queueing it: deleting
 * the row alone left no trace, and the pipeline re-reads a notification whenever
 * its post-time signature changes (a bank re-post) or rolls out of the bounded
 * signature window — which is exactly how a dismissed card kept coming back.
 * Recording is best-effort: failing to remember a rejection must not also fail to
 * perform it, since the user can dismiss again but cannot un-stick a card that
 * refused to leave.
 *
 * Emits RELOAD_ALL so every live surface (the settings review queue and the
 * operations-page suggestion stack) drops the card — mirroring the resolve path,
 * which already emits it. Without this, dismissing from one surface leaves a
 * stale card on the other until its next unrelated reload.
 * @param {string} pendingId
 * @returns {Promise<void>}
 */
export const dismissPendingNotification = (pendingId) => actOnRow(pendingId, async () => {
  try {
    const pending = await PendingNotificationsDB.getPendingNotificationById(pendingId);
    if (pending) await DismissedNotificationsDB.rememberDismissedNotification(pending);
  } catch (error) {
    console.warn('[dismissPendingNotification] Failed to remember dismissal:', error);
  }
  await PendingNotificationsDB.deletePendingNotification(pendingId);
  appEvents.emit(EVENTS.RELOAD_ALL);
  await syncPendingOperationsAlert();
});

export default processBankNotifications;
