/**
 * Charge details: the second notification that says what a charge was for.
 *
 * Some charges name nobody. A direct debit at Ameriabank arrives as
 * "DEBIT ACCOUNT | 4,000.00 AMD | … | AMERIABANK API GATE", the same words for
 * every provider, while a second notification from the same app, posted about the
 * same moment, says "Ucom (абонент: 12345678) 4,000.00 AMD автоплатёж был успешно
 * выполнен". This module finds that second one and takes the payee from it, so
 * the charge gets a binding of its own.
 *
 * The rules, none of which knows a bank's or a provider's wording:
 *
 *   - **Only a faceless charge is described** (`isFacelessCharge`): an expense of a
 *     kind its parser marks as naming no payee, or one that carries no payee.
 *   - **Details never book anything.** The charge stays the one source of money, so
 *     a pair is one operation whatever order it arrived in.
 *   - **A pair** is the same source app, the same amount and currency, posted within
 *     `PAIR_WINDOW_MS` of each other.
 *   - **The payee** is the text before the amount, or after it when nothing is there.
 *     Where that reads wrong, a template of the type 'detail' (marked by the user)
 *     says where the payee is, and wins over the guess.
 *   - **Never a guess between two.** Two charges of one amount close together whose
 *     details name different payees, or that outnumber their details, stay faceless
 *     and wait for the user, as they did before.
 *
 * Everything here reads the native rolling window (the last 50 notifications), not
 * only what is new: whichever of the two comes second still finds the first.
 */

import { isTransactionFormat, kindLacksPayee, parseBankNotification } from './parseBankNotification';
import { matchDetailTemplate } from './customTemplates';
import {
  AMOUNT_VALUE_PATTERN,
  CURRENCY_VALUE_PATTERN,
  currencyCodeFromToken,
  normalizeAmountString,
  normalizeNotificationText,
} from './valueFormat';
import * as Currency from '../currency';

/** How far apart the two notifications of one charge may be posted. */
export const PAIR_WINDOW_MS = 10 * 60 * 1000;

/** Longest payee taken from a notification: it is a key and a one-line title. */
const MAX_PAYEE_LENGTH = 120;

const LETTER_RE = /[A-Za-zÀ-ɏͰ-Ͽ\u0400-\u04FF\u0530-\u058F\u10A0-\u10FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;
const EDGE_PUNCTUATION_RE = /^[\s.,;:|–—-]+|[\s.,;:|–—-]+$/g;
const SPACE_GROUPED_RE = /^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/;

/** What the bank itself called the payee, whatever its details said since. */
const statedMerchantOf = (item) => (item.detailPayee ? item.statedMerchant : item.merchant);

/**
 * Whether a charge names nobody, so its details are worth looking for. Takes a
 * parsed descriptor or a queued row.
 * @param {Object|null} item
 * @returns {boolean}
 */
export const isFacelessCharge = (item) => !!item
  && item.type === 'expense'
  && (!statedMerchantOf(item) || kindLacksPayee(item.kind, item.packageName));

const sameAmount = (a, b) => !!a && !!b && Currency.compare(a, b) === 0;

/**
 * Where `amount` starts in a run of digits, or -1. A run can hold more than the
 * amount, since a space groups thousands: "10000001 4,000.00" is an account number
 * and 4,000.00. It is only cut where the whole cannot be one number, so "12 500"
 * is never read as 500.
 */
const amountOffsetInRun = (run, amount, currency) => {
  let offset = 0;
  for (;;) {
    const rest = run.slice(offset);
    if (sameAmount(normalizeAmountString(rest, currency), amount)) return offset;
    const space = rest.indexOf(' ');
    if (space === -1 || SPACE_GROUPED_RE.test(rest)) return -1;
    offset += space + 1;
  }
};

const AMOUNT_THEN_CURRENCY = `(${AMOUNT_VALUE_PATTERN})\\s*(${CURRENCY_VALUE_PATTERN})(?![A-Za-z])`;
const CURRENCY_THEN_AMOUNT = `(?<![A-Za-z])(${CURRENCY_VALUE_PATTERN})\\s*(${AMOUNT_VALUE_PATTERN})`;

/** The span of the charge's own "4,000.00 AMD" in a text, or null. */
const findAmount = (text, { amount, currency }) => {
  for (const match of text.matchAll(new RegExp(AMOUNT_THEN_CURRENCY, 'g'))) {
    if (currencyCodeFromToken(match[2]) === currency) {
      const offset = amountOffsetInRun(match[1], amount, currency);
      if (offset !== -1) return { start: match.index + offset, end: match.index + match[0].length };
    }
  }
  for (const match of text.matchAll(new RegExp(CURRENCY_THEN_AMOUNT, 'g'))) {
    if (currencyCodeFromToken(match[1]) === currency
      && sameAmount(normalizeAmountString(match[2], currency), amount)) {
      return { start: match.index, end: match.index + match[0].length };
    }
  }
  return null;
};

const cleanPayee = (value) => String(value || '')
  .replace(/\s+/g, ' ')
  .slice(0, MAX_PAYEE_LENGTH)
  .replace(EDGE_PUNCTUATION_RE, '');

/** The fields of a piece of text (a line or a pipe ends one) that carry words. */
const wordyFields = (text) => text.split(/[\n|]/).map(cleanPayee).filter((field) => LETTER_RE.test(field));

/**
 * The payee a notification names for a charge, or null when it is not about a
 * charge of that amount.
 * @param {{ title?: string, text?: string }} notification
 * @param {{ amount: string, currency: string }} charge
 * @returns {string|null}
 */
export const readDetailPayee = (notification, charge) => {
  const title = normalizeNotificationText(notification?.title);
  const text = normalizeNotificationText(notification?.text);
  for (const [source, other] of [[text, title], [title, text]]) {
    const span = findAmount(source, charge);
    if (span) {
      return wordyFields(source.slice(0, span.start)).pop()
        || wordyFields(source.slice(span.end))[0]
        || wordyFields(other)[0]
        || null;
    }
  }
  return null;
};

const isSameNotification = (a, b) => a === b || (
  (a.packageName || '') === (b.packageName || '')
  && (a.postTime || 0) === (b.postTime || 0)
  && (a.text || '') === (b.text || '')
  && (a.title || '') === (b.title || ''));

/**
 * Match charges with their details within one window of notifications.
 *
 * Nothing is parsed until a faceless charge is asked about, so a pass without one
 * pays nothing.
 *
 * @param {Array<Object>} notifications - the window, in any order
 * @returns {{ describe: Function, payeeForQueued: Function }}
 */
export const createChargeDetails = (notifications) => {
  let entries = null;
  const readEntry = (notification) => ({
    notification,
    charge: parseBankNotification(notification),
  });
  const getEntries = () => {
    if (!entries) entries = (notifications || []).filter(Boolean).map(readEntry);
    return entries;
  };

  /** What `entry` says about a charge: { payee, marked }, or null. */
  const detailOf = (entry, charge) => {
    // A notification that is a transaction itself describes nothing else, whether or
    // not its kind is one Penny books.
    if (entry.charge || isTransactionFormat(entry.notification)) return null;
    const marked = matchDetailTemplate(entry.notification);
    if (marked) {
      return marked.merchant && marked.currency === charge.currency && sameAmount(marked.amount, charge.amount)
        ? { payee: cleanPayee(marked.merchant), marked: true }
        : null;
    }
    const payee = readDetailPayee(entry.notification, charge);
    return payee ? { payee, marked: false } : null;
  };

  const payeeFor = (entry) => {
    const { charge, notification } = entry;
    if (!notification.packageName || !notification.postTime) return null;

    // Every transaction and every detail of this app and this amount.
    const charges = [];
    let details = [];
    getEntries().forEach((other) => {
      if (other.notification.packageName !== notification.packageName || !other.notification.postTime) return;
      if (other.charge) {
        if (other.charge.currency === charge.currency && sameAmount(other.charge.amount, charge.amount)) {
          charges.push(other);
        }
        return;
      }
      const detail = detailOf(other, charge);
      if (detail) {
        details.push({
          ...detail,
          at: other.notification.postTime,
          content: `${other.notification.title || ''}\n${other.notification.text || ''}`,
        });
      }
    });
    // What the user marked by hand replaces what was guessed from other messages.
    if (details.some((detail) => detail.marked)) details = details.filter((detail) => detail.marked);

    // The group this charge belongs to: itself, the details near it, the charges
    // near those, and so on until nothing is added.
    const near = (a, b) => Math.abs(a - b) <= PAIR_WINDOW_MS;
    const groupCharges = new Set([entry]);
    const groupDetails = new Set();
    let size;
    do {
      size = groupCharges.size + groupDetails.size;
      details.forEach((detail) => {
        if ([...groupCharges].some((c) => near(c.notification.postTime, detail.at))) groupDetails.add(detail);
      });
      charges.forEach((c) => {
        if ([...groupDetails].some((detail) => near(c.notification.postTime, detail.at))) groupCharges.add(c);
      });
    } while (groupCharges.size + groupDetails.size > size);

    // The same message posted twice is one message. A charge counts as a repeat only
    // when its text says the time of day: "Charged 4,000 AMD" twice may be two charges.
    const chargeCount = new Set([...groupCharges].map((c) => (c.charge.time ? c.charge.raw : c))).size;
    const detailCount = new Set([...groupDetails].map((detail) => detail.content)).size;
    if (detailCount < chargeCount) return null;
    const payees = new Map([...groupDetails].map((detail) => [detail.payee.toUpperCase(), detail.payee]));
    return payees.size === 1 ? [...payees.values()][0] || null : null;
  };

  return {
    /**
     * A charge with its payee filled in from its details, or the same descriptor
     * when it names its payee itself or nothing (or nothing certain) describes it.
     *
     * `statedMerchant` keeps what the bank's own notification said and
     * `detailPayee` marks the pair; with a payee of its own the charge can have a
     * category learned for it, so it no longer demands a manual one.
     */
    describe: (notification, descriptor) => {
      if (!isFacelessCharge(descriptor)) return descriptor;
      let entry = getEntries().find((candidate) => isSameNotification(candidate.notification, notification));
      if (!entry || !entry.charge) {
        entry = { notification, charge: descriptor };
      }
      const payee = payeeFor(entry);
      if (!payee) return descriptor;
      return {
        ...descriptor,
        merchant: payee,
        statedMerchant: descriptor.merchant || null,
        detailPayee: payee,
        requiresCategory: false,
      };
    },

    /**
     * The payee for a faceless charge already waiting in the review queue, whose
     * details may have come after it, or null.
     */
    payeeForQueued: (row) => {
      if (!isFacelessCharge(row) || !row.raw) return null;
      const entry = getEntries().find((candidate) => candidate.charge
        && (candidate.notification.packageName || null) === (row.packageName || null)
        && candidate.charge.raw === row.raw);
      return entry ? payeeFor(entry) : null;
    },
  };
};

export default createChargeDetails;
