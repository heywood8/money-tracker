import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { getPreference, setPreference, PREF_KEYS } from './PreferencesDB';
import { queryAll } from './db';
import { parseLabels, serializeLabels } from '../utils/labelUtils';

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

// Configure GoogleSignin once at module load. No webClientId needed since we
// only need client-side access tokens (no server-side offline access).
GoogleSignin.configure({
  scopes: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.file',
  ],
});

/**
 * Get a valid access token using the native Google Sign-In SDK.
 * Throws 'not_signed_in' if the user has never signed in.
 * Throws 'refresh_failed' if getTokens fails (revoked or network error).
 * @returns {Promise<string>} Access token
 */
export const getValidAccessToken = async () => {
  if (!GoogleSignin.hasPreviousSignIn()) {
    throw new Error('not_signed_in');
  }
  try {
    const { accessToken } = await GoogleSignin.getTokens();
    return accessToken;
  } catch {
    throw new Error('refresh_failed');
  }
};

/**
 * Trigger native Google Sign-In UI and return the resulting access token.
 * Throws 'sign_in_cancelled' if the user dismisses the picker.
 * Throws 'auth_failed' on any other error.
 * @returns {Promise<string>} Access token
 */
export const signIn = async () => {
  let response;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    response = await GoogleSignin.signIn();
  } catch (error) {
    console.error('[GoogleSignIn] signIn error:', JSON.stringify(error), 'code:', error?.code, 'message:', error?.message);
    // Older versions of the library rejected a dismissed picker.
    if (error?.code === statusCodes.SIGN_IN_CANCELLED) {
      throw new Error('sign_in_cancelled');
    }
    throw new Error('auth_failed');
  }
  // Since v13 a dismissed picker RESOLVES with { type: 'cancelled' } instead of
  // rejecting. Ignored, the flow went on to getTokens(): with nobody signed in
  // that failed and the user saw "sign-in failed" for their own cancel; with a
  // stale session it quietly carried on with the old (possibly revoked) token.
  if (response?.type === 'cancelled') {
    throw new Error('sign_in_cancelled');
  }
  try {
    const { accessToken } = await GoogleSignin.getTokens();
    return accessToken;
  } catch (error) {
    console.error('[GoogleSignIn] getTokens error:', error?.code, error?.message);
    throw new Error('auth_failed');
  }
};

/**
 * Revoke Google access and sign out (clears the native session).
 * Safe to call even if the user has already revoked access externally.
 */
export const signOut = async () => {
  try {
    await GoogleSignin.revokeAccess();
  } catch {
    // Access may already be revoked; continue to sign out
  }
  await GoogleSignin.signOut();
};

/**
 * Build the 8-sheet data structure from a backup object.
 *
 * The "Planned Operations" sheet is gone as of Budgets v3 phase 3: planned
 * operations are now plan lines, exported in "Budget Plan Lines". Spreadsheets
 * created before this keep a stale tab — it is simply no longer written or read.
 * That sheet's `execution_account` / `last_executed_month` columns are likewise
 * legacy: the app stopped executing lines, but they keep round-tripping so an
 * older spreadsheet restores byte-for-byte.
 * @param {Object} backup - Backup object from createBackup()
 * @returns {Array<{range: string, values: Array<Array>}>}
 */
export const buildSheetsData = (backup) => {
  const {
    accounts, categories, operations, budgets, balance_history,
    budget_plans, budget_plan_lines, budget_plan_line_categories,
    budget_plan_line_groups, budget_plan_line_accounts, budget_plan_line_labels,
  } = backup.data;

  const accountNames = new Map(accounts.map(a => [a.id, a.name]));
  const categoryNames = new Map(categories.map(c => [c.id, c.name]));
  // Line groups (migration 0022) — the name is for the reader, the ID is what
  // makes the round trip; a line carries both, like every other reference here.
  const groupNames = new Map((budget_plan_line_groups || []).map(g => [g.id, g.label]));

  // A line's full category set (migration 0021), keyed by line. Semicolon-joined
  // rather than comma-joined because a category NAME may well contain a comma —
  // and the two columns must split the same way to stay in step.
  const categoryIdsByLine = new Map();
  for (const link of budget_plan_line_categories || []) {
    if (!link.line_id || !link.category_id) continue;
    const current = categoryIdsByLine.get(link.line_id);
    if (current) current.push(link.category_id);
    else categoryIdsByLine.set(link.line_id, [link.category_id]);
  }
  // A backup taken before 0021 has no junction at all: fall back to the line's
  // single category_id so the exported sheet still says what it tracks.
  const lineCategoryIds = (line) => categoryIdsByLine.get(line.id)
    || (line.category_id ? [line.category_id] : []);

  // A line's source-account filter (migration 0024), same shape and same
  // semicolon join. No fallback column exists for it — a pre-0024 backup simply
  // has no filters, which exports as an empty pair of cells ("any account").
  const accountIdsByLine = new Map();
  for (const link of budget_plan_line_accounts || []) {
    if (!link.line_id || link.account_id == null || link.account_id === '') continue;
    const current = accountIdsByLine.get(link.line_id);
    if (current) current.push(link.account_id);
    else accountIdsByLine.set(link.line_id, [link.account_id]);
  }

  // A line's label filter (migration 0028). ONE column, unlike the two above:
  // there is no id to carry alongside the readable name — the label IS both,
  // which also means a mis-split cell has nothing to fall back on. So this is
  // the one list NOT joined on ';' (a label may contain one) but on the label
  // delimiter itself — the character labelUtils guarantees no label holds, and
  // the same one an operation's own description is written with.
  const labelsByLine = new Map();
  for (const link of budget_plan_line_labels || []) {
    if (!link.line_id || link.label == null || link.label === '') continue;
    const current = labelsByLine.get(link.line_id);
    if (current) current.push(String(link.label));
    else labelsByLine.set(link.line_id, [String(link.label)]);
  }

  return [
    {
      // `deleted_at` and the card/rounding columns are not decoration: without
      // them an import re-created every soft-deleted account as a live one and
      // dropped every card binding (#1695). `created_at` goes the same way —
      // it is what orders same-day rows and what category colours key on.
      range: 'Accounts!A1',
      values: [
        ['id', 'name', 'balance', 'currency', 'display_order', 'hidden', 'monthly_target', 'card_mask', 'auto_txn_rounding', 'auto_txn_rounding_mode', 'deleted_at', 'created_at'],
        ...accounts.map(a => [
          a.id, a.name, a.balance, a.currency,
          a.display_order ?? '', a.hidden ?? 0, a.monthly_target ?? '',
          a.card_mask ?? '',
          a.auto_txn_rounding ?? '',
          a.auto_txn_rounding_mode ?? '',
          a.deleted_at ?? '',
          a.created_at ?? '',
        ]),
      ],
    },
    {
      range: 'Operations!A1',
      values: [
        ['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description', 'account_id', 'category_id', 'to_account_id', 'exchange_rate', 'destination_amount', 'destination_currency', 'original_balance', 'exclude_from_avg', 'exclude_from_charts', 'created_at', 'from_notification'],
        ...operations.map(o => [
          o.id, o.date, o.type, o.amount,
          o.source_currency || '',
          categoryNames.get(o.category_id) || '',
          accountNames.get(o.account_id) || '',
          o.to_account_id ? (accountNames.get(o.to_account_id) || '') : '',
          o.description || '',
          o.account_id,
          o.category_id || '',
          o.to_account_id || '',
          o.exchange_rate || '',
          o.destination_amount || '',
          o.destination_currency || '',
          // Everything below used to be dropped on the way out, so a Sheets
          // round trip silently re-included excluded operations in the charts
          // and scrambled same-day order (#1695).
          o.original_balance ?? '',
          o.exclude_from_avg ?? 0,
          o.exclude_from_charts ?? 0,
          o.created_at ?? '',
          o.from_notification ?? 0,
        ]),
      ],
    },
    {
      range: 'Categories!A1',
      values: [
        ['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow', 'created_at'],
        ...categories.map(c => [
          c.id, c.name, c.type, c.category_type, c.icon || '',
          c.parent_id || '', c.color || '', c.is_shadow ?? 0,
          // A category with no colour of its own is coloured from its
          // created_at (categoryUtils), so re-stamping it on import repainted
          // the whole tree (#1695).
          c.created_at ?? '',
        ]),
      ],
    },
    {
      range: 'Budgets!A1',
      values: [
        ['id', 'category', 'amount', 'currency', 'period_type', 'start_date', 'end_date', 'is_recurring', 'rollover_enabled', 'category_id'],
        ...(budgets || []).map(b => [
          b.id,
          categoryNames.get(b.category_id) || '',
          b.amount, b.currency, b.period_type, b.start_date, b.end_date || '',
          b.is_recurring, b.rollover_enabled,
          b.category_id || '',
        ]),
      ],
    },
    {
      range: 'Balance History!A1',
      values: [
        ['account', 'date', 'balance', 'account_id'],
        ...(balance_history || []).map(h => [
          accountNames.get(h.account_id) || '',
          h.date, h.balance,
          h.account_id,
        ]),
      ],
    },
    {
      range: 'Budget Plans!A1',
      values: [
        ['id', 'month', 'currency', 'expected_income'],
        ...(budget_plans || []).map(p => [
          p.id, p.month, p.currency, p.expected_income ?? '0',
        ]),
      ],
    },
    {
      range: 'Budget Plan Lines!A1',
      values: [
        ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'group', 'group_id', 'spending_accounts', 'spending_account_ids', 'effective_from', 'effective_to', 'tracked_labels'],
        ...(budget_plan_lines || []).map(l => {
          const ids = lineCategoryIds(l);
          const sourceIds = accountIdsByLine.get(l.id) || [];
          const trackedLabels = labelsByLine.get(l.id) || [];
          return [
            l.id, l.plan_id || '', l.label || '', l.amount, l.comment || '',
            categoryNames.get(l.category_id) || '',
            l.to_account_id ? (accountNames.get(l.to_account_id) || '') : '',
            l.category_id || '',
            l.to_account_id || '',
            l.sort_order ?? 0,
            l.is_recurring ?? 0,
            l.currency || '',
            l.kind || '',
            l.account_id ? (accountNames.get(l.account_id) || '') : '',
            l.account_id || '',
            l.last_executed_month || '',
            // The whole set the line tracks: names for the reader, IDs for the
            // round trip. `category`/`category_id` above stay as the primary one
            // so an older sheet layout keeps working unchanged.
            ids.map(id => categoryNames.get(id) || '').join(';'),
            ids.join(';'),
            l.include_children === 0 ? 0 : 1,
            l.group_id ? (groupNames.get(l.group_id) || '') : '',
            l.group_id || '',
            // The source-account filter (migration 0024): names for the reader,
            // IDs for the round trip. Both blank means "any account".
            sourceIds.map(id => accountNames.get(id) || '').join(';'),
            sourceIds.join(';'),
            // The months a recurring line applies to (migration 0026). Blank on
            // either side is open-ended — a budget still running, or one that
            // predates the columns and so speaks for every month.
            l.effective_from || '',
            l.effective_to || '',
            // The label filter (migration 0028): which operations an income line
            // counts. Blank means "not tracked by label".
            serializeLabels(trackedLabels),
          ];
        }),
      ],
    },
    {
      // Line groups (migration 0022). A blank `amount` is the normal state: the
      // group's budget is then the sum of the lines pointing at it, so there is
      // nothing to write down — and `currency` only accompanies an override.
      range: 'Budget Line Groups!A1',
      values: [
        ['id', 'label', 'amount', 'currency', 'sort_order'],
        ...(budget_plan_line_groups || []).map(g => [
          g.id, g.label, g.amount ?? '', g.currency ?? '', g.sort_order ?? 0,
        ]),
      ],
    },
  ];
};

/**
 * Parse a Sheets API valueRange into an array of row objects.
 * Row 0 is the header; subsequent rows become key/value objects.
 * @param {Object|undefined} valueRange
 * @returns {Array<Object>}
 */
const parseSheet = (valueRange) => {
  const rows = valueRange?.values || [];
  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] ?? ''; });
    return obj;
  });
};

/**
 * Tab title a valueRange's `range` names.
 *
 * The API echoes each range back in canonical A1 form, and that form quotes a
 * title containing a space: a request for `Balance History` comes back as
 * `'Balance History'!A1:D40`. Matching the raw string against `Balance History!`
 * therefore missed every multi-word tab, which imported as empty and let the
 * restore clear those tables with nothing to put back.
 *
 * @param {string} range - e.g. `Accounts!A1:G3` or `'Budget Plans'!A1:D2`
 * @returns {string} the unquoted tab title
 */
export const sheetTitleOfRange = (range) => {
  const text = String(range || '');
  const bang = text.lastIndexOf('!');
  const title = bang === -1 ? text : text.slice(0, bang);
  if (title.length >= 2 && title.startsWith('\'') && title.endsWith('\'')) {
    // Inside quotes, a literal apostrophe is doubled.
    return title.slice(1, -1).replace(/''/g, '\'');
  }
  return title;
};

/**
 * Import all app data from the saved Google Sheets spreadsheet.
 * Fetches all 8 sheets in one batchGet call, resolves foreign keys
 * (ID-first, name fallback), and returns a backup object compatible
 * with restoreBackup(). Does NOT call restoreBackup itself.
 *
 * @param {string} accessToken - Valid Google OAuth access token
 * @param {Function} [onProgress] - Optional callback({ step, status })
 *   Steps: 'connect' | 'parse'. Statuses: 'in_progress' | 'completed'.
 * @returns {Promise<Object>} Backup object matching createBackup() format
 */
export const importFromSheets = async (accessToken, onProgress) => {
  const report = (step, status) => onProgress?.({ step, status });

  // ── Step 1: connect ────────────────────────────────────────────────
  report('connect', 'in_progress');

  const spreadsheetId = await getPreference(PREF_KEYS.GOOGLE_SHEETS_SPREADSHEET_ID);
  if (!spreadsheetId) {
    throw new Error('no_spreadsheet_configured');
  }

  const sheetNames = ['Accounts', 'Operations', 'Categories', 'Budgets', 'Balance History', 'Budget Plans', 'Budget Plan Lines', 'Budget Line Groups'];
  const batchGet = (names) => fetch(
    `${SHEETS_API}/${spreadsheetId}/values:batchGet?${names.map(n => `ranges=${encodeURIComponent(n)}`).join('&')}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );

  let response = await batchGet(sheetNames);

  // A range naming a tab the spreadsheet doesn't have fails the WHOLE call with
  // a 400 — which is what every spreadsheet written by an older build would do
  // the moment a tab is added to the list above. Rather than paying for a
  // metadata read on every import, ask for the titles only once that happens and
  // retry with the ones that are actually there; the absent ones then parse as
  // empty (see findSheet below).
  if (!response.ok && response.status === 400) {
    const existingTitles = await getSheetTitles(accessToken, spreadsheetId);
    const presentSheetNames = sheetNames.filter(name => existingTitles.has(name));
    if (presentSheetNames.length === 0) {
      // Not one recognizable tab — this is some other spreadsheet, not a Penny
      // export. Say so instead of "successfully importing" nothing over the
      // user's whole database.
      throw new Error('fetch_sheets_failed');
    }
    response = await batchGet(presentSheetNames);
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    if (response.status === 404) throw new Error('spreadsheet_not_found');
    throw new Error(data.error?.message || 'fetch_sheets_failed');
  }

  const { valueRanges = [] } = await response.json();
  report('connect', 'completed');

  // ── Step 2: parse ──────────────────────────────────────────────────
  report('parse', 'in_progress');

  // Find a sheet's valueRange by its tab title (quoted or not in the response)
  const findValueRange = (name) => valueRanges.find(r => r.range && sheetTitleOfRange(r.range) === name);
  const findSheet = (name) => parseSheet(findValueRange(name));

  // An export writes a header row into every tab, even for an empty table. When
  // not one core tab has it, the spreadsheet holds no Penny data at all: most
  // likely an export cleared the tabs and then failed to write them. Importing
  // it would clear every table on restore, so refuse it.
  const hasHeaderRow = (name) => (findValueRange(name)?.values?.length ?? 0) > 0;
  if (!['Accounts', 'Categories', 'Operations'].some(hasHeaderRow)) {
    throw new Error('fetch_sheets_failed');
  }

  const accountRows = findSheet('Accounts');
  const categoryRows = findSheet('Categories');
  const operationRows = findSheet('Operations');
  const budgetRows = findSheet('Budgets');
  const historyRows = findSheet('Balance History');
  const budgetPlanRows = findSheet('Budget Plans');
  const budgetPlanLineRows = findSheet('Budget Plan Lines');
  // Absent from any spreadsheet written before migration 0022 — findSheet then
  // yields [], and every line imports ungrouped.
  const budgetLineGroupRows = findSheet('Budget Line Groups');

  // Build lookup maps: id->id (direct) and name->id (fallback)
  const accountIdMap = new Map();
  accountRows.forEach(a => {
    if (a.name) accountIdMap.set(a.name, String(a.id));
    if (a.id !== '' && a.id != null) accountIdMap.set(String(a.id), String(a.id));
  });

  const categoryIdMap = new Map();
  categoryRows.forEach(c => {
    if (c.name) categoryIdMap.set(c.name, String(c.id));
    if (c.id !== '' && c.id != null) categoryIdMap.set(String(c.id), String(c.id));
  });

  // Resolve a foreign key: prefer the ID column value, fall back to name column
  const resolveAccountId = (row, idCol, nameCol) => {
    if (row[idCol] !== '' && row[idCol] != null) {
      const byId = accountIdMap.get(String(row[idCol]));
      if (byId != null) return byId;
    }
    return row[nameCol] ? (accountIdMap.get(row[nameCol]) ?? null) : null;
  };

  // A blank cell is "not stated", which for every optional column means NULL —
  // an empty string is not the same thing: '' in `deleted_at` reads as a
  // soft-deleted account, '' in `card_mask` as a card binding to nothing.
  const blankToNull = (value) => (
    value === '' || value == null ? null : value
  );

  // A 0/1 column read numerically. Every cell the Sheets API hands back is
  // TEXT, and the string '0' is truthy in JS — so a truthiness test turned
  // every exclusion flag on for every imported operation (#1693).
  const asSheetFlag = (value, fallback = 0) => {
    if (value === '' || value == null) return fallback;
    const numeric = Number(value);
    if (Number.isNaN(numeric)) return fallback;
    return numeric === 0 ? 0 : 1;
  };

  // A blank/absent cell is "not stated" and reads as ON (the pre-0021
  // behaviour); only an explicit 0 turns the descendant roll-up off.
  const readIncludeChildren = (value) => (
    value === '' || value == null ? 1 : (Number(value) === 0 ? 0 : 1)
  );

  // A YYYY-MM cell, or null for a blank one / anything that isn't a month —
  // the effective bounds of a recurring line, where null means "unbounded".
  const asSheetMonth = (value) => (
    typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value.trim())
      ? value.trim()
      : null
  );

  const resolveCategoryId = (row, idCol, nameCol) => {
    if (row[idCol] !== '' && row[idCol] != null) {
      const byId = categoryIdMap.get(String(row[idCol]));
      if (byId != null) return byId;
    }
    return row[nameCol] ? (categoryIdMap.get(row[nameCol]) ?? null) : null;
  };

  const now = new Date().toISOString();

  const accounts = accountRows.map(a => ({
    id: a.id !== '' ? a.id : undefined,
    name: a.name,
    balance: a.balance || '0',
    currency: a.currency || 'USD',
    display_order: a.display_order !== '' ? Number(a.display_order) : null,
    hidden: asSheetFlag(a.hidden, 0),
    monthly_target: a.monthly_target || null,
    // Absent from every spreadsheet written before these columns existed, which
    // is exactly the blank-is-null case: no card, no rounding, not deleted.
    card_mask: blankToNull(a.card_mask),
    auto_txn_rounding: a.auto_txn_rounding !== '' && a.auto_txn_rounding != null
      ? Number(a.auto_txn_rounding)
      : null,
    auto_txn_rounding_mode: blankToNull(a.auto_txn_rounding_mode),
    // Re-stamping this as null resurrected every deleted account (#1695).
    deleted_at: blankToNull(a.deleted_at),
    created_at: blankToNull(a.created_at) || now,
    updated_at: now,
  }));

  const categories = categoryRows.map(c => ({
    id: c.id,
    name: c.name,
    type: c.type,
    category_type: c.category_type,
    parent_id: c.parent_id || null,
    icon: c.icon || null,
    color: c.color || null,
    is_shadow: c.is_shadow !== '' ? Number(c.is_shadow) : 0,
    created_at: blankToNull(c.created_at) || now,
    updated_at: now,
  }));

  const operations = operationRows.map(o => ({
    type: o.type,
    amount: o.amount,
    account_id: resolveAccountId(o, 'account_id', 'account'),
    category_id: resolveCategoryId(o, 'category_id', 'category'),
    to_account_id: (o.to_account || o.to_account_id)
      ? resolveAccountId(o, 'to_account_id', 'to_account')
      : null,
    date: o.date,
    created_at: blankToNull(o.created_at) || now,
    description: o.description || null,
    exchange_rate: o.exchange_rate || null,
    destination_amount: o.destination_amount || null,
    source_currency: o.currency || null,
    destination_currency: o.destination_currency || null,
    original_balance: blankToNull(o.original_balance),
    exclude_from_avg: asSheetFlag(o.exclude_from_avg, 0),
    exclude_from_charts: asSheetFlag(o.exclude_from_charts, 0),
    // 2 as it is: one that Penny booked on its own.
    from_notification: Number(o.from_notification) === 2 ? 2 : asSheetFlag(o.from_notification, 0),
  }));

  const budgets = budgetRows.map(b => ({
    id: b.id,
    category_id: resolveCategoryId(b, 'category_id', 'category'),
    amount: b.amount,
    currency: b.currency,
    period_type: b.period_type,
    start_date: b.start_date,
    end_date: b.end_date || null,
    is_recurring: b.is_recurring !== '' ? Number(b.is_recurring) : 1,
    rollover_enabled: b.rollover_enabled !== '' ? Number(b.rollover_enabled) : 0,
    created_at: now,
    updated_at: now,
  }));

  const balance_history = historyRows.map(h => ({
    account_id: resolveAccountId(h, 'account_id', 'account'),
    date: h.date,
    balance: h.balance,
    created_at: now,
  }));

  const budget_plans = budgetPlanRows.map(p => ({
    id: p.id,
    month: p.month,
    currency: p.currency,
    expected_income: p.expected_income || '0',
    created_at: now,
    updated_at: now,
  }));

  // Groups first: a line's group reference resolves against them. Same ID-first,
  // name-fallback shape as every other reference on this sheet, so a group the
  // user renamed by hand still lands on the right row.
  const budget_plan_line_groups = budgetLineGroupRows
    .filter(g => g.id && g.label)
    .map(g => ({
      id: g.id,
      label: g.label,
      // A blank amount is a DERIVED group; its currency goes with it.
      amount: g.amount === '' || g.amount == null ? null : String(g.amount),
      currency: (g.amount === '' || g.amount == null) ? null : (g.currency || null),
      sort_order: (g.sort_order !== '' && g.sort_order != null) ? Number(g.sort_order) : 0,
      created_at: now,
      updated_at: now,
    }));

  const groupIdMap = new Map();
  budget_plan_line_groups.forEach(g => {
    groupIdMap.set(String(g.id), String(g.id));
    if (g.label) groupIdMap.set(g.label, String(g.id));
  });

  const budget_plan_lines = budgetPlanLineRows.map(l => {
    const isRecurring = l.is_recurring !== '' && l.is_recurring != null ? Number(l.is_recurring) : 0;
    return {
      id: l.id,
      // A recurring (global template) line has no plan_id (migration 0019).
      plan_id: isRecurring ? null : (l.plan_id || null),
      label: l.label || null,
      amount: l.amount,
      comment: l.comment || null,
      // Exactly one target: resolve category or account, whichever the row carries.
      category_id: (l.category || l.category_id) ? resolveCategoryId(l, 'category_id', 'category') : null,
      to_account_id: (l.account || l.to_account_id) ? resolveAccountId(l, 'to_account_id', 'account') : null,
      sort_order: (l.sort_order !== '' && l.sort_order != null) ? Number(l.sort_order) : 0,
      is_recurring: isRecurring,
      // Since migration 0020 a one-off line may carry its own currency too, so
      // this is no longer gated on is_recurring.
      currency: l.currency || null,
      kind: l.kind || null,
      // Legacy execution account (see buildSheetsData) — preserved as stored.
      account_id: (l.execution_account || l.account_id)
        ? resolveAccountId(l, 'account_id', 'execution_account')
        : null,
      last_executed_month: l.last_executed_month || null,
      // Only an explicit 0 switches the roll-up off. A blank cell — every
      // pre-0021 sheet, and any row a user added by hand — means "not stated",
      // which is the default ON; `Number('')` is 0, so this cannot go through
      // a plain numeric comparison.
      include_children: readIncludeChildren(l.include_children),
      // Group membership. A reference to a group the sheet doesn't list drops to
      // null (the line imports ungrouped) rather than dangling into a failed FK.
      group_id: (l.group_id || l.group)
        ? (groupIdMap.get(String(l.group_id)) ?? groupIdMap.get(String(l.group)) ?? null)
        : null,
      // The effective month range of a recurring line (migration 0026). Only a
      // real YYYY-MM survives: a blank cell, a sheet written before the columns
      // existed, or something a hand-editor typed into them all read as "no
      // bound on that side", which is how every pre-0026 recurring line behaves.
      // Meaningless on a one-off line, which its plan_id already scopes.
      effective_from: isRecurring ? asSheetMonth(l.effective_from) : null,
      effective_to: isRecurring ? asSheetMonth(l.effective_to) : null,
      created_at: now,
      updated_at: now,
    };
  });

  // Category links (migration 0021). Read from `category_ids` when the sheet has
  // it, else from the human-facing `categories` names — someone editing the
  // spreadsheet by hand will reach for the names column, and silently dropping
  // what they typed there would be the worst kind of quiet. A sheet with neither
  // (written before 0021) falls back to the single category the row already
  // resolved, so a line never comes back from a round trip tracking nothing.
  const budget_plan_line_categories = [];
  const splitList = (value) => String(value || '').split(';').map(part => part.trim()).filter(Boolean);
  // IDs first; a name counts only when it names something the IDs did not
  // already cover. An export fills both columns, and names are not unique (the
  // default set alone has nine "Other"s), so resolving the echoed name could
  // land on a different category of that name and link it as an extra target.
  // A name typed in by hand beside the IDs still gets through.
  const resolveIdsThenNames = (ids, names, idMap, nameById) => {
    const resolved = splitList(ids).map(token => idMap.get(token) ?? null).filter(Boolean);
    const coveredNames = new Set(resolved.map(id => nameById.get(id)).filter(Boolean));
    for (const name of splitList(names)) {
      if (coveredNames.has(name)) continue;
      const id = idMap.get(name) ?? null;
      if (id) resolved.push(id);
    }
    return resolved;
  };
  const categoryNameById = new Map(categoryRows.map(c => [String(c.id), c.name]));
  const accountNameById = new Map(accountRows.map(a => [String(a.id), a.name]));
  for (let i = 0; i < budgetPlanLineRows.length; i++) {
    const row = budgetPlanLineRows[i];
    const line = budget_plan_lines[i];
    if (!line.id) continue;
    // Both columns go through categoryIdMap, which is keyed by ID *and* by name.
    const listed = resolveIdsThenNames(row.category_ids, row.categories, categoryIdMap, categoryNameById);
    const resolved = listed.length > 0 ? listed : (line.category_id ? [line.category_id] : []);
    const seen = new Set();
    for (const categoryId of resolved) {
      if (seen.has(categoryId)) continue;
      seen.add(categoryId);
      budget_plan_line_categories.push({ line_id: line.id, category_id: categoryId });
    }
    // Keep the denormalized primary inside the set it heads: a sheet whose
    // `category` cell was cleared while `categories` still lists targets would
    // otherwise import a line whose column and junction disagree.
    line.category_id = resolved[0] ?? null;
  }

  // Source-account filter (migration 0024). Same two-column shape as the
  // categories above — IDs when the sheet has them, names when someone filled
  // the readable column in by hand. There is deliberately NO fallback: a sheet
  // with neither column was written before 0024, and its lines counted spending
  // from any account, which is an empty filter.
  const budget_plan_line_accounts = [];
  for (let i = 0; i < budgetPlanLineRows.length; i++) {
    const row = budgetPlanLineRows[i];
    const line = budget_plan_lines[i];
    if (!line.id) continue;
    const listed = resolveIdsThenNames(row.spending_account_ids, row.spending_accounts, accountIdMap, accountNameById);
    const seen = new Set();
    for (const accountId of listed) {
      if (seen.has(accountId)) continue;
      seen.add(accountId);
      budget_plan_line_accounts.push({ line_id: line.id, account_id: accountId });
    }
  }

  // Label filter (migration 0028). One column, not the two the references above
  // need: a label is its own identity, so there is nothing to map — the cell's
  // text IS what gets stored and matched against operations. A sheet without the
  // column was written before 0028 and its lines were tracked by nothing.
  // A hand-typed cell reads the same way an operation's description does, so
  // "Аванс | Advance" is two labels however the person spaced it.
  const budget_plan_line_labels = [];
  for (let i = 0; i < budgetPlanLineRows.length; i++) {
    const row = budgetPlanLineRows[i];
    const line = budget_plan_lines[i];
    if (!line.id) continue;
    // parseLabels, not splitList: the cell is written with the label delimiter
    // (see buildSheetsData) precisely so a label containing a semicolon survives
    // the round trip, and it de-duplicates case-insensitively on the way in.
    for (const label of parseLabels(row.tracked_labels)) {
      budget_plan_line_labels.push({ line_id: line.id, label });
    }
  }

  // Preserve current app preferences (language, theme, etc.) so they survive the restore.
  // Do NOT catch DB errors here — a locked or corrupted DB must abort the import loudly
  // rather than silently overwriting all user preferences with an empty set (#747).
  const app_metadata = await queryAll('SELECT * FROM app_metadata WHERE key != ?', ['db_version']);

  report('parse', 'completed');

  return {
    version: 1,
    timestamp: now,
    platform: 'native',
    data: {
      accounts,
      categories,
      operations,
      budgets,
      app_metadata,
      balance_history,
      // Planned operations are plan lines now (Budgets v3 phase 3) — the sheet is
      // no longer exported or read, so nothing is imported into the legacy table.
      planned_operations: [],
      budget_plans,
      budget_plan_lines,
      budget_plan_line_categories,
      budget_plan_line_groups,
      budget_plan_line_accounts,
      budget_plan_line_labels,
    },
  };
};

const createSpreadsheet = async (accessToken) => {
  const response = await fetch(SHEETS_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: 'Penny – export' },
      sheets: [
        { properties: { title: 'Accounts' } },
        { properties: { title: 'Operations' } },
        { properties: { title: 'Categories' } },
        { properties: { title: 'Budgets' } },
        { properties: { title: 'Balance History' } },
        { properties: { title: 'Budget Plans' } },
        { properties: { title: 'Budget Plan Lines' } },
        { properties: { title: 'Budget Line Groups' } },
      ],
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || 'create_spreadsheet_failed');
  }
  return data.spreadsheetId;
};

/**
 * Titles of the tabs a spreadsheet actually has.
 *
 * Both the export and the import name their tabs by hand, and the Sheets API
 * rejects the WHOLE request (400, "Unable to parse range") when any range names
 * a tab that doesn't exist. A spreadsheet created by an older build of the app
 * has fewer tabs than today's list — so every call that spans them has to ask
 * first, or one added tab breaks every existing user's export.
 * @param {string} accessToken
 * @param {string} spreadsheetId
 * @returns {Promise<Set<string>>}
 */
const getSheetTitles = async (accessToken, spreadsheetId) => {
  const response = await fetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    if (response.status === 404) throw new Error('spreadsheet_not_found');
    throw new Error(data.error?.message || 'get_sheet_ids_failed');
  }
  const data = await response.json();
  return new Set((data.sheets || []).map(s => s.properties?.title).filter(Boolean));
};

/**
 * Every tab's title → its properties. One metadata read serves every job the
 * export needs it for: knowing which tabs are missing, the IDs to hang the basic
 * filters on, and each tab's grid size — how far down a previous export can
 * reach, and so how many rows the write has to blank.
 * @param {string} accessToken
 * @param {string} spreadsheetId
 * @returns {Promise<Map<string, Object>>}
 */
const getSheetsByTitle = async (accessToken, spreadsheetId) => {
  const response = await fetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    // Deleted (404), or owned by a Google account this one cannot open (403
    // PERMISSION_DENIED — a backup restored on a device signed in to another
    // account carries the old spreadsheet id).
    if (response.status === 404
      || (response.status === 403 && data.error?.status === 'PERMISSION_DENIED')) {
      throw new Error('spreadsheet_not_found');
    }
    throw new Error(data.error?.message || 'get_sheet_ids_failed');
  }
  const data = await response.json();
  return new Map((data.sheets || []).map(s => [s.properties?.title, s.properties]));
};

/**
 * Create any of `sheetNames` the spreadsheet is missing, returning the properties
 * of the ones created. A no-op when it already has them all, which is the usual
 * case — this exists for the spreadsheet a user has been exporting into since
 * before the newest tab was added, where naming an absent tab in a range fails
 * the whole call with a 400.
 * @param {string} accessToken
 * @param {string} spreadsheetId
 * @param {Array<string>} missing
 * @returns {Promise<Map<string, Object>>}
 */
const addSheets = async (accessToken, spreadsheetId, missing) => {
  const response = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: missing.map(title => ({ addSheet: { properties: { title } } })),
    }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    throw new Error(data.error?.message || 'create_spreadsheet_failed');
  }
  // Each addSheet reply carries the new tab's properties, so the filters below
  // can be applied to a tab created moments ago without a second metadata read.
  const data = await response.json().catch(() => ({}));
  const added = new Map();
  for (const reply of data.replies || []) {
    const properties = reply.addSheet?.properties;
    if (properties?.title != null) added.set(properties.title, properties);
  }
  return added;
};

const applyFilters = async (accessToken, spreadsheetId, sheetIds) => {
  const requests = sheetIds.map(sheetId => ({
    setBasicFilter: {
      filter: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0 } },
    },
  }));
  const response = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
  });
  if (!response.ok) {
    const data = await response.json();
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    throw new Error(data.error?.message || 'apply_filters_failed');
  }
  await response.json().catch(() => {});
};

/**
 * Shrink each tab to exactly the export just written into it, so the next
 * export's blank rows (see writeBlock) only reach this one's length. Without
 * it a tab's grid only ever grew: one that once held 80,000 operations would
 * be padded with tens of thousands of blank rows on every export after. It
 * also drops the columns right of the data that a wider export once filled.
 *
 * Best effort, and never thrown: by now the data is safely written, and an
 * export must not fail over tidying up after it. A tab left untrimmed is
 * trimmed by the next export.
 * @param {string} accessToken
 * @param {string} spreadsheetId
 * @param {Array<{sheetId: number, rowCount: number, columnCount: number}>} sizes
 */
const trimSheets = async (accessToken, spreadsheetId, sizes) => {
  try {
    const response = await fetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: sizes.map(({ sheetId, rowCount, columnCount }) => ({
          updateSheetProperties: {
            properties: { sheetId, gridProperties: { rowCount, columnCount } },
            fields: 'gridProperties.rowCount,gridProperties.columnCount',
          },
        })),
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      console.warn('[GoogleSheets] Could not trim the exported tabs:', response.status, data.error?.message);
      return;
    }
    await response.json().catch(() => {});
  } catch (error) {
    console.warn('[GoogleSheets] Could not trim the exported tabs:', error?.message);
  }
};

// Widest row of a tab's values — the header, in every tab the export builds.
const sheetWidth = values => values.reduce((width, row) => Math.max(width, row.length), 0);

/**
 * A tab's values as the export writes them: every row as wide as the widest,
 * or as the tab as it stood before this run if that was wider, then blank rows
 * down to the bottom of that tab.
 *
 * The blank rows are what clears a previous, longer export — in the same
 * request as the new data, so the two land or fail together. Clearing those
 * rows in a call of their own after the write meant that call failing left the
 * old export's tail under the new data, and the import took the mix, bringing
 * deleted operations back. Every cell carries a value because the API skips a
 * null (or a row's missing tail) rather than emptying it.
 *
 * The blank columns do the same for a previous, wider export (the Operations
 * tab lost its location columns): without them the old tail columns, header
 * included, outlived the write whenever the trim after it failed, and the
 * import read the stale `created_at` header over the real one.
 *
 * The tab's size is what the previous export left once trimSheets cut the tab
 * down to it, so the padding reaches that export's length and no further. Data
 * longer than the tab grows it — the export has always relied on that for more
 * than the default 1000 rows of operations.
 * @param {{range: string, values: Array<Array>}} sheet
 * @param {?{rowCount: number, columnCount: number}} grid - the tab's size before
 *   this run; null for a tab this run created, which has nothing to clear
 * @returns {{range: string, values: Array<Array>}}
 */
const writeBlock = ({ range, values }, grid) => {
  const width = Math.max(sheetWidth(values), grid?.columnCount ?? 0);
  const rows = values.map(row => Array.from({ length: width }, (_, i) => row[i] ?? ''));
  const blank = Array(width).fill('');
  for (let row = rows.length; row < (grid?.rowCount ?? 0); row += 1) rows.push(blank);
  return { range, values: rows };
};

const writeSheets = async (accessToken, spreadsheetId, sheets) => {
  const response = await fetch(`${SHEETS_API}/${spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: sheets.map(s => ({ range: s.range, values: s.values })),
    }),
  });
  if (!response.ok) {
    const data = await response.json();
    if (response.status === 401) {
      await signOut();
      throw new Error('refresh_failed');
    }
    if (response.status === 429) throw new Error('quota_exceeded');
    throw new Error(data.error?.message || 'write_sheets_failed');
  }
  await response.json().catch(() => {});
};

/**
 * Export all app data to Google Sheets.
 * @param {string} accessToken - Valid Google OAuth access token
 * @param {Object} backup - Backup object from createBackup()
 * @param {Function} [onProgress] - Optional callback({ step, status }) for progress reporting.
 *   Steps: 'connect' | 'write'. Statuses: 'in_progress' | 'completed'.
 * @returns {Promise<string>} URL of the spreadsheet
 */
export const exportToSheets = async (accessToken, backup, onProgress) => {
  const report = (step, status) => onProgress?.({ step, status });

  report('connect', 'in_progress');
  let spreadsheetId = await getPreference(PREF_KEYS.GOOGLE_SHEETS_SPREADSHEET_ID);
  // One metadata read up front, before anything names a range: a spreadsheet
  // from an older build lacks the newest tabs, and naming an absent one in a
  // range fails the entire call. The same read supplies the sheet IDs the
  // filters need, each tab's size (how far down a previous export can reach),
  // and tells whether the stored spreadsheet can still be opened at all.
  let sheetByTitle = null;
  let createdHere = false;
  if (spreadsheetId) {
    try {
      sheetByTitle = await getSheetsByTitle(accessToken, spreadsheetId);
    } catch (error) {
      if (error.message !== 'spreadsheet_not_found') throw error;
      // The stored spreadsheet was deleted, or belongs to another Google
      // account. It used to stay stored, so every export failed the same way
      // with no way to recover; a new one is created in its place instead.
      spreadsheetId = null;
    }
  }
  if (!spreadsheetId) {
    spreadsheetId = await createSpreadsheet(accessToken);
    await setPreference(PREF_KEYS.GOOGLE_SHEETS_SPREADSHEET_ID, spreadsheetId);
    sheetByTitle = await getSheetsByTitle(accessToken, spreadsheetId);
    createdHere = true;
  }
  report('connect', 'completed');

  const sheets = buildSheetsData(backup);
  const sheetNames = sheets.map(s => s.range.split('!')[0]);

  // Nothing is cleared up front. Clearing every tab before the write meant a
  // write that failed left the whole spreadsheet empty; now the new data and the
  // blanking of the rows below it are one request (see writeBlock), so a failure
  // leaves the previous export exactly as it was.
  report('write', 'in_progress');
  const missing = sheetNames.filter(name => !sheetByTitle.has(name));
  if (missing.length > 0) {
    const added = await addSheets(accessToken, spreadsheetId, missing);
    for (const [title, properties] of added) sheetByTitle.set(title, properties);
  }
  // A tab's size as the previous export left it — none for a spreadsheet or tab
  // this run created, which are empty.
  const gridOf = title => (createdHere || missing.includes(title)
    ? null
    : sheetByTitle.get(title)?.gridProperties ?? null);
  const blocks = sheets.map(sheet => writeBlock(sheet, gridOf(sheet.range.split('!')[0])));
  await writeSheets(accessToken, spreadsheetId, blocks);
  const sheetIds = sheetNames
    .map(name => sheetByTitle.get(name)?.sheetId)
    .filter(id => id !== undefined);
  await applyFilters(accessToken, spreadsheetId, sheetIds);
  // Each tab that existed before this run, cut down to what was just written.
  // Never below a frozen row or column plus one: Sheets refuses to delete every
  // unfrozen row, and one refusal would fail the whole trim.
  const sizes = [];
  for (const { range, values } of sheets) {
    const title = range.split('!')[0];
    const grid = gridOf(title);
    const sheetId = sheetByTitle.get(title)?.sheetId;
    if (!grid || sheetId === undefined) continue;
    sizes.push({
      sheetId,
      rowCount: Math.max(values.length, (grid.frozenRowCount ?? 0) + 1, 1),
      columnCount: Math.max(sheetWidth(values), (grid.frozenColumnCount ?? 0) + 1, 1),
    });
  }
  if (sizes.length > 0) await trimSheets(accessToken, spreadsheetId, sizes);
  report('write', 'completed');

  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
};
