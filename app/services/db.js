import { drizzle } from 'drizzle-orm/expo-sqlite';
import * as SQLite from 'expo-sqlite';
import * as schema from '../db/schema';
import migrations from '../../drizzle/migrations';
import { normalizeSearchText } from './searchNormalize';
import { forceDeleteDatabase } from '../utils/emergencyReset';

const DB_NAME = 'penny.db';

/**
 * Schema fingerprint for the startup fast path.
 *
 * This is the number of migrations this build ships, read straight from the
 * Drizzle journal. It is DERIVED, not hand-maintained, on purpose: adding a
 * migration means adding a journal entry, which increments this value
 * automatically. There is no separate integer to remember to bump.
 *
 * How the fast path uses it (see initializeDatabase):
 *   - After a fully successful init we store this value in `PRAGMA user_version`.
 *   - On the next cold start we read `user_version` (a single SQLite header read,
 *     no table access) and, if it equals SCHEMA_VERSION, skip the expensive
 *     schema-inspection + migration-detection sweep entirely.
 *
 * MIGRATION-SAFETY INVARIANT (do not break): because this value tracks the
 * journal length, ANY new migration raises SCHEMA_VERSION. An existing install
 * carries the OLDER value it was stamped with, so `stored !== SCHEMA_VERSION`
 * and the full migrate path runs — a pending migration can never be skipped by
 * the fast path. This is why the fingerprint is bound to the journal rather than
 * a manually-edited constant. When you add a migration you do NOT touch this
 * line; adding the journal entry is what bumps it.
 *
 * Note: any build predating this feature never wrote `user_version` (defaults to
 * 0), so its first launch after upgrade sees 0 !== SCHEMA_VERSION and runs the
 * full path once, then stamps the fingerprint — identical to today's behavior,
 * just with a fast path unlocked for every subsequent launch.
 */
const SCHEMA_VERSION = migrations.journal.entries.length;

/**
 * Read the persisted schema fingerprint from `PRAGMA user_version`.
 * One SQLite header read — no table access, so it is safe and cheap to call
 * before any schema inspection. Returns 0 on any error or when unset (0 is the
 * SQLite default), which forces the full init path — the safe direction.
 */
const getStoredSchemaVersion = async (rawDb) => {
  try {
    const row = await rawDb.getFirstAsync('PRAGMA user_version');
    // expo-sqlite returns the pragma as a single-column row, e.g. { user_version: 18 }.
    const value = row
      ? (row.user_version ?? row.userVersion ?? Object.values(row)[0])
      : 0;
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  } catch (error) {
    console.warn('[DB] Could not read schema fingerprint (user_version):', error.message);
    return 0;
  }
};

/**
 * Persist the schema fingerprint into `PRAGMA user_version`.
 * NOTE: PRAGMA user_version does not accept bound parameters, so the integer is
 * inlined. `version` is always SCHEMA_VERSION (derived from the journal), never
 * user input, and is coerced to a 32-bit int — no injection surface.
 * Failures are non-fatal: the worst case is the next start re-runs the full path.
 */
const setStoredSchemaVersion = async (rawDb, version) => {
  try {
    await rawDb.runAsync(`PRAGMA user_version = ${Number(version) | 0}`);
  } catch (error) {
    console.warn('[DB] Could not persist schema fingerprint (user_version):', error.message);
  }
};

let dbInstance = null;
let drizzleInstance = null;
let initPromise = null;
let searchNormAvailable = false;

// The queries that are using the connection, and the reset that has it to itself: see
// recreateDatabase.
const runningQueries = new Set();
let resetPromise = null;

export const isSearchNormAvailable = () => searchNormAvailable;

// How many times a statement is prepared before its error is passed on.
const PREPARE_ATTEMPTS = 3;

const isReleasedObjectError = (error) => (
  String(error?.message ?? error).includes('shared object that was already released')
);

/**
 * Prepare a statement again when Expo loses it on the way to SQLite.
 *
 * `expo-modules-core` looks a native object up without a lock, so with several
 * queries under way at once a statement just created can be reported as "already
 * released". The query then failed at random, mostly at start-up, and whatever had
 * asked for it came up empty: the balance chart, a budget month, the operations
 * list. Expo fixed it in SDK 58 only (expo/expo#50939, #50513); once the app is on
 * it, this can go.
 *
 * Every query goes through `prepareAsync`, those inside a transaction too, and
 * nothing has run when it fails, so repeating it is safe for a write as well.
 */
const retryLostStatements = (rawDb) => {
  if (typeof rawDb.prepareAsync !== 'function') return;
  const prepare = rawDb.prepareAsync.bind(rawDb);
  rawDb.prepareAsync = async (source) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await prepare(source);
      } catch (error) {
        if (attempt >= PREPARE_ATTEMPTS || !isReleasedObjectError(error)) throw error;
        console.warn(`[DB] Statement lost before it was prepared, attempt ${attempt} of ${PREPARE_ATTEMPTS}`);
      }
    }
  };
};

/**
 * The open database, or a new connection to it. Unlike getDatabase it does not wait for a
 * reset to be over, which only the reset itself may do without.
 * @returns {Promise<Object>} Object with both raw and drizzle instances
 */
const openDatabase = async () => {
  if (dbInstance && drizzleInstance) {
    return { raw: dbInstance, drizzle: drizzleInstance };
  }

  // If initialization is in progress, wait for it
  if (initPromise) {
    await initPromise;
    return { raw: dbInstance, drizzle: drizzleInstance };
  }

  // Start initialization
  initPromise = (async () => {
    try {
      console.log('Opening database:', DB_NAME);
      dbInstance = await SQLite.openDatabaseAsync(DB_NAME);
      console.log('Database opened successfully, instance:', !!dbInstance);

      if (!dbInstance) {
        throw new Error('Database instance is null after opening');
      }

      retryLostStatements(dbInstance);

      // Register a search-normalization function — SQLite's built-in LOWER() is ASCII-only,
      // so Cyrillic case-folding (and Russian ё/е equivalence) has to be done in JS. The
      // callback delegates to normalizeSearchText() which is the same normalizer applied
      // to the query on the JS side, so SQL-side and in-memory results stay consistent.
      // expo-sqlite 16.x would use createCustomFunctionAsync(name, callback, options).
      //
      // Current expo-sqlite (SDK 56) exposes no custom-function API, so this feature-detect
      // falls through on a real device. That is expected and not an error: OperationsDB
      // falls back to an inline LOWER()+REPLACE() expression (buildSearchNormSql) that still
      // folds the Cyrillic alphabet and ё/е, so search keeps working. The detection is kept
      // so a future expo-sqlite that adds the API is used automatically for full Unicode
      // folding. Nothing is logged on the not-available path to avoid noise.
      try {
        if (typeof dbInstance.createCustomFunctionAsync === 'function') {
          await dbInstance.createCustomFunctionAsync('SEARCH_NORM', normalizeSearchText, { deterministic: true });
          searchNormAvailable = true;
        } else if (typeof dbInstance.createFunctionAsync === 'function') {
          await dbInstance.createFunctionAsync('SEARCH_NORM', normalizeSearchText, { deterministic: true });
          searchNormAvailable = true;
        }
      } catch (fnError) {
        // Registration unexpectedly threw — the inline fallback still handles Cyrillic search.
        console.warn('SEARCH_NORM registration failed, using inline Cyrillic-folding fallback:', fnError.message);
      }

      drizzleInstance = drizzle(dbInstance, { schema });
      console.log('Drizzle instance created');

      await initializeDatabase(dbInstance, drizzleInstance);
      console.log('Database initialized successfully');
    } catch (error) {
      console.error('Failed to open database:', error);
      console.error('Error details:', error.message, error.stack);
      dbInstance = null;
      drizzleInstance = null;
      initPromise = null;
      searchNormAvailable = false;
      throw error;
    }
  })();

  await initPromise;
  initPromise = null;
  return { raw: dbInstance, drizzle: drizzleInstance };
};

/**
 * Get or create the database instance. During a reset that is the one it leaves behind.
 * @returns {Promise<Object>} Object with both raw and drizzle instances
 */
export const getDatabase = async () => {
  while (resetPromise) await resetPromise;
  return openDatabase();
};

/** Runs a query, and keeps a reset off the connection until it has its answer. */
const runQuery = async (query) => {
  while (resetPromise) await resetPromise;
  // Nothing is awaited between that check and the entry in the list, or a reset could begin
  // there without knowing about this query.
  const running = openDatabase().then(({ raw }) => query(raw));
  runningQueries.add(running);
  try {
    return await running;
  } finally {
    runningQueries.delete(running);
  }
};

/**
 * Get the Drizzle instance
 * @returns {Promise<drizzle>}
 */
export const getDrizzle = async () => {
  const { drizzle: db } = await getDatabase();
  return db;
};

/**
 * Check if the database schema is already at the latest version.
 * Verifies all expected tables and key columns exist so we can skip migrate().
 */
const isSchemaComplete = async (rawDb) => {
  try {
    // Check all expected tables exist
    const expectedTables = [
      'accounts', 'categories', 'operations', 'budgets',
      'app_metadata', 'accounts_balance_history', 'planned_operations',
      'notification_merchant_rules', 'pending_notifications',
      'budget_plans', 'budget_plan_lines', 'budget_plan_line_categories',
      'budget_plan_line_groups', 'budget_plan_line_accounts',
      'budget_plan_line_labels',
      'notification_templates',
      'dismissed_notifications',
    ];
    const existingTables = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table'",
    );
    const tableNames = new Set((existingTables || []).map(t => t.name));
    for (const table of expectedTables) {
      if (!tableNames.has(table)) return false;
    }

    // Check accounts has integer id (migration 0002)
    const accountsCols = await rawDb.getAllAsync('PRAGMA table_info(accounts)');
    const accountsId = accountsCols.find(c => c.name === 'id');
    if (!accountsId || accountsId.type.toLowerCase() !== 'integer') return false;

    // Check operations has original_balance (migration 0006)
    const opsCols = await rawDb.getAllAsync('PRAGMA table_info(operations)');
    if (!opsCols.some(c => c.name === 'original_balance')) return false;

    // Check operations has BOTH latitude and longitude (migration 0009). Both are
    // checked because a database can still carry a half-applied 0009 (latitude
    // added, longitude not): migrations only became atomic later, so anything
    // migrated by the older runner may sit in that state. It must not be
    // mistaken for complete, or every INSERT would throw.
    if (!opsCols.some(c => c.name === 'latitude') || !opsCols.some(c => c.name === 'longitude')) return false;

    // Check operations has integer account_id (migration 0002)
    const opsAccountId = opsCols.find(c => c.name === 'account_id');
    if (!opsAccountId || opsAccountId.type.toLowerCase() !== 'integer') return false;

    // Check categories does NOT have exclude_from_forecast (migration 0004)
    const catCols = await rawDb.getAllAsync('PRAGMA table_info(categories)');
    if (catCols.some(c => c.name === 'exclude_from_forecast')) return false;

    // Check operations type enforcement exists (migration 0007)
    // Accept either the new trigger or the old CHECK constraint
    const trigger = await rawDb.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_operations_type_insert'",
    );
    if (!trigger) {
      const opsSchema = await rawDb.getFirstAsync(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='operations'",
      );
      if (!opsSchema?.sql || !/CHECK\s*\(\s*[`"]?type[`"]?\s+IN\s*\(/i.test(opsSchema.sql)) return false;
    }

    // Check accounts has deleted_at column (migration 0008)
    if (!accountsCols.some(c => c.name === 'deleted_at')) return false;

    // Check accounts has card_mask column (migration 0010). The
    // notification_merchant_rules / pending_notifications tables are covered by
    // the expectedTables check above.
    if (!accountsCols.some(c => c.name === 'card_mask')) return false;

    // Check notification_merchant_rules has label_override column (migration 0011).
    const merchantRuleCols = await rawDb.getAllAsync('PRAGMA table_info(notification_merchant_rules)');
    if (!merchantRuleCols.some(c => c.name === 'label_override')) return false;

    // Check accounts has auto_txn_rounding column (migration 0012).
    if (!accountsCols.some(c => c.name === 'auto_txn_rounding')) return false;

    // Check operations has exclude_from_avg column (migration 0013). Without this
    // check, an install complete through 0012 would report "schema complete" and
    // skip migrate(), so 0013 would never add the column for existing users.
    if (!opsCols.some(c => c.name === 'exclude_from_avg')) return false;

    // Check accounts has auto_txn_rounding_mode column (migration 0014). Same
    // reasoning as above: without this check, an install complete through 0013
    // would skip migrate() and never gain the column.
    if (!accountsCols.some(c => c.name === 'auto_txn_rounding_mode')) return false;

    // Check accounts has show_in_main_menu column (migration 0015). Same
    // reasoning: an install complete through 0014 would otherwise skip migrate()
    // and never gain the column.
    if (!accountsCols.some(c => c.name === 'show_in_main_menu')) return false;

    // Check notification_merchant_rules has last_matched_at column (migration 0016).
    // Same reasoning: an install complete through 0015 would otherwise report
    // "schema complete" and skip migrate(), so 0016 would never add the column —
    // and getAllMerchantRules (which ORDER BYs COALESCE(last_matched_at, ...))
    // would throw, wiping the category and name bindings from the UI.
    if (!merchantRuleCols.some(c => c.name === 'last_matched_at')) return false;

    // Check notification_merchant_rules has skip_category column (migration 0031).
    // Same reasoning as 0016's check: an install complete through 0030 would
    // otherwise skip migrate(), and every rule write (which names the column)
    // would throw `no such column: skip_category`.
    if (!merchantRuleCols.some(c => c.name === 'skip_category')) return false;

    // Check notification_merchant_rules has secondary_labels column (migration
    // 0032). Nothing reads the column any more (see app/db/schema.js), but 0032
    // is in the journal: an install without it must still run migrate(), or the
    // schema would not match SCHEMA_VERSION.
    if (!merchantRuleCols.some(c => c.name === 'secondary_labels')) return false;

    // Check pending_notifications has BOTH latitude and longitude (migration 0017).
    // Both are checked for the same reason as operations' 0009 columns: a
    // half-applied 0017 (latitude only) must not be mistaken for complete. Without
    // this check, an install complete through 0016 would skip migrate() and never
    // gain the columns.
    const pendingCols = await rawDb.getAllAsync('PRAGMA table_info(pending_notifications)');
    if (!pendingCols.some(c => c.name === 'latitude') || !pendingCols.some(c => c.name === 'longitude')) return false;

    // Check pending_notifications has force_added (migration 0027). Same
    // reasoning as 0013's check: an install complete through 0026 would otherwise
    // report "schema complete" and skip migrate(), so the column would never be
    // added and every enqueue (which writes it) would throw
    // `table pending_notifications has no column named force_added`.
    if (!pendingCols.some(c => c.name === 'force_added')) return false;

    // Check pending_notifications has detail_payee (migration 0035). Same
    // reasoning: without it every enqueue would name a column that is not there.
    if (!pendingCols.some(c => c.name === 'detail_payee')) return false;

    // Migration 0018: adds the budget_plans and budget_plan_lines tables. Both are
    // covered by the expectedTables check above — a fresh install through 0017 has
    // neither, so its schema reads "incomplete" here and migrate() runs to create
    // them (rather than the fast path skipping migrate() and crashing with
    // `no such table` on the first BudgetPlansDB query).

    // Check budget_plan_lines has BOTH is_recurring and currency columns
    // (migration 0019 — recreate-table migration that also makes plan_id
    // nullable). Both are checked for the same reason as operations' 0009
    // columns: a half-applied 0019 must not be mistaken for complete. Without
    // this check, an install complete through 0018 would report "schema
    // complete" and skip migrate(), so 0019 would never run and every
    // recurring-line query would throw `no such column: is_recurring`.
    const planLineCols = await rawDb.getAllAsync('PRAGMA table_info(budget_plan_lines)');
    if (!planLineCols.some(c => c.name === 'is_recurring') || !planLineCols.some(c => c.name === 'currency')) return false;

    // Check budget_plan_lines has ALL THREE executable-template columns
    // (migration 0020: kind, account_id, last_executed_month). All three are
    // checked for the same reason as operations' 0009 columns: a database
    // migrated by the older, non-atomic runner can sit half-applied, and a
    // half-applied 0020 must not read as complete. Without this check, an install
    // complete through 0019 would skip migrate() and every plan-line query would
    // throw `no such column: kind`.
    if (!planLineCols.some(c => c.name === 'kind')
      || !planLineCols.some(c => c.name === 'account_id')
      || !planLineCols.some(c => c.name === 'last_executed_month')) return false;

    // Check budget_plan_lines has include_children (migration 0021). The
    // accompanying budget_plan_line_categories table is covered by the
    // expectedTables check above, but a database migrated by the older,
    // non-atomic runner can carry a 0021 that created the table and failed the
    // ALTER; that must not read as complete, or every line query would throw
    // `no such column: include_children`.
    if (!planLineCols.some(c => c.name === 'include_children')) return false;

    // Check budget_plan_lines has group_id (migration 0022). The accompanying
    // budget_plan_line_groups table is covered by the expectedTables check above,
    // but a database migrated by the older, non-atomic runner can carry a 0022
    // that created the table and failed the ALTER; that must not read as
    // complete, or every line query would throw `no such column: group_id`.
    if (!planLineCols.some(c => c.name === 'group_id')) return false;

    // Check operations has exclude_from_charts column (migration 0023). Same
    // reasoning as 0013's check: an install complete through 0022 would otherwise
    // report "schema complete" and skip migrate(), so the column would never be
    // added and every chart query (which filters on it) would throw
    // `no such column: exclude_from_charts`.
    if (!opsCols.some(c => c.name === 'exclude_from_charts')) return false;

    // Check operations has from_notification column (migration 0034). Without it
    // an install complete through 0033 would skip migrate(), and every operation
    // saved (the INSERT names the column) would throw
    // `table operations has no column named from_notification`.
    if (!opsCols.some(c => c.name === 'from_notification')) return false;

    // Migration 0024: creates budget_plan_line_accounts (the per-line source
    // account filter). Covered by the expectedTables check above — it is a
    // CREATE TABLE with no accompanying ALTER, so there is no half-applied state
    // a column check would have to catch.

    // Migration 0025: adds the notification_templates table (user-defined
    // parsers). Covered by the expectedTables check above — an install complete
    // through 0024 doesn't have it, so its schema reads "incomplete" here and
    // migrate() runs to create it, rather than the fast path skipping migrate()
    // and every template query throwing `no such table`.

    // Migration 0028: creates budget_plan_line_labels (the per-line label
    // filter). Covered by the expectedTables check above, like 0024 — a single
    // CREATE TABLE with no accompanying ALTER, so there is no half-applied state
    // a column check would have to catch.

    // Migration 0029: creates dismissed_notifications (the rejection log that
    // stops a dismissed bank notification from being re-queued). The table is
    // covered by the expectedTables check above, but a database migrated by the
    // older, non-atomic runner can carry a half-applied 0029 (table created,
    // index not), and that must not read as complete. It would otherwise stamp the fast-path fingerprint and lock in a
    // schema where every dismissal throws `ON CONFLICT clause does not match any
    // PRIMARY KEY or UNIQUE constraint`, leaving the feature silently inert.
    const dismissedIndex = await rawDb.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_dismissed_notifications_fingerprint'",
    );
    if (!dismissedIndex) return false;

    // Migration 0030: adds idx_operations_to_account and
    // idx_operations_account_date. Both are checked, for the same reason as
    // operations' 0009 columns: applyPendingMigrations continues past a failed
    // statement, so a database can carry the first index without the second,
    // and that must not read as complete — it would stamp the fast-path
    // fingerprint and lock in a schema where every transfer query keeps
    // scanning the table. Both statements are IF NOT EXISTS, so re-running is
    // harmless.
    const opsToAccountIndex = await rawDb.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_operations_to_account'",
    );
    if (!opsToAccountIndex) return false;
    const opsAccountDateIndex = await rawDb.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_operations_account_date'",
    );
    if (!opsAccountDateIndex) return false;

    // Migration 0033: adds idx_operations_type_date and drops idx_operations_type.
    // Only the new index is checked: the old one left behind is merely redundant.
    const opsTypeDateIndex = await rawDb.getFirstAsync(
      "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_operations_type_date'",
    );
    if (!opsTypeDateIndex) return false;

    // Check budget_plan_lines has BOTH effective_from and effective_to
    // (migration 0026 — the recurring line's effective month range). Both are
    // checked for the same reason as operations' 0009 columns: a database
    // migrated by the older, non-atomic runner can sit half-applied, and a
    // half-applied 0026 must not read as complete. Without this check, an install
    // complete through 0025 would skip migrate() and every line query would throw
    // `no such column: effective_from`.
    if (!planLineCols.some(c => c.name === 'effective_from')
      || !planLineCols.some(c => c.name === 'effective_to')) return false;

    return true;
  } catch (error) {
    console.warn('[DB] isSchemaComplete check failed:', error.message);
    return false;
  }
};

/**
 * Ensure __drizzle_migrations has the correct number of records matching
 * the journal entries. If records are missing or have null hashes, rebuild
 * the table so future startups see a consistent state.
 */
const syncMigrationRecords = async (rawDb, migrationsConfig) => {
  try {
    const journalEntries = migrationsConfig.journal.entries;
    const existing = await rawDb.getAllAsync(
      'SELECT * FROM __drizzle_migrations ORDER BY created_at ASC',
    ).catch(() => []);

    const hasNullHashes = existing.some(m => !m.hash);
    const countMismatch = existing.length !== journalEntries.length;

    if (!hasNullHashes && !countMismatch) {
      console.log('[DB] Migration records are consistent');
      return;
    }

    console.log(`[DB] Fixing migration records (${existing.length} records, ${hasNullHashes ? 'has null hashes' : 'count mismatch'})`);

    // Drop and recreate with proper records using migration SQL as hash
    // (this matches what Drizzle's expo-sqlite migrator stores)
    await rawDb.runAsync('DROP TABLE IF EXISTS __drizzle_migrations');
    await rawDb.runAsync(
      'CREATE TABLE IF NOT EXISTS __drizzle_migrations (id integer PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)',
    );

    const migrationKeys = Object.keys(migrationsConfig.migrations);
    for (let i = 0; i < journalEntries.length; i++) {
      const key = migrationKeys[i];
      const migrationSql = migrationsConfig.migrations[key];
      // Drizzle stores the raw SQL content as the hash
      const hash = typeof migrationSql === 'string' ? migrationSql : (migrationSql?.default || String(migrationSql));
      await rawDb.runAsync(
        'INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)',
        [hash, journalEntries[i].when],
      );
    }

    console.log(`[DB] Migration records rebuilt: ${journalEntries.length} entries`);
  } catch (error) {
    console.warn('[DB] Failed to sync migration records:', error.message);
    // Non-fatal — schema is already complete, this is just housekeeping
  }
};

/**
 * Apply pending migrations manually, bypassing Drizzle's migrate().
 *
 * WHY: Drizzle's expo-sqlite migrator computes `folderMillis` via formatToMillis()
 * on migration keys like "m0000". Since these aren't date strings, folderMillis = NaN.
 * The comparison `Number(created_at) < NaN` is always false, so if ANY records exist
 * in __drizzle_migrations, Drizzle will never run pending migrations.
 *
 * This function detects which migrations are truly applied (via schema inspection),
 * then executes only the pending ones directly via rawDb, and records them.
 */
export const applyPendingMigrations = async (rawDb, migrationsConfig) => {
  const journalEntries = migrationsConfig.journal.entries;
  const migrationKeys = Object.keys(migrationsConfig.migrations);

  // Determine which migrations have been applied by checking schema markers
  const appliedIndices = await detectAppliedMigrations(rawDb);
  const appliedSet = new Set(appliedIndices);
  console.log(`[DB] Detected ${appliedIndices.length}/${journalEntries.length} migrations as already applied: ${appliedIndices.join(', ')}`);

  const pendingIndices = [];
  for (let i = 0; i < journalEntries.length; i++) {
    if (!appliedSet.has(i)) pendingIndices.push(i);
  }

  if (pendingIndices.length === 0) {
    console.log('[DB] No pending migrations to apply');
    await syncMigrationRecords(rawDb, migrationsConfig);
    return;
  }

  console.log(`[DB] Applying ${pendingIndices.length} pending migrations: ${pendingIndices.map(i => journalEntries[i].tag).join(', ')}`);

  for (const idx of pendingIndices) {
    const key = migrationKeys[idx];
    const migrationSql = migrationsConfig.migrations[key];
    const rawSql = typeof migrationSql === 'string' ? migrationSql : (migrationSql?.default || String(migrationSql));
    const tag = journalEntries[idx].tag;

    // Split on Drizzle's statement breakpoint marker (same logic as Drizzle internals)
    const statements = rawSql.split('--> statement-breakpoint').map(s => s.trim()).filter(Boolean);

    // Stop at the first failure rather than pressing on. Every later migration is
    // written against the schema this one was supposed to produce, so running
    // them would pile failures on failures — and syncMigrationRecords below
    // would then stamp the whole journal as applied, locking the broken state
    // in. Throwing (rather than returning quietly) is what lets a caller that
    // must not proceed on a half-migrated database — importBackupSQLite, which
    // would otherwise read the missing tables as "older backup format" and
    // restore empty ones over the user's live data — abort instead.
    await applyOneMigration(rawDb, tag, statements);
  }

  // Rebuild __drizzle_migrations to reflect all migrations as applied
  await syncMigrationRecords(rawDb, migrationsConfig);
};

/**
 * A statement whose failure means "this step is already in place".
 *
 * Databases left half-migrated by an older build of the app (migrations used to
 * run statement-by-statement outside any transaction, continuing past failures)
 * can carry a column or index a pending migration is about to add. Aborting on
 * that would strand those installs forever, so those two stay skippable.
 *
 * A pre-existing *table* deliberately does NOT qualify. Skipping a failed
 * `CREATE TABLE __new_operations` would leave the leftover table in place and
 * the following `INSERT INTO __new_operations SELECT … FROM operations` would
 * append a second full copy of every row (the id is AUTOINCREMENT, so nothing
 * collides) before the migration renamed it into place — silently doubling the
 * user's operations. {@link dropStaleRebuildTables} clears that leftover before
 * the migration runs instead, so the CREATE genuinely succeeds.
 */
const isAlreadyAppliedError = (message = '') =>
  /duplicate column name|index .* already exists/i.test(message);

/**
 * Drop scratch tables left behind by an interrupted table-rebuild migration.
 *
 * `__new_*` tables exist only for the span of a rebuild migration (`0002`,
 * `0019`): the migration creates one, copies into it, and renames it over the
 * original. One surviving on disk therefore means a previous run died partway —
 * only possible under the old non-transactional runner, since a rebuild is now
 * atomic — and its rows are a partial copy nothing should ever read. Clearing
 * them is what lets the retry start from a clean slate.
 */
const dropStaleRebuildTables = async (rawDb, statements) => {
  const creates = statements.join('\n').match(/CREATE TABLE\s+`?(__new_\w+)`?/gi) || [];
  for (const match of creates) {
    const name = match.replace(/CREATE TABLE\s+`?/i, '').replace(/`$/, '');
    const existing = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      [name],
    ).catch(() => []);
    if (existing && existing.length > 0) {
      console.warn(`[DB] Dropping stale rebuild table ${name} left by an interrupted migration`);
      await rawDb.execAsync(`DROP TABLE IF EXISTS \`${name}\``);
    }
  }
};

/**
 * A statement that must not run inside a transaction.
 *
 * `PRAGMA foreign_keys` is a no-op inside one (as migration 0007 notes), and the
 * recreate-table migrations depend on it actually taking effect while they swap
 * a table out, so the PRAGMAs are hoisted around the transaction instead.
 */
const isPragmaStatement = (stmt) => /^\s*PRAGMA\b/i.test(stmt);

/**
 * Apply one migration atomically.
 *
 * The statements run inside a single transaction, so a migration either lands
 * whole or not at all. That is what makes the recreate-table migrations safe:
 * `0002` and `0019` copy rows into a `__new_*` table and then unconditionally
 * `DROP TABLE operations; DROP TABLE accounts;`. Before this, a copy that failed
 * (a UNIQUE clash in `0002`'s `(name, created_at)` account mapping, `SQLITE_FULL`,
 * anything) still ran the DROP and took the user's data with it. Now the failed
 * copy rolls the DROP back with it.
 *
 * @param {Object} rawDb - Raw SQLite instance
 * @param {string} tag - Migration tag, for logs
 * @param {Array<string>} statements - Statements, already split on breakpoints
 * @throws {Error} When the migration could not be applied; the schema is
 *   unchanged, so the caller must not treat the database as migrated.
 */
const applyOneMigration = async (rawDb, tag, statements) => {
  const pragmas = statements.filter(isPragmaStatement);
  const body = statements.filter(stmt => !isPragmaStatement(stmt));

  console.log(`[DB] Applying migration ${tag} (${body.length} statements)`);

  await dropStaleRebuildTables(rawDb, body);

  // Foreign keys off BEFORE the transaction opens, for the reason above. Only
  // the OFF direction is honoured here; ON is restored in the finally below so
  // an aborted migration cannot leave enforcement disabled.
  const disablesForeignKeys = pragmas.some(p => /foreign_keys\s*=\s*OFF/i.test(p));
  try {
    if (disablesForeignKeys) {
      await rawDb.execAsync('PRAGMA foreign_keys=OFF');
    }

    await rawDb.withTransactionAsync(async () => {
      for (const stmt of body) {
        try {
          await rawDb.execAsync(stmt);
        } catch (stmtErr) {
          if (isAlreadyAppliedError(stmtErr.message)) {
            console.warn(`[DB] Statement in ${tag} already applied, skipping: ${stmtErr.message}`);
            continue;
          }
          console.error(`[DB] Failed SQL: ${stmt.substring(0, 200)}`);
          throw new Error(`Migration ${tag} failed: ${stmtErr.message}`, { cause: stmtErr });
        }
      }
    });
  } catch (migrationErr) {
    console.error(`[DB] ${migrationErr.message} — rolled back, schema left untouched`);
    throw migrationErr;
  } finally {
    if (disablesForeignKeys) {
      await rawDb.execAsync('PRAGMA foreign_keys=ON').catch(() => {});
    }
  }

  console.log(`[DB] Migration ${tag} applied successfully`);
};

/**
 * Detect which migrations have already been applied by inspecting schema state.
 * Returns sorted array of journal indices that are confirmed applied.
 */
const detectAppliedMigrations = async (rawDb) => {
  const applied = [];

  // Helper: check if a table exists
  const tableExists = async (name) => {
    const result = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      [name],
    );
    return result && result.length > 0;
  };

  // Helper: check if an index exists
  const indexExists = async (name) => {
    const result = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='index' AND name=?",
      [name],
    );
    return result && result.length > 0;
  };

  // Helper: get column names for a table
  const getColumns = async (name) => {
    const cols = await rawDb.getAllAsync(`PRAGMA table_info(${name})`).catch(() => []);
    return cols.map(c => ({ name: c.name, type: c.type.toLowerCase() }));
  };

  // Migration 0000: Creates accounts (text id), categories, operations (text id), budgets, app_metadata
  // If accounts table exists at all, 0000 was applied (or superseded by 0002)
  if (await tableExists('accounts')) {
    applied.push(0);
  }

  // Migration 0001: Converts operations.id from text to integer autoincrement
  // Check: operations.id is integer
  if (await tableExists('operations')) {
    const opsCols = await getColumns('operations');
    const opsId = opsCols.find(c => c.name === 'id');
    if (opsId && opsId.type === 'integer') {
      applied.push(1);
    }
  }

  // Migration 0002: Converts accounts.id from text to integer, updates operations.account_id to integer
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    const accId = accCols.find(c => c.name === 'id');
    if (accId && accId.type === 'integer') {
      applied.push(2);
    }
  }

  // Migration 0003: Creates accounts_balance_history table
  if (await tableExists('accounts_balance_history')) {
    applied.push(3);
  }

  // Migration 0004: Removes exclude_from_forecast from categories
  if (await tableExists('categories')) {
    const catCols = await getColumns('categories');
    if (!catCols.some(c => c.name === 'exclude_from_forecast')) {
      applied.push(4);
    }
  }

  // Migration 0005: Creates planned_operations table
  if (await tableExists('planned_operations')) {
    applied.push(5);
  }

  // Migration 0006: Adds original_balance column to operations
  if (await tableExists('operations')) {
    const opsCols = await getColumns('operations');
    if (opsCols.some(c => c.name === 'original_balance')) {
      applied.push(6);
    }
  }

  // Migration 0007: Adds type-enforcement trigger on operations
  const trigger = await rawDb.getFirstAsync(
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name='trg_operations_type_insert'",
  ).catch(() => null);
  // Also accept the old CHECK constraint approach (fresh installs before this change)
  if (trigger) {
    applied.push(7);
  } else {
    const opsSchema = await rawDb.getFirstAsync(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='operations'",
    ).catch(() => null);
    if (opsSchema?.sql && /CHECK\s*\(\s*[`"]?type[`"]?\s+IN\s*\(/i.test(opsSchema.sql)) {
      applied.push(7);
    }
  }

  // Migration 0008: Adds deleted_at column to accounts (soft-delete)
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    if (accCols.some(c => c.name === 'deleted_at')) {
      applied.push(8);
    }
  }

  // Migration 0009: Adds latitude/longitude columns to operations.
  // Require BOTH columns — a half-applied 0009 (latitude only) is not "applied",
  // so the pending statements re-run and add the missing longitude column.
  if (await tableExists('operations')) {
    const opsCols = await getColumns('operations');
    if (opsCols.some(c => c.name === 'latitude') && opsCols.some(c => c.name === 'longitude')) {
      applied.push(9);
    }
  }

  // Migration 0010: Adds accounts.card_mask plus the notification_merchant_rules
  // and pending_notifications tables. Require all three markers — a half-applied
  // 0010 must re-run so the missing pieces are created.
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    const hasCardMask = accCols.some(c => c.name === 'card_mask');
    if (
      hasCardMask &&
      (await tableExists('notification_merchant_rules')) &&
      (await tableExists('pending_notifications'))
    ) {
      applied.push(10);
    }
  }

  // Migration 0011: Adds notification_merchant_rules.label_override column.
  if (await tableExists('notification_merchant_rules')) {
    const ruleCols = await getColumns('notification_merchant_rules');
    if (ruleCols.some(c => c.name === 'label_override')) {
      applied.push(11);
    }
  }

  // Migration 0012: Adds accounts.auto_txn_rounding column.
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    if (accCols.some(c => c.name === 'auto_txn_rounding')) {
      applied.push(12);
    }
  }

  // Migration 0013: Adds operations.exclude_from_avg column.
  if (await tableExists('operations')) {
    const opsCols = await getColumns('operations');
    if (opsCols.some(c => c.name === 'exclude_from_avg')) {
      applied.push(13);
    }
  }

  // Migration 0014: Adds accounts.auto_txn_rounding_mode column.
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    if (accCols.some(c => c.name === 'auto_txn_rounding_mode')) {
      applied.push(14);
    }
  }

  // Migration 0015: Adds accounts.show_in_main_menu column.
  if (await tableExists('accounts')) {
    const accCols = await getColumns('accounts');
    if (accCols.some(c => c.name === 'show_in_main_menu')) {
      applied.push(15);
    }
  }

  // Migration 0016: Adds notification_merchant_rules.last_matched_at column.
  if (await tableExists('notification_merchant_rules')) {
    const ruleCols = await getColumns('notification_merchant_rules');
    if (ruleCols.some(c => c.name === 'last_matched_at')) {
      applied.push(16);
    }

    // Migration 0031: Adds notification_merchant_rules.skip_category column.
    if (ruleCols.some(c => c.name === 'skip_category')) {
      applied.push(31);
    }

    // Migration 0032: Adds notification_merchant_rules.secondary_labels column
    // (unused now, but marking it applied keeps migrate() from re-adding it).
    if (ruleCols.some(c => c.name === 'secondary_labels')) {
      applied.push(32);
    }
  }

  // Migration 0017: Adds latitude/longitude columns to pending_notifications.
  // Require BOTH columns — a half-applied 0017 (latitude only) must re-run so the
  // missing longitude column is added.
  if (await tableExists('pending_notifications')) {
    const pnCols = await getColumns('pending_notifications');
    if (pnCols.some(c => c.name === 'latitude') && pnCols.some(c => c.name === 'longitude')) {
      applied.push(17);
    }

    // Migration 0027: Adds pending_notifications.force_added column.
    if (pnCols.some(c => c.name === 'force_added')) {
      applied.push(27);
    }

    // Migration 0035: Adds pending_notifications.detail_payee column.
    if (pnCols.some(c => c.name === 'detail_payee')) {
      applied.push(35);
    }
  }

  // Migration 0018: Creates budget_plans and budget_plan_lines tables. Require
  // BOTH — a half-applied 0018 (plans created, lines not) must re-run so the
  // missing table is created.
  if ((await tableExists('budget_plans')) && (await tableExists('budget_plan_lines'))) {
    applied.push(18);
  }

  // Migration 0019: recreate-table migration adding is_recurring + currency to
  // budget_plan_lines (and making plan_id nullable). Require BOTH new columns —
  // a half-applied 0019 must re-run so the recreate-table completes.
  if (await tableExists('budget_plan_lines')) {
    const planLineCols = await getColumns('budget_plan_lines');
    if (planLineCols.some(c => c.name === 'is_recurring') && planLineCols.some(c => c.name === 'currency')) {
      applied.push(19);
    }

    // Migration 0020: adds the executable-template columns kind / account_id /
    // last_executed_month to budget_plan_lines. Require ALL THREE — a
    // half-applied 0020 must re-run so the missing columns are added.
    if (planLineCols.some(c => c.name === 'kind')
      && planLineCols.some(c => c.name === 'account_id')
      && planLineCols.some(c => c.name === 'last_executed_month')) {
      applied.push(20);
    }

    // Migration 0021: creates budget_plan_line_categories AND adds
    // budget_plan_lines.include_children. Require both — a half-applied 0021
    // (table created, ALTER failed, or vice versa) must re-run. Re-running is
    // safe: the CREATE is IF NOT EXISTS and the backfill is INSERT OR IGNORE.
    if ((await tableExists('budget_plan_line_categories'))
      && planLineCols.some(c => c.name === 'include_children')) {
      applied.push(21);
    }

    // Migration 0022: creates budget_plan_line_groups AND adds
    // budget_plan_lines.group_id. Require both — a half-applied 0022 must re-run.
    // Re-running is safe: the CREATE and the index are IF NOT EXISTS, and the
    // ALTER only fails (harmlessly, applyPendingMigrations continues) when the
    // column is already there.
    if ((await tableExists('budget_plan_line_groups'))
      && planLineCols.some(c => c.name === 'group_id')) {
      applied.push(22);
    }

    // Migration 0024: creates budget_plan_line_accounts (the per-line source
    // account filter). One CREATE TABLE plus an IF NOT EXISTS index, so the
    // table's presence is the whole marker and re-running is harmless.
    if (await tableExists('budget_plan_line_accounts')) {
      applied.push(24);
    }

    // Migration 0028: creates budget_plan_line_labels (the per-line label
    // filter). One CREATE TABLE plus an IF NOT EXISTS index, so the table's
    // presence is the whole marker and re-running is harmless.
    if (await tableExists('budget_plan_line_labels')) {
      applied.push(28);
    }

    // Migration 0026: adds effective_from / effective_to to budget_plan_lines
    // (a recurring line's effective month range). Require BOTH — a half-applied
    // 0026 must re-run so the missing column is added.
    if (planLineCols.some(c => c.name === 'effective_from')
      && planLineCols.some(c => c.name === 'effective_to')) {
      applied.push(26);
    }
  }

  // Migration 0023: Adds operations.exclude_from_charts column.
  if (await tableExists('operations')) {
    const opsCols = await getColumns('operations');
    if (opsCols.some(c => c.name === 'exclude_from_charts')) {
      applied.push(23);
    }

    // Migration 0034: Adds operations.from_notification column.
    if (opsCols.some(c => c.name === 'from_notification')) {
      applied.push(34);
    }
  }

  // Migration 0025: Adds the notification_templates table (user-defined parsers).
  if (await tableExists('notification_templates')) {
    applied.push(25);
  }

  // Migration 0029: Adds the dismissed_notifications table (rejected bank
  // notifications). Require the unique fingerprint index too, not just the table:
  // applyPendingMigrations continues past a failed statement, and a table created
  // without that index would still satisfy a table-only marker while every
  // dismissal threw `ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE
  // constraint` — silently, so the feature would look present and do nothing.
  // Every statement is IF NOT EXISTS, so re-running to add the index is harmless.
  if ((await tableExists('dismissed_notifications'))
    && (await indexExists('idx_dismissed_notifications_fingerprint'))) {
    applied.push(29);
  }

  // Migration 0030: Adds idx_operations_to_account and
  // idx_operations_account_date. Require BOTH — applyPendingMigrations
  // continues past a failed statement, so a half-applied 0030 must re-run to
  // create the missing index. Both statements are IF NOT EXISTS, so re-running
  // is harmless.
  if ((await indexExists('idx_operations_to_account'))
    && (await indexExists('idx_operations_account_date'))) {
    applied.push(30);
  }

  // Migration 0033: Adds idx_operations_type_date.
  if (await indexExists('idx_operations_type_date')) {
    applied.push(33);
  }

  return applied.sort((a, b) => a - b);
};

/**
 * Run every registered post-migration handler (m0003, m0019, ...) whose
 * migration has been applied but whose completion flag
 * (`post_migration_${key}_completed` in `app_metadata`) is not set yet.
 *
 * This covers BOTH "the handler never ran" (process died between the DDL and
 * the handler) and "the handler ran and threw" (e.g. transient SQLite busy) —
 * both leave the completion flag unset, and both are retried identically.
 *
 * MUST be called from every init path that can observe a fully-migrated
 * schema: the fingerprint fast path, the "schema already complete" path, and
 * the "migrations just applied" path. A stamped `user_version` fingerprint or
 * a structurally-complete schema only proves the DDL finished — it says
 * nothing about whether the accompanying data-bridge handler completed, so
 * every launch must keep checking, or a failed bridge (e.g. legacy budgets
 * never becoming recurring plan lines) is silently abandoned forever.
 *
 * Deliberately does NOT take a caller-scoped "applied hashes" set (e.g. a
 * `finalMigrations` query result) as a parameter — that variable only exists
 * on the slow "migrations were pending" path. Instead it determines whether a
 * migration is applied by calling {@link detectAppliedMigrations}, which
 * inspects schema markers directly and works identically on every path.
 *
 * Cheap in the steady state: when both completion flags are already set (the
 * overwhelming majority of launches), this costs one indexed `app_metadata`
 * lookup per handler and nothing else — the expensive schema-marker sweep
 * only runs when a flag is actually missing.
 */
const retryIncompletePostMigrationHandlers = async (rawDb, migrationsConfig) => {
  if (!migrationsConfig.postMigrationHandlers) return;

  let appliedIndices = null; // lazily computed, only if some flag is missing

  for (const [key, handler] of Object.entries(migrationsConfig.postMigrationHandlers)) {
    const completionKey = `post_migration_${key}_completed`;
    const completionRow = await rawDb.getFirstAsync(
      'SELECT value FROM app_metadata WHERE key = ?',
      [completionKey],
    ).catch(() => null);

    if (completionRow) continue; // already completed - nothing to do

    const tag = migrationsConfig.postMigrationTags?.[key];
    const migrationEntry = tag
      ? migrationsConfig.journal.entries.find(e => e.tag === tag)
      : null;
    if (!migrationEntry) continue; // no journal entry for this handler - can't verify, skip

    if (appliedIndices === null) {
      appliedIndices = new Set(await detectAppliedMigrations(rawDb));
    }
    const migrationIndex = migrationsConfig.journal.entries.indexOf(migrationEntry);
    if (!appliedIndices.has(migrationIndex)) continue; // migration itself hasn't run yet

    console.log(`Running/retrying post-migration handler for ${key}...`);
    try {
      await handler(rawDb);
    } catch (handlerError) {
      console.error(`Post-migration handler ${key} retry failed:`, handlerError);
    }
  }
};

/**
 * Dump all user tables to a JSON file before a destructive schema reset.
 * Uses a dynamic import so expo-file-system is never loaded during normal startup.
 * Returns the saved file path on success, null on failure.
 */
const saveEmergencyBackup = async (rawDb) => {
  try {
    const FileSystem = await import('expo-file-system/legacy');
    const tables = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    );
    const data = {};
    for (const { name } of tables) {
      try {
        data[name] = await rawDb.getAllAsync(`SELECT * FROM "${name}"`);
      } catch {
        data[name] = null;
      }
    }
    const filename = `penny_emergency_backup_${Date.now()}.json`;
    const path = `${FileSystem.documentDirectory}${filename}`;
    await FileSystem.writeAsStringAsync(path, JSON.stringify({ timestamp: new Date().toISOString(), data }));
    return path;
  } catch (err) {
    console.error('[DB] Emergency backup failed:', err);
    return null;
  }
};

/**
 * Check if database is in a corrupted migration state
 */
const isDatabaseCorrupted = async (rawDb) => {
  try {
    // Check if accounts table exists
    const accountsTable = await rawDb.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='accounts'",
    );

    if (accountsTable.length === 0) {
      return false; // No accounts table, fresh database
    }

    // Check the actual schema of accounts table
    const accountsSchema = await rawDb.getAllAsync('PRAGMA table_info(accounts)');
    const idColumn = accountsSchema.find(col => col.name === 'id');

    if (!idColumn) {
      console.warn('Accounts table exists but has no id column - corrupted');
      return true;
    }

    // Check if we have the right schema (integer id with autoincrement)
    // If id is 'text' type, we're in the old schema and migration failed
    if (idColumn.type.toLowerCase() === 'text') {
      console.warn('Accounts table has text id - migration 0002 was not applied');
      return true;
    }

    return false;
  } catch (error) {
    console.error('Error checking database corruption:', error);
    return false;
  }
};

/**
 * Initialize database with Drizzle migrations
 */
const initializeDatabase = async (rawDb, db) => {
  try {
    // FAST PATH: read the stored schema fingerprint first (one header read, no
    // table access). If it equals the schema this build ships, the database was
    // already brought fully up to date by a previous successful init — the
    // fingerprint is ONLY ever written at the very end of that init — so we can
    // skip the whole inspection/migration-detection sweep (isSchemaComplete's
    // ~10 PRAGMA queries, the __drizzle_migrations SELECTs, the corruption
    // re-scan). This is the up-to-date cold-start path that gates first paint.
    //
    // The `SCHEMA_VERSION > 0` guard keeps the fast path inert in the unit-test
    // environment (empty migrations journal → SCHEMA_VERSION 0), where the full
    // path is exercised. In production there is always ≥1 migration.
    //
    // Corruption safety: the only corruption isDatabaseCorrupted() detects is a
    // text-typed accounts.id (migration 0002 never applied). That state is
    // impossible when user_version === SCHEMA_VERSION, because that value is only
    // stamped after a run in which 0002 (and every later migration) completed. So
    // the fast path cannot bypass a corruption this codebase can actually detect.
    const storedVersion = await getStoredSchemaVersion(rawDb);
    if (SCHEMA_VERSION > 0 && storedVersion === SCHEMA_VERSION) {
      console.log(`[DB] Schema fingerprint matches (user_version=${SCHEMA_VERSION}) — fast startup, skipping inspection`);
      // Per-connection PRAGMAs are connection-scoped, NOT schema state — they must
      // run on every open regardless of the fast path.
      await rawDb.runAsync('PRAGMA foreign_keys = ON');
      await rawDb.runAsync('PRAGMA journal_mode = WAL');
      // The fingerprint proves the SCHEMA is complete, not that every post-migration
      // data-bridge handler finished (see retryIncompletePostMigrationHandlers) — a
      // handler can fail on the very run that completes the schema and stamps this
      // fingerprint. Retry is cheap when nothing is pending (see function doc).
      await retryIncompletePostMigrationHandlers(rawDb, migrations);
      return;
    }

    console.log('Running Drizzle migrations...');
    console.log('Available migrations:', migrations.journal.entries.map(e => e.tag).join(', '));

    // Check existing tables
    const existingTables = await rawDb.getAllAsync(
      'SELECT name FROM sqlite_master WHERE type="table" ORDER BY name',
    );
    console.log('Existing tables:', (existingTables || []).map(t => t.name).join(', '));

    // Check for corrupted migration state
    const isCorrupted = await isDatabaseCorrupted(rawDb);
    if (isCorrupted) {
      console.warn('[DB] Corrupted schema detected (text account IDs — migration 0002 not applied)');
      console.warn('[DB] Saving emergency backup before schema reset...');

      const backupPath = await saveEmergencyBackup(rawDb);
      if (backupPath) {
        console.warn(`[DB] Emergency backup saved: ${backupPath}`);
        console.warn('[DB] To recover data: Settings → Import → Restore from file');
      } else {
        console.warn('[DB] Emergency backup could not be saved — data will be lost after reset');
      }

      // Drop all tables and start fresh
      await rawDb.runAsync('PRAGMA foreign_keys = OFF');
      const tables = await rawDb.getAllAsync(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      );
      for (const table of tables) {
        await rawDb.runAsync(`DROP TABLE IF EXISTS "${table.name}"`);
      }
      await rawDb.runAsync('PRAGMA foreign_keys = ON');
      console.log('[DB] Schema reset complete');
    }

    // Check current migration state before running
    const drizzleMigrations = await rawDb.getAllAsync(
      'SELECT name FROM sqlite_master WHERE type="table" AND name="__drizzle_migrations"',
    );

    if (drizzleMigrations && drizzleMigrations.length > 0) {
      const appliedMigrations = await rawDb.getAllAsync('SELECT * FROM __drizzle_migrations ORDER BY created_at ASC');
      const hashList = (appliedMigrations || []).map(m => m.hash || 'null').join(', ');
      console.log('Previously applied migrations:', hashList || 'none');
    } else {
      console.log('No migrations table found - database will be migrated from scratch');
    }

    // SCHEMA COMPLETENESS CHECK: if the database already has the final schema,
    // skip migrate() entirely. This handles imported backups whose __drizzle_migrations
    // table has null hashes or incomplete records — running migrate() against an
    // already-complete schema is wasteful and can produce confusing logs.
    const schemaAlreadyComplete = await isSchemaComplete(rawDb);
    if (schemaAlreadyComplete) {
      console.log('[DB] Schema is already at latest version — skipping migrate()');

      // Fix __drizzle_migrations if it has wrong count or null hashes so future
      // startups are even faster (no need to re-check schema).
      await syncMigrationRecords(rawDb, migrations);
    } else {
      // Schema is NOT complete — apply pending migrations manually.
      // We bypass Drizzle's migrate() because its expo-sqlite migrator has a fatal bug:
      // it computes folderMillis via formatToMillis() on keys like "m0000" → NaN,
      // so the comparison `Number(created_at) < NaN` is always false, meaning
      // pending migrations are never executed when any records exist.
      try {
        await applyPendingMigrations(rawDb, migrations);
      } catch (migrationErr) {
        // A migration aborted and rolled itself back, so the schema sits at the
        // last one that landed. Swallowing this here (rather than failing the
        // whole init) keeps the existing self-heal: the isSchemaComplete check
        // below finds the schema incomplete, declines to stamp the fast-path
        // fingerprint, and the next launch retries from exactly this point.
        // A caller that must not run against a half-migrated database sees the
        // throw instead — see applyPendingMigrations.
        console.error(`[DB] Migrations halted: ${migrationErr.message}`);
      }

      // Log final state
      const finalMigrations = await rawDb.getAllAsync('SELECT * FROM __drizzle_migrations ORDER BY created_at ASC').catch(() => []);
      console.log(`Total migrations applied: ${(finalMigrations || []).length}/${migrations.journal.entries.length}`);
    } // end of else (schema not yet complete)

    // Run (or retry) post-migration handlers regardless of which branch above ran —
    // a migration applied moments ago in this very call, one applied on a previous
    // launch that never got its handler to complete, and one whose handler simply
    // threw are all indistinguishable from "completion flag not set", and all three
    // must be retried here. See retryIncompletePostMigrationHandlers's doc for why
    // this cannot rely on a locally-scoped "applied hashes" set.
    await retryIncompletePostMigrationHandlers(rawDb, migrations);

    // Enable foreign keys and WAL mode (always, regardless of migration path)
    await rawDb.runAsync('PRAGMA foreign_keys = ON');
    await rawDb.runAsync('PRAGMA journal_mode = WAL');

    // Stamp the schema fingerprint ONLY if the schema is actually complete.
    // A migration that aborts rolls itself back and halts the run, and init
    // deliberately swallows that so the next launch can retry — so "init did not
    // throw" is NOT proof the schema is whole. Neither is a clean run against a
    // database the older, non-atomic runner already left half-applied. Verifying
    // completeness here means a half-applied migration leaves user_version
    // unstamped, so the next launch takes the full path and self-heals — instead
    // of the fast path locking in a broken schema forever ("no such column" on
    // every launch). This check runs only on the slow path (the fast path
    // returns early above), so it adds no cost to warm cold starts.
    if (await isSchemaComplete(rawDb)) {
      await setStoredSchemaVersion(rawDb, SCHEMA_VERSION);
      console.log('Database migrations completed successfully');
    } else {
      console.warn('[DB] Schema incomplete after init — not stamping the fast-path fingerprint; next launch will re-verify and heal');
    }
  } catch (error) {
    console.error('Failed to initialize database:', error);    console.error('Error details:', {
      message: error.message,
      cause: error.cause,
      stack: error.stack,
    });
    
    // Log current database state for debugging
    try {
      const tables = await rawDb.getAllAsync('SELECT name FROM sqlite_master WHERE type="table"');
      console.error('Current tables in database:', tables.map(t => t.name).join(', '));
      
      const migrationsCheck = await rawDb.getAllAsync('SELECT * FROM __drizzle_migrations').catch(() => []);
      console.error('Current migration records:', migrationsCheck.length);
    } catch (debugError) {
      console.error('Could not retrieve debug info:', debugError.message);
    }
    throw error;
  }
};

/**
 * Execute a query with parameters (legacy compatibility)
 * @param {string} sqlStr
 * @param {Array} params
 * @returns {Promise<any>}
 */
export const executeQuery = (sqlStr, params = []) => runQuery(async (raw) => {
  try {
    return await raw.runAsync(sqlStr, params);
  } catch (error) {
    console.error('Query execution failed:', error.message, error);
    throw error;
  }
});

/**
 * Execute a SELECT query and return all results (legacy compatibility)
 * @param {string} sqlStr
 * @param {Array} params
 * @returns {Promise<Array>}
 */
export const queryAll = (sqlStr, params = []) => runQuery(async (raw) => {
  try {
    return await raw.getAllAsync(sqlStr, params) || [];
  } catch (error) {
    console.error('Query failed:', error);
    throw error;
  }
});

/**
 * Execute a SELECT query and return first result (legacy compatibility)
 * @param {string} sqlStr
 * @param {Array} params
 * @returns {Promise<any>}
 */
export const queryFirst = (sqlStr, params = []) => runQuery(async (raw) => {
  try {
    return await raw.getFirstAsync(sqlStr, params);
  } catch (error) {
    console.error('Query failed:', error);
    throw error;
  }
});

// Serializes executeTransaction calls so their async statements cannot interleave
// on the shared SQLite connection. withTransactionAsync is used (same connection,
// no new native open) to avoid the startup crash caused by withExclusiveTransactionAsync
// opening a second connection during initialization.
let _lastTransaction = Promise.resolve();

/**
 * Execute multiple statements in a transaction (legacy compatibility)
 * @param {Function} callback - Async function that receives the db instance
 * @returns {Promise<any>}
 *
 * JS-level serialization ensures only one executeTransaction callback runs at a
 * time, preventing async interleaving without the new-connection overhead of
 * withExclusiveTransactionAsync (which caused startup crashes on Android).
 */
export const executeTransaction = async (callback) => {
  // _lastTransaction is always resolved (tail .catch keeps it that way), so
  // chaining with .then is safe and prevents concurrent callbacks from interleaving.
  const txPromise = _lastTransaction.then(async () => {
    // Asked for in its turn: a reset in front of it leaves another connection behind.
    const { raw } = await getDatabase();
    let callbackResult;
    await raw.withTransactionAsync(async () => {
      callbackResult = await callback(raw);
    });
    return callbackResult;
  });

  // Keep the chain always-resolved so the next queued transaction can start,
  // but log and re-throw the error so callers can handle it.
  _lastTransaction = txPromise.catch((err) => {
    console.error('[DB] Transaction failed:', err);
  });
  return txPromise;
};

/**
 * Close the database connection. In the app that is up to recreateDatabase: closed while
 * a query is running, it takes the app down.
 */
export const closeDatabase = async () => {
  if (dbInstance) {
    console.log('Closing database connection...');
    try {
      await dbInstance.closeAsync();
      console.log('Database closed successfully');
    } catch (error) {
      console.error('Error closing database:', error);
    } finally {
      dbInstance = null;
      drizzleInstance = null;
      searchNormAvailable = false;
    }
  }
};

/**
 * Get the current database version based on applied migrations
 * @returns {Promise<string>} Database version (e.g., "2" for 2 migrations applied)
 */
export const getDatabaseVersion = async () => {
  try {
    const { raw } = await getDatabase();

    // Check if migrations table exists
    const tableExists = await raw.getAllAsync(
      'SELECT name FROM sqlite_master WHERE type="table" AND name="__drizzle_migrations"',
    );

    if (tableExists.length === 0) {
      return '0';
    }

    // Get all applied migrations
    const appliedMigrations = await raw.getAllAsync(
      'SELECT * FROM __drizzle_migrations ORDER BY created_at ASC',
    );

    // Return the count of applied migrations (this represents the version)
    return String(appliedMigrations.length);
  } catch (error) {
    console.error('Failed to get database version:', error);
    return '?';
  }
};

/**
 * Drop all tables in the database
 * WARNING: This will delete all data!
 */
export const dropAllTables = async () => {
  try {
    let raw;
    let openedNewConnection = false;

    // Try to get existing database connection, or open a new one
    try {
      if (dbInstance) {
        raw = dbInstance;
      } else {
        console.log('Opening database for table drop...');
        raw = await SQLite.openDatabaseAsync(DB_NAME);
        openedNewConnection = true;
      }
    } catch (openError) {
      console.error('Failed to open database for dropping tables:', openError);
      throw openError;
    }

    // Disable foreign keys temporarily
    await raw.runAsync('PRAGMA foreign_keys = OFF');

    // Get all table names
    const tables = await raw.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    );

    console.log('Tables to drop:', tables.map(t => t.name).join(', '));

    // All of it or nothing, should the app be killed halfway.
    await raw.withTransactionAsync(async () => {
      // Drop each table (including migrations)
      for (const table of tables) {
        await raw.runAsync(`DROP TABLE IF EXISTS "${table.name}"`);
        console.log(`Dropped table: ${table.name}`);
      }

      // CRITICAL: clear the schema fingerprint. user_version is a DB-header value
      // that survives table drops, so leaving it at its stamped SCHEMA_VERSION
      // would make the next getDatabase() take the startup fast path and skip
      // recreating the tables we just dropped — bricking the install with
      // "no such table" until reinstall. Zeroing it forces the full init path
      // (fresh-install branch) on the next open, which recreates the schema.
      await raw.runAsync('PRAGMA user_version = 0');
    });

    // Re-enable foreign keys
    await raw.runAsync('PRAGMA foreign_keys = ON');

    console.log('All tables dropped successfully');

    // Close the database connection properly before resetting instances
    // This ensures the native connection is released
    try {
      await raw.closeAsync();
      console.log('Database connection closed after dropping tables');
    } catch (closeError) {
      console.error('Error closing database after dropping tables:', closeError);
    }

    // Reset the instances to null so it reinitializes on next getDatabase call
    dbInstance = null;
    drizzleInstance = null;
    initPromise = null;
  } catch (error) {
    console.error('Failed to drop tables:', error);
    throw error;
  }
};

/** What recreateDatabase does once nobody can start a query any more. */
const startOver = async () => {
  await Promise.allSettled(runningQueries);
  try {
    await dropAllTables();
  } catch (dropError) {
    // Too broken for that: the whole file goes.
    console.warn('Normal reset failed, trying emergency reset...', dropError);
    await closeDatabase();
    if (!await forceDeleteDatabase()) {
      throw new Error(`Both normal and emergency reset failed: ${dropError.message}`);
    }
  }
  await openDatabase();
};

/**
 * Throw everything away and leave an empty database.
 * WARNING: This will delete all data!
 *
 * It needs the connection to itself. SQLite does not drop a table while anybody is reading
 * ("database table is locked"), and expo-sqlite closes a connection by freeing every
 * statement on it, one that another thread is in the middle of included, which crashes the
 * app. So it takes its turn after the transactions, lets the queries under way finish, and
 * whoever asks for the database meanwhile waits and gets the new one.
 */
export const recreateDatabase = () => {
  const reset = _lastTransaction.then(async () => {
    let letIn;
    resetPromise = new Promise((resolve) => { letIn = resolve; });
    try {
      await startOver();
    } finally {
      resetPromise = null;
      letIn();
    }
  });
  _lastTransaction = reset.catch(() => {});
  return reset;
};
