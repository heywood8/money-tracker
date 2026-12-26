/**
 * One-off data repairs that are not schema changes.
 *
 * They run through the post-migration handler runner in app/services/db.js,
 * which calls each handler on every launch until it records its completion flag
 * (`post_migration_<key>_completed` in app_metadata). A repair is keyed to a
 * migration that every install already has, so the runner's "has the migration
 * applied" check always passes; the migration's own SQL is not touched.
 */

import { sanitizeLabel } from '../app/utils/labelUtils';

/**
 * Trim `operations.date` to its calendar day.
 *
 * Imports used to copy a file's timestamped dates verbatim, and a missing date
 * fell back to a full ISO timestamp (#773). A timestamped row falls out of every
 * string date compare — month totals, category donuts, budget actuals — and it
 * stalled the operations list's load-more for good. Writers now store the day
 * only (toOperationDate); this repairs rows written before that. Keeping the
 * first ten characters is what SQLite's own `date()` reads from the value, which
 * the queries hardened for #773 already use, so no row changes the day it counts
 * on in those.
 *
 * Idempotent: a second run finds nothing longer than ten characters.
 *
 * @param {Object} db - expo-sqlite database
 * @returns {Promise<void>}
 */
export const normalizeOperationDates = async (db) => {
  try {
    await db.runAsync(
      `UPDATE operations SET date = substr(date, 1, 10)
         WHERE length(date) > 10
           AND date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'`,
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES ('post_migration_normalizeOperationDates_completed', 'true', ?)",
      [new Date().toISOString()],
    );
  } catch (error) {
    // Not fatal: the flag stays unset and the repair is retried on next launch.
    console.error('Failed to normalize operation dates:', error);
  }
};

/**
 * Point categories at the icon the picker offers under the name the icon set
 * actually has.
 *
 * The picker offered "motorcycle", which is not a MaterialCommunityIcons glyph
 * ("motorbike" is), so every category saved with it rendered the missing-glyph
 * box in the picker, the category grid and every operation row. The picker now
 * offers "motorbike"; this moves categories saved with the old name.
 *
 * Idempotent: a second run finds nothing to rename. One-shot: once its flag is
 * set it never runs again, so a later icon rename needs a handler of its own.
 * Backups restored afterwards are mapped by resolveCategoryIcon
 * (app/utils/categoryUtils.js) on insert instead.
 *
 * @param {Object} db - expo-sqlite database
 * @returns {Promise<void>}
 */
export const renameMotorcycleIcon = async (db) => {
  try {
    await db.runAsync("UPDATE categories SET icon = 'motorbike' WHERE icon = 'motorcycle'");
    await db.runAsync(
      "INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES ('post_migration_renameMotorcycleIcon_completed', 'true', ?)",
      [new Date().toISOString()],
    );
  } catch (error) {
    // Not fatal: the flag stays unset and the repair is retried on next launch.
    console.error('Failed to rename the motorcycle category icon:', error);
  }
};

/**
 * Clear every stored coordinate, the attach-location preference and the
 * heatmap's map tiles.
 *
 * The app used to attach the device location to operations (and to queued bank
 * notifications) for an operations heatmap and nearby label suggestions. Both
 * features are gone, so nothing reads these values any more and nothing in the
 * app can show or delete them. They are cleared rather than left behind: a
 * location history the user can neither see nor remove should not linger on the
 * device or reach new backups. The columns stay (dropping them would undo
 * migrations 0009 and 0017, whose markers are those very columns), always NULL
 * from here on.
 *
 * Backups written before the repair keep their coordinates (the restore drops
 * them), and SQLite frees the old values' pages without overwriting them; both
 * age out rather than being rewritten at startup.
 *
 * The tiles (OpenStreetMap squares around wherever the user spent money) sat in
 * the cache directory with nothing left to prune them. Removing them is best
 * effort: the OS may clear a cache directory anyway, so a failure does not hold
 * the repair back.
 *
 * Idempotent: a second run finds nothing to clear.
 *
 * @param {Object} db - expo-sqlite database
 * @returns {Promise<void>}
 */
export const clearStoredLocations = async (db) => {
  try {
    await db.runAsync(
      'UPDATE operations SET latitude = NULL, longitude = NULL WHERE latitude IS NOT NULL OR longitude IS NOT NULL',
    );
    await db.runAsync(
      'UPDATE pending_notifications SET latitude = NULL, longitude = NULL WHERE latitude IS NOT NULL OR longitude IS NOT NULL',
    );
    await db.runAsync("DELETE FROM app_metadata WHERE key = 'attach_location'");
    try {
      // Required on demand so expo-file-system stays out of normal startup.
      const FileSystem = require('expo-file-system/legacy');
      await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}map-tiles/`, { idempotent: true });
    } catch (error) {
      console.warn('Failed to delete the map tile cache:', error?.message);
    }
    await db.runAsync(
      "INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES ('post_migration_clearStoredLocations_completed', 'true', ?)",
      [new Date().toISOString()],
    );
  } catch (error) {
    // Not fatal: the flag stays unset and the repair is retried on next launch.
    console.error('Failed to clear stored locations:', error);
  }
};

/**
 * Clear the secondary labels Penny 0.312.0 stored on merchant rules.
 *
 * 0.312.0 remembered a review card's secondary labels as part of the merchant's
 * binding (`notification_merchant_rules.secondary_labels`, migration 0032) and
 * booked them on every later operation from that merchant. They now belong to
 * the one operation they were typed for and are never part of a binding, so
 * nothing reads the column; the values are cleared rather than left behind in
 * the table and in every JSON backup (a `SELECT *`). The column stays (dropping
 * it would undo 0032, whose marker it is), always NULL from here on.
 *
 * A rule 0.312.0 created for the labels alone (a C2C payee, or a purchase saved
 * with no category) holds nothing else once they are gone. Such a row is deleted:
 * it is invisible in Settings → Bindings, so it could not be removed by hand, and
 * while it exists the merchant's first real binding updates it instead of
 * inserting, which skips the name a new binding learns (`labelIfNew` applies to
 * an insert only). Only rows that held secondary labels are considered, so no
 * other rule is touched.
 *
 * Idempotent: a second run finds nothing to clear.
 *
 * @param {Object} db - expo-sqlite database
 * @returns {Promise<void>}
 */
export const clearSecondaryLabels = async (db) => {
  try {
    await db.runAsync(
      `DELETE FROM notification_merchant_rules
         WHERE secondary_labels IS NOT NULL
           AND (label_override IS NULL OR label_override = '')
           AND category_id IS NULL
           AND (skip_category IS NULL OR skip_category = 0)`,
    );
    await db.runAsync(
      'UPDATE notification_merchant_rules SET secondary_labels = NULL WHERE secondary_labels IS NOT NULL',
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES ('post_migration_clearSecondaryLabels_completed', 'true', ?)",
      [new Date().toISOString()],
    );
  } catch (error) {
    // Not fatal: the flag stays unset and the repair is retried on next launch.
    console.error('Failed to clear merchant rule secondary labels:', error);
  }
};

/**
 * Tell the operations Penny had booked on its own from the ones the user had confirmed.
 *
 * Penny 0.350.0 marked every operation made from a bank notification with 1
 * (`operations.from_notification`), and migration 0034 did the same with those booked
 * before it. Now 1 is one the user confirmed on its card, and 2 one Penny booked without
 * asking; the lists draw the two differently (NotificationBolt.js).
 *
 * A row does not say which it was, so it gets its 2 only where there is proof: its category
 * is the one its shop's rule has held, with a name, since before it was booked. Penny asks
 * nothing then. The shop's other rules (each bank's app can have its own) have to be as old,
 * since confirming a card writes one. It writes none when the user turns the payment into a
 * transfer or an income, but then the category is not the rule's. The shop is the last of the
 * payees kept with the operation in `bank_notifications_booked_ops` (rememberBookedOperation
 * in duplicateOperations.js).
 *
 * The rest stay 1, which is no lie: they did come from a notification. Cash withdrawals are
 * among them, since nothing tells one Penny booked from a payment the user turned into one.
 *
 * Two rare cases pass for proof all the same: a payee Penny always asks about (a person), if
 * the user bound it in Settings to the very category picked on the card, and a notification
 * that named no shop, if the user gave it the name of one.
 *
 * Idempotent: a second run finds the same proof.
 *
 * @param {Object} db - expo-sqlite database
 * @returns {Promise<void>}
 */
export const markAutomaticOperations = async (db) => {
  try {
    const stored = await db.getFirstAsync(
      "SELECT value FROM app_metadata WHERE key = 'bank_notifications_booked_ops'",
    );
    const rules = (await db.getAllAsync(
      'SELECT merchant, category_id, label_override, updated_at FROM notification_merchant_rules',
    )).map((rule) => ({
      shop: inCapitals(sanitizeLabel(rule.merchant)),
      asksNothingFor: rule.label_override ? rule.category_id : null,
      changedAt: Date.parse(rule.updated_at),
    }));
    const categories = new Map((await db.getAllAsync(
      'SELECT id, category_id FROM operations WHERE from_notification = 1',
    )).map(({ id, category_id: category }) => [String(id), category]));
    const proved = parseBookedOperations(stored?.value).filter(({ id, payees, at }) => {
      const shop = inCapitals(payees[payees.length - 1]);
      const category = categories.get(String(id));
      const ofShop = rules.filter((rule) => rule.shop === shop);
      return category && ofShop.every((rule) => rule.changedAt < at)
        && ofShop.some((rule) => rule.asksNothingFor === category);
    });
    await db.runAsync(
      'UPDATE operations SET from_notification = 2 WHERE id IN (SELECT value FROM json_each(?))',
      [JSON.stringify(proved.map(({ id }) => id))],
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO app_metadata (key, value, updated_at) VALUES ('post_migration_markAutomaticOperations_completed', 'true', ?)",
      [new Date().toISOString()],
    );
  } catch (error) {
    // Not fatal: the flag stays unset and the repair is retried on next launch.
    console.error('Failed to mark automatic operations:', error);
  }
};

/**
 * One spelling of a shop's name: the list of booked operations has it in small letters, a
 * rule in capitals. Down and then up, for the letters that do not come back (ß, İ), and not
 * in SQL, which changes the case of ASCII only.
 */
const inCapitals = (name) => String(name).toLowerCase().toUpperCase();

/** The operations the notification pipeline remembers booking; [] when the list is damaged. */
const parseBookedOperations = (value) => {
  try {
    return JSON.parse(value).filter((entry) => entry?.id != null && Array.isArray(entry.payees));
  } catch {
    return [];
  }
};
