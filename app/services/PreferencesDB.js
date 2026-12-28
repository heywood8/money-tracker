import { queryFirst, executeQuery, queryAll } from './db';

// Preference keys
export const PREF_KEYS = {
  THEME: 'theme_preference',
  // Id of the accent preset (app/styles/accentPresets.js). Absent or unknown
  // means the default blue. Lives next to THEME so it travels with backups.
  ACCENT: 'accent_preference',
  LANGUAGE: 'app_language',
  LAST_ACCOUNT: 'last_accessed_account_id',
  OPERATIONS_FILTERS: 'operations_active_filters',
  UPDATE_LAST_CHECK_AT: 'update_last_check_at',
  UPDATE_LAST_PROMPTED_VERSION: 'update_last_prompted_version',
  UPDATE_SKIP_UNTIL: 'update_skip_until',
  HIDE_BALANCES: 'hide_balances',
  // Global toggle: show a dedicated Accounts tab in the bottom navigation.
  SHOW_ACCOUNTS_TAB: 'show_accounts_tab',
  // Global toggle: show the Budget tab in the bottom navigation. Defaults on
  // (unlike Accounts) because budgets are reachable from nowhere else.
  SHOW_BUDGET_TAB: 'show_budget_tab',
  // Global toggle: keep the quick-add panel permanently open at the top of the
  // Operations list. Defaults on — off collapses it behind the + button.
  SHOW_QUICKADD_PANEL: 'show_quickadd_panel',
  // Which budget envelopes (line groups) are unfolded on the Budgets tab, as a
  // JSON array of group ids. Absent means every envelope is folded, which is
  // the default a plan opens in.
  BUDGET_EXPANDED_GROUPS: 'budget_expanded_groups',
  // Budget suggestions the user turned down, as JSON { [budget]: { direction,
  // until } }: the same advice is not repeated before the month `until`. See
  // utils/budgetSuggestions.js.
  BUDGET_SUGGESTION_SNOOZES: 'budget_suggestion_snoozes',
  // Which comparison line the balance chart draws alongside the actual balance
  // ('prevMonth' | 'yearAvg' | 'prevYear' | 'none'). Remembered across restarts
  // so the reader's choice of baseline survives leaving the Graphs tab.
  BALANCE_CHART_COMPARISON: 'balance_chart_comparison',
  // JSON array of the exchange-rate charts the Graphs tab draws, in display
  // order: [{ id, from, to, amount, range }] — "amount units of `from`, priced in
  // `to`", opening on `range`. Configured in Settings → Graphs. Lives here (not
  // in a table) so it travels with backups like every other preference.
  EXCHANGE_RATE_CHARTS: 'exchange_rate_charts',
  // The last year whose review the user hid from the Operations tab (see
  // hooks/useYearReviewOffer.js). One number is enough: only one year is on
  // offer at a time.
  YEAR_REVIEW_DISMISSED: 'year_review_dismissed',
  // JSON { mode, dismissed? }, written when the first launch is done: which books the
  // user started with (START_MODE in services/firstRun.js) and whether they hid the
  // card with the first steps. Absent on installs older than the tour: they are offered
  // that instead. See hooks/useGettingStarted.js.
  GETTING_STARTED: 'getting_started',
  // Whether the user has been shown around: 'seen' or 'declined', see TOUR_STATE in
  // services/tourState.js. What this device knows outlives the restore of a backup.
  TOUR_STATE: 'tour_state',
  GOOGLE_SHEETS_SPREADSHEET_ID: 'google_sheets_spreadsheet_id',
  // Google Drive automatic backup. Off unless the user turns it on; the folder id
  // is what binds the destination, so renaming or moving the folder in Drive
  // keeps working (the name is only used to find it the first time).
  DRIVE_BACKUP_ENABLED: 'drive_backup_enabled',
  DRIVE_BACKUP_FOLDER_ID: 'drive_backup_folder_id',
  // JSON array of the formats each run uploads ('json' | 'csv' | 'sqlite').
  DRIVE_BACKUP_FORMATS: 'drive_backup_formats',
  // Rotation marks, mirroring the local backups: the day / ISO week already
  // uploaded, so a second launch the same day is a no-op.
  DRIVE_BACKUP_LAST_DAILY: 'drive_backup_last_daily_date',
  DRIVE_BACKUP_LAST_WEEKLY: 'drive_backup_last_weekly_week',
  // JSON {status, at, error?, files?} of the last run, for the settings status line.
  DRIVE_BACKUP_LAST_RESULT: 'drive_backup_last_result',
  DEFAULT_ACCOUNT_ID: 'default_account_id',
  // Bank-notification processing
  BANK_NOTIFICATIONS_ENABLED: 'bank_notifications_enabled',
  BANK_NOTIFICATIONS_PROCESSED_SIGS: 'bank_notifications_processed_sigs',
  // JSON [{ id, payees, at }]: operations the pipeline itself booked from a
  // notification, with the payee each was booked for. Duplicate detection only
  // lets such an operation absorb a notification for the same payee.
  BANK_NOTIFICATIONS_BOOKED_OPS: 'bank_notifications_booked_ops',
  // JSON [{ operationId, categoryId, alternatives, at }]: operations the pipeline
  // booked under a merchant's default category while the merchant's history
  // holds other categories too. Each is offered as a one-tap switch (on the
  // receipt and under the row) until answered or a few days old. See
  // notifications/categoryHints.js.
  BANK_NOTIFICATIONS_CATEGORY_HINTS: 'bank_notifications_category_hints',
  // Offers to make a shop's new usual category its default (shown under the row
  // the user just moved), plus the switches the user declined, for a while. See
  // notifications/defaultCategoryOffers.js.
  BANK_NOTIFICATIONS_DEFAULT_OFFERS: 'bank_notifications_default_offers',
  // created_at of the newest operation booked by the pipeline that the list has shown:
  // later ones come into it one by one (hooks/useAutoBookedArrivals.js).
  LAST_SHOWN_AUTO_BOOKING: 'last_shown_auto_booking',
  BANK_NOTIFICATIONS_PACKAGES: 'bank_notifications_packages',
  // Opt-in: run the ingestion pipeline periodically in the background and post a
  // system notification when new transactions land in the review queue.
  BANK_NOTIFICATIONS_BACKGROUND_ALERTS: 'bank_notifications_background_alerts',
  // Interval (minutes) the background task was last registered with. The OS
  // stores the registration persistently, so an app update that changes the
  // requested cadence has to notice the difference and re-register — otherwise
  // existing installs keep running at whatever they first registered with.
  BANK_NOTIFICATIONS_TASK_INTERVAL: 'bank_notifications_task_interval',
  // Target "cash" account for ATM-withdrawal transfers, bound the first time an
  // ATM CASH notification is reviewed and reused for subsequent withdrawals.
  BANK_NOTIFICATIONS_ATM_ACCOUNT: 'bank_notifications_atm_account',
  // Learned (source app + currency) -> account bindings for notifications that
  // carry no card number (e.g. T-Bank SBP payments say "счет RUB", not "*4087").
  // A JSON object keyed by "<packageName>|<CURRENCY>" with an account id value.
  BANK_NOTIFICATIONS_ACCOUNT_BINDINGS: 'bank_notifications_account_bindings',
  // Notification feed app filters (which apps' notifications are shown)
  NOTIFICATION_FILTER_KNOWN: 'notification_filter_known_packages',
  NOTIFICATION_FILTER_HIDDEN: 'notification_filter_hidden_packages',
};

/**
 * Get a preference value from the database
 * Includes fallback to AsyncStorage for backward compatibility during migration
 * @param {string} key - Preference key
 * @param {*} defaultValue - Default value if preference doesn't exist
 * @returns {Promise<string|null>}
 */
export const getPreference = async (key, defaultValue = null) => {
  try {
    // Try SQLite first
    const result = await queryFirst(
      'SELECT value FROM app_metadata WHERE key = ?',
      [key],
    );

    if (result && result.value !== null) {
      return result.value;
    }

    return defaultValue;
  } catch (error) {
    console.error('[PreferencesDB] Error getting preference:', key, error);
    return defaultValue;
  }
};

/**
 * Whether the user has asked for balances to be hidden.
 *
 * For code that prints a balance *outside* the app (a tray notification is
 * readable from the lock screen). It reads the row itself instead of going
 * through getPreference, whose error path returns the default: here a failed
 * read has to count as "hidden", because leaving a figure out costs nothing and
 * printing one the user hid does. An unset row is the setting's default, off.
 *
 * @returns {Promise<boolean>}
 */
export const isHideBalancesEnabled = async () => {
  try {
    const result = await queryFirst(
      'SELECT value FROM app_metadata WHERE key = ?',
      [PREF_KEYS.HIDE_BALANCES],
    );
    return result?.value === 'true';
  } catch (error) {
    console.error('[PreferencesDB] Error reading hide balances, treating as hidden:', error);
    return true;
  }
};

/**
 * Set a preference value in the database
 * @param {string} key - Preference key
 * @param {string} value - Preference value
 * @returns {Promise<void>}
 */
export const setPreference = async (key, value) => {
  try {
    const now = new Date().toISOString();
    await executeQuery(
      `INSERT OR REPLACE INTO app_metadata (key, value, updated_at)
       VALUES (?, ?, ?)`,
      [key, value, now],
    );
  } catch (error) {
    console.error('[PreferencesDB] Error setting preference:', key, error);
    throw error;
  }
};

/**
 * Get a numeric preference value
 * @param {string} key - Preference key
 * @param {number|null} defaultValue - Default value if preference doesn't exist
 * @returns {Promise<number|null>}
 */
export const getNumberPreference = async (key, defaultValue = null) => {
  const value = await getPreference(key);
  if (value === null) {
    return defaultValue;
  }
  const numValue = Number(value);
  return isNaN(numValue) ? defaultValue : numValue;
};

/**
 * Get a JSON preference value (parsed object)
 * @param {string} key - Preference key
 * @param {*} defaultValue - Default value if preference doesn't exist
 * @returns {Promise<*>}
 */
export const getJsonPreference = async (key, defaultValue = null) => {
  const value = await getPreference(key);
  if (value === null) {
    return defaultValue;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    console.warn('[PreferencesDB] Error parsing JSON preference:', key, error);
    return defaultValue;
  }
};

/**
 * Set a JSON preference value (stringified object)
 * @param {string} key - Preference key
 * @param {*} value - Preference value (will be JSON stringified)
 * @returns {Promise<void>}
 */
export const setJsonPreference = async (key, value) => {
  await setPreference(key, JSON.stringify(value));
};

/**
 * Delete a preference from the database
 * @param {string} key - Preference key
 * @returns {Promise<void>}
 */
export const deletePreference = async (key) => {
  try {
    await executeQuery('DELETE FROM app_metadata WHERE key = ?', [key]);
  } catch (error) {
    console.error('[PreferencesDB] Error deleting preference:', key, error);
    throw error;
  }
};

/**
 * Get all preferences
 * @returns {Promise<Object>}
 */
export const getAllPreferences = async () => {
  try {
    const rows = await queryAll('SELECT key, value FROM app_metadata');
    const preferences = {};
    for (const row of rows) {
      preferences[row.key] = row.value;
    }
    return preferences;
  } catch (error) {
    console.error('[PreferencesDB] Error getting all preferences:', error);
    return {};
  }
};

/**
 * Get the pinned default account ID for QuickAdd
 * @returns {Promise<number|null>} Account ID or null ("Latest used" mode)
 */
export const getDefaultAccountId = async () => {
  try {
    return await getNumberPreference(PREF_KEYS.DEFAULT_ACCOUNT_ID, null);
  } catch (e) {
    console.error('[PreferencesDB] Failed to get default account:', e);
    return null;
  }
};

/**
 * Set the pinned default account ID for QuickAdd
 * @param {number|null} id - Account ID to pin, or null to revert to "Latest used"
 */
export const setDefaultAccountId = async (id) => {
  try {
    if (id === null) {
      await deletePreference(PREF_KEYS.DEFAULT_ACCOUNT_ID);
    } else {
      await setPreference(PREF_KEYS.DEFAULT_ACCOUNT_ID, String(id));
    }
  } catch (e) {
    console.error('[PreferencesDB] Failed to set default account:', e);
  }
};
