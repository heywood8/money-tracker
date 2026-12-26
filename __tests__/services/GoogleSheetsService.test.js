import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import {
  getValidAccessToken,
  signIn,
  signOut,
  buildSheetsData,
  exportToSheets,
  importFromSheets,
  sheetTitleOfRange,
} from '../../app/services/GoogleSheetsService';

jest.mock('../../app/services/PreferencesDB', () => ({
  PREF_KEYS: { GOOGLE_SHEETS_SPREADSHEET_ID: 'google_sheets_spreadsheet_id' },
  getPreference: jest.fn(),
  setPreference: jest.fn(),
}));

jest.mock('../../app/services/db', () => ({
  queryAll: jest.fn(() => Promise.resolve([])),
}));

const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('GoogleSheetsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch.mockReset();
  });

  describe('getValidAccessToken', () => {
    it('returns access token from GoogleSignin when user has previous sign-in', async () => {
      GoogleSignin.hasPreviousSignIn.mockReturnValue(true);
      GoogleSignin.getTokens.mockResolvedValue({ accessToken: 'fresh-token', idToken: 'id' });

      const token = await getValidAccessToken();

      expect(token).toBe('fresh-token');
      expect(GoogleSignin.getTokens).toHaveBeenCalled();
    });

    it('throws not_signed_in when no previous sign-in', async () => {
      GoogleSignin.hasPreviousSignIn.mockReturnValue(false);

      await expect(getValidAccessToken()).rejects.toThrow('not_signed_in');
      expect(GoogleSignin.getTokens).not.toHaveBeenCalled();
    });

    it('propagates errors from getTokens as refresh_failed', async () => {
      GoogleSignin.hasPreviousSignIn.mockReturnValue(true);
      GoogleSignin.getTokens.mockRejectedValue(new Error('network error'));

      await expect(getValidAccessToken()).rejects.toThrow('refresh_failed');
    });
  });

  describe('signIn', () => {
    it('calls hasPlayServices, signIn, getTokens and returns access token', async () => {
      GoogleSignin.hasPlayServices.mockResolvedValue(true);
      GoogleSignin.signIn.mockResolvedValue({ type: 'success', data: { user: { email: 'u@g.com' } } });
      GoogleSignin.getTokens.mockResolvedValue({ accessToken: 'new-token', idToken: 'id' });

      const token = await signIn();

      expect(GoogleSignin.hasPlayServices).toHaveBeenCalled();
      expect(GoogleSignin.signIn).toHaveBeenCalled();
      expect(token).toBe('new-token');
    });

    // The installed library (v16) resolves a dismissed picker with
    // { type: 'cancelled' }. Ignored, the flow reached getTokens() and reported a
    // failure for the user's own cancel, or reused a stale session's token.
    it('throws sign_in_cancelled when signIn resolves as cancelled, without reading tokens', async () => {
      GoogleSignin.hasPlayServices.mockResolvedValue(true);
      GoogleSignin.signIn.mockResolvedValue({ type: 'cancelled', data: null });

      await expect(signIn()).rejects.toThrow('sign_in_cancelled');
      expect(GoogleSignin.getTokens).not.toHaveBeenCalled();
    });

    it('throws auth_failed when getTokens fails after a successful sign-in', async () => {
      GoogleSignin.hasPlayServices.mockResolvedValue(true);
      GoogleSignin.signIn.mockResolvedValue({ type: 'success', data: { user: { email: 'u@g.com' } } });
      GoogleSignin.getTokens.mockRejectedValue(Object.assign(new Error('no user'), { code: 'getTokens' }));

      await expect(signIn()).rejects.toThrow('auth_failed');
    });

    it('throws when signIn is cancelled (older library versions reject)', async () => {
      GoogleSignin.hasPlayServices.mockResolvedValue(true);
      const cancelError = new Error('cancelled');
      cancelError.code = statusCodes.SIGN_IN_CANCELLED;
      GoogleSignin.signIn.mockRejectedValue(cancelError);

      await expect(signIn()).rejects.toThrow('sign_in_cancelled');
    });

    it('throws auth_failed on other sign-in errors', async () => {
      GoogleSignin.hasPlayServices.mockResolvedValue(true);
      GoogleSignin.signIn.mockRejectedValue(new Error('something went wrong'));

      await expect(signIn()).rejects.toThrow('auth_failed');
    });
  });

  describe('signOut', () => {
    it('calls revokeAccess and signOut', async () => {
      GoogleSignin.revokeAccess.mockResolvedValue(undefined);
      GoogleSignin.signOut.mockResolvedValue(undefined);

      await signOut();

      expect(GoogleSignin.revokeAccess).toHaveBeenCalled();
      expect(GoogleSignin.signOut).toHaveBeenCalled();
    });

    it('still calls signOut even if revokeAccess throws', async () => {
      GoogleSignin.revokeAccess.mockRejectedValue(new Error('already revoked'));
      GoogleSignin.signOut.mockResolvedValue(undefined);

      await signOut();

      expect(GoogleSignin.signOut).toHaveBeenCalled();
    });
  });

  describe('buildSheetsData', () => {
    const mockBackup = {
      data: {
        accounts: [
          { id: 1, name: 'Checking', balance: '1000', currency: 'USD' },
        ],
        categories: [
          { id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense', icon: 'food', is_shadow: 0 },
          { id: 'shadow-adj', name: 'Balance Adj', type: 'entry', category_type: 'expense', icon: 'cash', is_shadow: 1 },
        ],
        operations: [
          {
            id: 10, type: 'expense', amount: '50', account_id: 1,
            category_id: 'cat-1', to_account_id: null,
            date: '2026-01-01', description: 'Groceries', source_currency: 'USD',
          },
        ],
        budgets: [
          {
            id: 'bud-1', category_id: 'cat-1', amount: '500', currency: 'USD',
            period_type: 'monthly', start_date: '2026-01-01', end_date: null,
            is_recurring: 1, rollover_enabled: 0,
          },
        ],
        planned_operations: [
          {
            id: 'plan-1', name: 'Rent', type: 'expense', amount: '1200',
            account_id: 1, category_id: 'cat-1', to_account_id: null,
            description: 'Monthly rent', is_recurring: 1,
          },
        ],
        balance_history: [
          { account_id: 1, date: '2026-01-01', balance: '1000' },
        ],
      },
    };

    // The "Planned Operations" tab is gone as of Budgets v3 phase 3 — planned
    // operations are plan lines with a template now, exported in Budget Plan Lines.
    it('returns 8 sheets with correct titles', async () => {
      const sheets = buildSheetsData(mockBackup);
      const titles = sheets.map(s => s.range.split('!')[0]);
      expect(titles).toEqual([
        'Accounts', 'Operations', 'Categories', 'Budgets', 'Balance History',
        'Budget Plans', 'Budget Plan Lines', 'Budget Line Groups',
      ]);
    });

    it('no longer exports a Planned Operations sheet', async () => {
      const sheets = buildSheetsData(mockBackup);
      expect(sheets.find(s => s.range.startsWith('Planned Operations'))).toBeUndefined();
    });

    it('maps Accounts sheet with correct headers and data row', async () => {
      const sheets = buildSheetsData(mockBackup);
      const accounts = sheets.find(s => s.range.startsWith('Accounts'));
      expect(accounts.values[0]).toContain('id');
      expect(accounts.values[0]).toContain('name');
      expect(accounts.values[0]).toContain('balance');
      expect(accounts.values[0]).toContain('currency');
      expect(accounts.values[1]).toContain(1);
      expect(accounts.values[1]).toContain('Checking');
      expect(accounts.values[1]).toContain('1000');
      expect(accounts.values[1]).toContain('USD');
    });

    it('maps Operations sheet with human-readable account and category names', async () => {
      const sheets = buildSheetsData(mockBackup);
      const ops = sheets.find(s => s.range.startsWith('Operations'));
      expect(ops.values[0]).toContain('id');
      expect(ops.values[0]).toContain('date');
      expect(ops.values[0]).toContain('type');
      expect(ops.values[0]).toContain('amount');
      expect(ops.values[0]).toContain('currency');
      expect(ops.values[0]).toContain('category');
      expect(ops.values[0]).toContain('account');
      expect(ops.values[0]).toContain('to_account');
      expect(ops.values[0]).toContain('description');
      const idxCategory = ops.values[0].indexOf('category');
      const idxAccount = ops.values[0].indexOf('account');
      const idxToAccount = ops.values[0].indexOf('to_account');
      expect(ops.values[1][idxCategory]).toBe('Food');
      expect(ops.values[1][idxAccount]).toBe('Checking');
      expect(ops.values[1][idxToAccount]).toBe('');
    });

    it('includes all categories including shadow ones', async () => {
      const sheets = buildSheetsData(mockBackup);
      const cats = sheets.find(s => s.range.startsWith('Categories'));
      expect(cats.values).toHaveLength(3); // header + 2 categories
    });

    it('maps Budgets sheet with category name instead of id', async () => {
      const sheets = buildSheetsData(mockBackup);
      const budgets = sheets.find(s => s.range.startsWith('Budgets'));
      expect(budgets.values[1][1]).toBe('Food');
    });

    it('maps Balance History with account name instead of id', async () => {
      const sheets = buildSheetsData(mockBackup);
      const history = sheets.find(s => s.range.startsWith('Balance History'));
      expect(history.values[0]).toContain('account');
      expect(history.values[0]).toContain('date');
      expect(history.values[0]).toContain('balance');
      expect(history.values[1][0]).toBe('Checking');
    });
  });

  describe('buildSheetsData — new columns', () => {
    const mockBackup = {
      data: {
        accounts: [
          { id: 1, name: 'Checking', balance: '100', currency: 'USD', display_order: 0, hidden: 0, monthly_target: '500' },
        ],
        categories: [
          { id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense', icon: 'fast-food', parent_id: 'cat-root', color: '#ff0000', is_shadow: 0 },
        ],
        operations: [
          { id: 5, date: '2024-01-15', type: 'expense', amount: '50', source_currency: 'USD', category_id: 'cat-1', account_id: 1, to_account_id: null, description: 'Lunch', exchange_rate: null, destination_amount: null, destination_currency: null },
        ],
        budgets: [
          { id: 'bud-1', category_id: 'cat-1', amount: '200', currency: 'USD', period_type: 'monthly', start_date: '2024-01-01', end_date: null, is_recurring: 1, rollover_enabled: 0 },
        ],
        planned_operations: [
          { id: 'plan-1', name: 'Rent', type: 'expense', amount: '1000', account_id: 1, category_id: 'cat-1', to_account_id: null, description: 'Monthly rent', is_recurring: 1 },
        ],
        balance_history: [
          { account_id: 1, date: '2024-01-15', balance: '100' },
        ],
      },
    };

    it('Accounts sheet includes display_order, hidden, monthly_target', async () => {
      const sheets = buildSheetsData(mockBackup);
      const accounts = sheets.find(s => s.range === 'Accounts!A1');
      expect(accounts.values[0]).toContain('display_order');
      expect(accounts.values[0]).toContain('hidden');
      expect(accounts.values[0]).toContain('monthly_target');
      expect(accounts.values[1]).toContain(0);   // display_order value
      expect(accounts.values[1]).toContain(0);   // hidden value
      expect(accounts.values[1]).toContain('500'); // monthly_target value
    });

    it('Categories sheet includes parent_id, color, is_shadow', async () => {
      const sheets = buildSheetsData(mockBackup);
      const cats = sheets.find(s => s.range === 'Categories!A1');
      expect(cats.values[0]).toContain('parent_id');
      expect(cats.values[0]).toContain('color');
      expect(cats.values[0]).toContain('is_shadow');
      expect(cats.values[1]).toContain('cat-root');
      expect(cats.values[1]).toContain('#ff0000');
      expect(cats.values[1]).toContain(0);
    });

    it('Operations sheet includes account_id, category_id, to_account_id, exchange_rate, destination_amount, destination_currency', async () => {
      const sheets = buildSheetsData(mockBackup);
      const ops = sheets.find(s => s.range === 'Operations!A1');
      expect(ops.values[0]).toContain('account_id');
      expect(ops.values[0]).toContain('category_id');
      expect(ops.values[0]).toContain('to_account_id');
      expect(ops.values[0]).toContain('exchange_rate');
      expect(ops.values[0]).toContain('destination_amount');
      expect(ops.values[0]).toContain('destination_currency');
      expect(ops.values[1]).toContain(1);       // account_id value
      expect(ops.values[1]).toContain('cat-1'); // category_id value
    });

    it('Budgets sheet includes category_id', async () => {
      const sheets = buildSheetsData(mockBackup);
      const budgets = sheets.find(s => s.range === 'Budgets!A1');
      expect(budgets.values[0]).toContain('category_id');
      expect(budgets.values[1]).toContain('cat-1');
    });

    it('Balance History sheet includes account_id', async () => {
      const sheets = buildSheetsData(mockBackup);
      const history = sheets.find(s => s.range === 'Balance History!A1');
      expect(history.values[0]).toContain('account_id');
      expect(history.values[1]).toContain(1);
    });
  });

  describe('exportToSheets', () => {
    const { getPreference, setPreference } = require('../../app/services/PreferencesDB');

    const mockBackup = {
      data: {
        accounts: [{ id: 1, name: 'Cash', balance: '100', currency: 'USD' }],
        categories: [{ id: 'c1', name: 'Food', type: 'entry', category_type: 'expense', icon: 'food' }],
        operations: [],
        budgets: [],
        planned_operations: [],
        balance_history: [],
      },
    };

    // Every tab today's export writes. The metadata read happens FIRST now (it
    // spots the tabs a spreadsheet is missing, supplies the IDs the filters hang
    // off and the grid sizes that bound the stale-area clear), so a spreadsheet
    // described here as complete makes the export exactly four calls: metadata,
    // write, filters, and the trim of each tab to its new size.
    const grid = { rowCount: 1000, columnCount: 26 };
    const mockMetadata = {
      sheets: [
        { properties: { title: 'Accounts', sheetId: 0, gridProperties: grid } },
        { properties: { title: 'Operations', sheetId: 1, gridProperties: grid } },
        { properties: { title: 'Categories', sheetId: 2, gridProperties: grid } },
        { properties: { title: 'Budgets', sheetId: 3, gridProperties: grid } },
        { properties: { title: 'Balance History', sheetId: 4, gridProperties: grid } },
        { properties: { title: 'Budget Plans', sheetId: 5, gridProperties: grid } },
        { properties: { title: 'Budget Plan Lines', sheetId: 6, gridProperties: grid } },
        { properties: { title: 'Budget Line Groups', sheetId: 7, gridProperties: grid } },
      ],
    };
    const callsTo = (path) => mockFetch.mock.calls.filter(([url]) => url.includes(path));

    it('creates a new spreadsheet and stores its ID on first export', async () => {
      getPreference.mockResolvedValue(null);
      setPreference.mockResolvedValue(undefined);
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ spreadsheetId: 'new-sheet-id' }),
      });
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // writeSheets
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // applyFilters
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // clearSheets

      const url = await exportToSheets('access-token', mockBackup);

      expect(url).toBe('https://docs.google.com/spreadsheets/d/new-sheet-id');
      expect(setPreference).toHaveBeenCalledWith('google_sheets_spreadsheet_id', 'new-sheet-id');
    });

    // The stored id used to be the only route to a spreadsheet: once it was
    // deleted from Drive, or the backup was restored under another Google
    // account, every export failed the same way with no way out.
    describe('a stored spreadsheet that can no longer be opened', () => {
      const exportsIntoNewSpreadsheet = async (failedMetadataResponse) => {
        getPreference.mockResolvedValue('gone-sheet-id');
        setPreference.mockResolvedValue(undefined);
        mockFetch.mockResolvedValueOnce(failedMetadataResponse); // stored spreadsheet
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ spreadsheetId: 'fresh-sheet-id' }) }); // create
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // its metadata
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // writeSheets
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // applyFilters
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // clearSheets

        const url = await exportToSheets('access-token', mockBackup);

        expect(url).toBe('https://docs.google.com/spreadsheets/d/fresh-sheet-id');
        expect(setPreference).toHaveBeenCalledWith('google_sheets_spreadsheet_id', 'fresh-sheet-id');
      };

      it('creates a new one when the stored one was deleted', async () => {
        await exportsIntoNewSpreadsheet({ ok: false, status: 404, json: async () => ({ error: { status: 'NOT_FOUND' } }) });
      });

      it('creates a new one when the stored one belongs to another account', async () => {
        await exportsIntoNewSpreadsheet({
          ok: false, status: 403, json: async () => ({ error: { status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } }),
        });
      });

      it('still fails on other errors instead of abandoning the spreadsheet', async () => {
        getPreference.mockResolvedValue('existing-sheet-id');
        mockFetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: { message: 'Backend error' } }) });

        await expect(exportToSheets('access-token', mockBackup)).rejects.toThrow('Backend error');
        expect(setPreference).not.toHaveBeenCalled();
      });
    });

    it('updates existing spreadsheet without creating a new one on re-export', async () => {
      getPreference.mockResolvedValue('existing-sheet-id');
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // writeSheets
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // applyFilters
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // trimSheets

      const url = await exportToSheets('access-token', mockBackup);

      expect(url).toBe('https://docs.google.com/spreadsheets/d/existing-sheet-id');
      expect(mockFetch).toHaveBeenCalledTimes(4);
      expect(setPreference).not.toHaveBeenCalled();
    });

    it('applies basic filters to every exported sheet after writing data', async () => {
      getPreference.mockResolvedValue('sheet-id');
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // writeSheets
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // applyFilters
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // clearSheets

      await exportToSheets('access-token', mockBackup);

      const applyFiltersCall = mockFetch.mock.calls[2];
      const body = JSON.parse(applyFiltersCall[1].body);
      expect(body.requests).toHaveLength(8);
      expect(body.requests[0].setBasicFilter.filter.range.sheetId).toBe(0);
      expect(body.requests[7].setBasicFilter.filter.range.sheetId).toBe(7);
    });

    it('throws refresh_failed and signs out when writeSheets returns 401', async () => {
      getPreference.mockResolvedValue('sheet-id');
      GoogleSignin.revokeAccess.mockResolvedValue(undefined);
      GoogleSignin.signOut.mockResolvedValue(undefined);
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      });

      await expect(exportToSheets('expired-token', mockBackup)).rejects.toThrow('refresh_failed');
      expect(GoogleSignin.signOut).toHaveBeenCalled();
    });

    it('throws quota_exceeded when batchUpdate returns 429', async () => {
      getPreference.mockResolvedValue('sheet-id');
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({ error: { message: 'Quota exceeded' } }),
      });

      await expect(exportToSheets('access-token', mockBackup)).rejects.toThrow('quota_exceeded');
    });

    // The export used to clear every tab and then write. A write that failed
    // (quota, a dropped connection, an oversized payload) left the spreadsheet
    // empty — which the import refuses — so the only off-device copy was gone.
    describe('a failed write keeps the previous export', () => {
      it('does not clear anything before a write that fails with 429', async () => {
        getPreference.mockResolvedValue('sheet-id');
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
        mockFetch.mockResolvedValueOnce({
          ok: false,
          status: 429,
          json: async () => ({ error: { message: 'Quota exceeded' } }),
        });

        await expect(exportToSheets('access-token', mockBackup)).rejects.toThrow('quota_exceeded');

        expect(callsTo('values:batchClear')).toHaveLength(0);
      });

      it('blanks the rows past the new data inside the write itself', async () => {
        getPreference.mockResolvedValue('sheet-id');
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
        const progress = [];

        await exportToSheets('access-token', mockBackup, event => progress.push(event));

        // One request carries the new rows AND the blanking of the old tail, so
        // a failure after it can no longer leave the two mixed.
        const { data } = JSON.parse(callsTo('values:batchUpdate')[0][1].body);
        const accounts = data.find(d => d.range === 'Accounts!A1');
        // A header plus one row, then blank rows down to the tab's 1000, every
        // row as wide as the tab's 26 columns.
        expect(accounts.values).toHaveLength(1000);
        expect(accounts.values[1][1]).toBe('Cash');
        expect(accounts.values[2]).toEqual(Array(26).fill(''));
        expect(accounts.values[999]).toEqual(Array(26).fill(''));
        const history = data.find(d => d.range === 'Balance History!A1');
        expect(history.values).toHaveLength(1000);
        expect(history.values[1]).toEqual(Array(26).fill(''));

        // Nothing is cleared in a call of its own any more.
        expect(callsTo('values:batchClear')).toHaveLength(0);

        // Each tab is then cut down to exactly what was written into it, so the
        // next export's blank rows reach this one's length and no further.
        const trim = mockFetch.mock.calls
          .map(([url, options]) => ({ url, body: JSON.parse(options?.body || '{}') }))
          .find(({ body }) => body.requests?.some(r => r.updateSheetProperties));
        const sizeOf = sheetId => trim.body.requests
          .find(r => r.updateSheetProperties.properties.sheetId === sheetId).updateSheetProperties;
        expect(sizeOf(0)).toEqual({
          properties: { sheetId: 0, gridProperties: { rowCount: 2, columnCount: 12 } },
          fields: 'gridProperties.rowCount,gridProperties.columnCount',
        });
        expect(sizeOf(4).properties.gridProperties).toEqual({ rowCount: 1, columnCount: 4 });
        expect(trim.body.requests).toHaveLength(8);

        expect(progress.map(p => `${p.step}:${p.status}`)).toEqual([
          'connect:in_progress', 'connect:completed',
          'write:in_progress', 'write:completed',
        ]);
      });

      // The Operations tab lost its latitude/longitude columns, so an export
      // over one written before that is narrower than the tab. The old tail
      // columns must be blanked in the write itself: left to the best-effort
      // trim, a failed trim left a stale `created_at` header in column U that
      // the import read over the real one in column S.
      it('blanks the columns a wider previous export left, inside the write', async () => {
        getPreference.mockResolvedValue('sheet-id');
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        const oldOperationsGrid = { rowCount: 3, columnCount: 21 };
        mockFetch.mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            sheets: mockMetadata.sheets.map(sheet => (sheet.properties.title === 'Operations'
              ? { properties: { ...sheet.properties, gridProperties: oldOperationsGrid } }
              : sheet)),
          }),
        });

        await exportToSheets('access-token', mockBackup);

        const { data } = JSON.parse(callsTo('values:batchUpdate')[0][1].body);
        const operations = data.find(d => d.range === 'Operations!A1');
        const header = operations.values[0];
        expect(header).toHaveLength(21);
        expect(header).not.toContain('latitude');
        expect(header.filter(h => h === 'created_at')).toHaveLength(1);
        // One of the two is taken by the column added since.
        expect(header.slice(-2)).toEqual(['from_notification', '']);
        expect(operations.values[2]).toEqual(Array(21).fill(''));
      });

      it('sends no clear and no blank rows into a spreadsheet created in this run', async () => {
        getPreference.mockResolvedValue(null);
        setPreference.mockResolvedValue(undefined);
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ spreadsheetId: 'new-sheet-id' }) }); // create
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // its metadata

        await exportToSheets('access-token', mockBackup);

        expect(callsTo('values:batchClear')).toHaveLength(0);
        const { data } = JSON.parse(callsTo('values:batchUpdate')[0][1].body);
        expect(data.find(d => d.range === 'Accounts!A1').values).toHaveLength(2);
        expect(mockFetch.mock.calls.some(([, o]) => (o?.body || '').includes('updateSheetProperties'))).toBe(false);
      });

      it('sends no clear and no blank rows into a tab this run adds', async () => {
        getPreference.mockResolvedValue('sheet-id');
        // An older spreadsheet, before the groups tab existed.
        const older = { sheets: mockMetadata.sheets.filter(s => s.properties.title !== 'Budget Line Groups') };
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => older }); // getSheetsByTitle
        mockFetch.mockResolvedValueOnce({ // addSheets
          ok: true,
          json: async () => ({
            replies: [{ addSheet: { properties: { title: 'Budget Line Groups', sheetId: 9, gridProperties: grid } } }],
          }),
        });

        await exportToSheets('access-token', mockBackup);

        const { data } = JSON.parse(callsTo('values:batchUpdate')[0][1].body);
        expect(data.find(d => d.range === 'Budget Line Groups!A1').values).toHaveLength(1);
        expect(callsTo('values:batchClear')).toHaveLength(0);
        const trim = JSON.parse(mockFetch.mock.calls
          .find(([, o]) => (o?.body || '').includes('updateSheetProperties'))[1].body);
        const trimmedIds = trim.requests.map(r => r.updateSheetProperties.properties.sheetId);
        expect(trimmedIds).not.toContain(9);
        expect(trimmedIds).toContain(0);
      });

      it('does not fail an export whose data landed when the tidy-up after it fails', async () => {
        // The data and the blank rows are in; a transient failure of the call
        // after them is no reason to report the export as failed.
        getPreference.mockResolvedValue('sheet-id');
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // writeSheets
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) }); // applyFilters
        mockFetch.mockResolvedValue({
          ok: false, status: 503, json: async () => ({ error: { message: 'Service unavailable' } }),
        });
        jest.spyOn(console, 'warn').mockImplementation(() => {});

        const url = await exportToSheets('access-token', mockBackup);

        expect(url).toBe('https://docs.google.com/spreadsheets/d/sheet-id');
        expect(console.warn).toHaveBeenCalledWith(
          expect.stringContaining('Could not trim'), 503, 'Service unavailable',
        );
        console.warn.mockRestore();
      });

      it('never trims a tab below its frozen rows and columns', async () => {
        getPreference.mockResolvedValue('sheet-id');
        const frozen = {
          sheets: mockMetadata.sheets.map(sheet => (sheet.properties.title === 'Balance History'
            ? { properties: { ...sheet.properties, gridProperties: { ...grid, frozenRowCount: 1, frozenColumnCount: 5 } } }
            : sheet)),
        };
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => frozen }); // getSheetsByTitle

        await exportToSheets('access-token', mockBackup);

        const trim = JSON.parse(mockFetch.mock.calls
          .find(([, o]) => (o?.body || '').includes('updateSheetProperties'))[1].body);
        const history = trim.requests.find(r => r.updateSheetProperties.properties.sheetId === 4);
        // A header only and 4 columns, but row 1 and columns A–E are frozen.
        expect(history.updateSheetProperties.properties.gridProperties).toEqual({ rowCount: 2, columnCount: 6 });
      });

      it('writes an empty string where a value is missing, so no old value shows through', async () => {
        getPreference.mockResolvedValue('sheet-id');
        mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => mockMetadata }); // getSheetsByTitle
        const backup = { data: { ...mockBackup.data, accounts: [{ id: 1, name: 'Cash', currency: 'USD' }] } };

        await exportToSheets('access-token', backup);

        const { data } = JSON.parse(callsTo('values:batchUpdate')[0][1].body);
        const accounts = data.find(d => d.range === 'Accounts!A1');
        // `balance` was undefined — serialised as null, which the API skips.
        expect(accounts.values[1][2]).toBe('');
        expect(accounts.values[1]).not.toContain(null);
      });
    });
  });

  describe('importFromSheets', () => {
    const { getPreference } = require('../../app/services/PreferencesDB');

    const makeBatchGetResponse = (overrides = {}) => ({
      valueRanges: [
        {
          range: 'Accounts!A1:G3',
          values: [
            ['id', 'name', 'balance', 'currency', 'display_order', 'hidden', 'monthly_target'],
            ['1', 'Checking', '500', 'USD', '0', '0', ''],
            ['2', 'Savings', '1000', 'USD', '1', '0', '200'],
          ],
        },
        {
          range: 'Operations!A1:O3',
          values: [
            ['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description', 'account_id', 'category_id', 'to_account_id', 'exchange_rate', 'destination_amount', 'destination_currency'],
            ['10', '2024-01-15', 'expense', '50', 'USD', 'Food', 'Checking', '', 'Lunch', '1', 'cat-1', '', '', '', ''],
            ['11', '2024-01-16', 'transfer', '100', 'USD', '', 'Checking', 'Savings', '', '1', '', '2', '', '', ''],
          ],
        },
        {
          range: 'Categories!A1:I2',
          values: [
            ['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'],
            ['cat-1', 'Food', 'entry', 'expense', 'fast-food', '', '#ff0000', '0'],
          ],
        },
        {
          range: 'Budgets!A1:J1',
          values: [
            ['id', 'category', 'amount', 'currency', 'period_type', 'start_date', 'end_date', 'is_recurring', 'rollover_enabled', 'category_id'],
          ],
        },
        {
          range: 'Planned Operations!A1:L1',
          values: [
            ['id', 'name', 'type', 'amount', 'account', 'category', 'to_account', 'description', 'is_recurring', 'account_id', 'category_id', 'to_account_id'],
          ],
        },
        {
          range: 'Balance History!A1:D2',
          values: [
            ['account', 'date', 'balance', 'account_id'],
            ['Checking', '2024-01-15', '500', '1'],
          ],
        },
        ...(overrides.extraRanges || []),
      ],
      ...overrides,
    });

    beforeEach(() => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => makeBatchGetResponse(),
      });
    });

    it('throws no_spreadsheet_configured when no spreadsheet ID saved', async () => {
      getPreference.mockResolvedValue(null);
      await expect(importFromSheets('token')).rejects.toThrow('no_spreadsheet_configured');
    });

    it('throws spreadsheet_not_found on 404', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ error: { message: 'Spreadsheet not found.' } }),
      });
      await expect(importFromSheets('token')).rejects.toThrow('spreadsheet_not_found');
    });

    it('signs out and throws refresh_failed on 401', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: { message: 'Unauthorized' } }),
      });
      await expect(importFromSheets('token')).rejects.toThrow('refresh_failed');
      expect(GoogleSignin.signOut).toHaveBeenCalled();
    });

    it('throws when the DB read for app_metadata fails (#760)', async () => {
      const { queryAll } = require('../../app/services/db');
      queryAll.mockRejectedValueOnce(new Error('database is locked'));
      await expect(importFromSheets('token')).rejects.toThrow('database is locked');
    });

    it('returns a valid backup object on success', async () => {
      const backup = await importFromSheets('token');
      expect(backup.version).toBe(1);
      expect(backup.data.accounts).toHaveLength(2);
      expect(backup.data.categories).toHaveLength(1);
      expect(backup.data.operations).toHaveLength(2);
      expect(backup.data.balance_history).toHaveLength(1);
      expect(backup.data.app_metadata).toEqual([]);
    });

    it('resolves account FK by account_id column (ID-first)', async () => {
      const backup = await importFromSheets('token');
      // Operation row has account_id='1', which maps to account id '1'
      expect(backup.data.operations[0].account_id).toBe('1');
    });

    it('resolves account FK by name when account_id column is absent', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            {
              range: 'Accounts!A1:D2',
              values: [
                ['id', 'name', 'balance', 'currency'],
                ['1', 'Checking', '500', 'USD'],
              ],
            },
            {
              range: 'Operations!A1:I2',
              values: [
                ['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description'],
                ['10', '2024-01-15', 'expense', '50', 'USD', '', 'Checking', '', ''],
              ],
            },
            { range: 'Categories!A1:A1', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow']] },
            { range: 'Budgets!A1:A1', values: [['id']] },
            { range: 'Planned Operations!A1:A1', values: [['id']] },
            { range: 'Balance History!A1:A1', values: [['account', 'date', 'balance']] },
          ],
        }),
      });
      const backup = await importFromSheets('token');
      expect(backup.data.operations[0].account_id).toBe('1');
    });

    it('sets FK to null when neither ID nor name resolves', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D1', values: [['id', 'name', 'balance', 'currency']] },
            {
              range: 'Operations!A1:I2',
              values: [
                ['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description'],
                ['10', '2024-01-15', 'expense', '50', 'USD', '', 'UnknownAccount', '', ''],
              ],
            },
            { range: 'Categories!A1:A1', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow']] },
            { range: 'Budgets!A1:A1', values: [['id']] },
            { range: 'Planned Operations!A1:A1', values: [['id']] },
            { range: 'Balance History!A1:A1', values: [['account', 'date', 'balance']] },
          ],
        }),
      });
      const backup = await importFromSheets('token');
      expect(backup.data.operations[0].account_id).toBeNull();
    });

    it('treats missing sheet tab as empty array', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Checking', '500', 'USD']] },
            // Operations tab entirely missing from response
            { range: 'Categories!A1:A1', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow']] },
            { range: 'Budgets!A1:A1', values: [['id']] },
            { range: 'Planned Operations!A1:A1', values: [['id']] },
            { range: 'Balance History!A1:A1', values: [['account', 'date', 'balance', 'account_id']] },
          ],
        }),
      });
      const backup = await importFromSheets('token');
      expect(backup.data.operations).toEqual([]);
    });

    it('calls onProgress with connect and parse steps', async () => {
      const onProgress = jest.fn();
      await importFromSheets('token', onProgress);
      expect(onProgress).toHaveBeenCalledWith({ step: 'connect', status: 'in_progress' });
      expect(onProgress).toHaveBeenCalledWith({ step: 'connect', status: 'completed' });
      expect(onProgress).toHaveBeenCalledWith({ step: 'parse', status: 'in_progress' });
      expect(onProgress).toHaveBeenCalledWith({ step: 'parse', status: 'completed' });
    });

    it('maps category fields correctly', async () => {
      const backup = await importFromSheets('token');
      const cat = backup.data.categories[0];
      expect(cat.id).toBe('cat-1');
      expect(cat.color).toBe('#ff0000');
      expect(cat.is_shadow).toBe(0);
    });

    it('maps balance_history account_id by ID column', async () => {
      const backup = await importFromSheets('token');
      expect(backup.data.balance_history[0].account_id).toBe('1');
    });
  });

  describe('Budget plans (Budgets v2, issue #1398)', () => {
    const { getPreference } = require('../../app/services/PreferencesDB');
    const NON_ASCII_COMMENT = 'Отложить на 日本 — €100';

    const mockBackup = {
      data: {
        accounts: [{ id: 1, name: 'Savings', balance: '0', currency: 'USD' }],
        categories: [{ id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense', icon: 'food' }],
        operations: [],
        budgets: [],
        planned_operations: [],
        balance_history: [],
        budget_plans: [
          { id: 'plan-1', month: '2026-07', currency: 'USD', expected_income: '3000.00' },
        ],
        budget_plan_lines: [
          { id: 'line-cat', plan_id: 'plan-1', label: 'Groceries', amount: '400', comment: NON_ASCII_COMMENT, category_id: 'cat-1', to_account_id: null, sort_order: 0, is_recurring: 0, currency: null },
          { id: 'line-xfer', plan_id: 'plan-1', label: 'To savings', amount: '500', comment: null, category_id: null, to_account_id: 1, sort_order: 1, is_recurring: 0, currency: null },
          { id: 'line-rec', plan_id: null, label: 'Rent', amount: '65000', comment: null, category_id: 'cat-1', to_account_id: null, sort_order: 0, is_recurring: 1, currency: 'USD' },
        ],
      },
    };

    it('builds a Budget Plans sheet with header and rows', () => {
      const sheets = buildSheetsData(mockBackup);
      const plans = sheets.find(s => s.range === 'Budget Plans!A1');
      expect(plans.values[0]).toEqual(['id', 'month', 'currency', 'expected_income']);
      expect(plans.values[1]).toEqual(['plan-1', '2026-07', 'USD', '3000.00']);
    });

    it('builds a Budget Plan Lines sheet resolving category/account names, preserving IDs and comment', () => {
      const sheets = buildSheetsData(mockBackup);
      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      const header = lines.values[0];
      expect(header).toEqual(['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'group', 'group_id', 'spending_accounts', 'spending_account_ids', 'effective_from', 'effective_to', 'tracked_labels']);

      const catRow = lines.values.find(r => r[0] === 'line-cat');
      expect(catRow[header.indexOf('category')]).toBe('Food');
      expect(catRow[header.indexOf('category_id')]).toBe('cat-1');
      expect(catRow[header.indexOf('comment')]).toBe(NON_ASCII_COMMENT);
      expect(catRow[header.indexOf('account')]).toBe('');
      expect(catRow[header.indexOf('is_recurring')]).toBe(0);
      expect(catRow[header.indexOf('currency')]).toBe('');

      const xferRow = lines.values.find(r => r[0] === 'line-xfer');
      expect(xferRow[header.indexOf('account')]).toBe('Savings');
      expect(xferRow[header.indexOf('to_account_id')]).toBe(1);
      expect(xferRow[header.indexOf('category')]).toBe('');

      // Recurring (global template) line: no plan_id, carries its own currency.
      const recRow = lines.values.find(r => r[0] === 'line-rec');
      expect(recRow[header.indexOf('plan_id')]).toBe('');
      expect(recRow[header.indexOf('is_recurring')]).toBe(1);
      expect(recRow[header.indexOf('currency')]).toBe('USD');

      // No junction in this backup (pre-0021 shape), so the set falls back to
      // the line's own category and the roll-up flag reads as on.
      expect(catRow[header.indexOf('category_ids')]).toBe('cat-1');
      expect(catRow[header.indexOf('categories')]).toBe('Food');
      expect(catRow[header.indexOf('include_children')]).toBe(1);
      expect(xferRow[header.indexOf('category_ids')]).toBe('');
    });

    // Migration 0021: the sheet carries the whole set, semicolon-joined.
    it('writes every category of a multi-category line into the sheet', () => {
      const backup = {
        ...mockBackup,
        data: {
          ...mockBackup.data,
          categories: [
            { id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense' },
            { id: 'cat-2', name: 'Cafes', type: 'entry', category_type: 'expense' },
          ],
          budget_plan_line_categories: [
            { line_id: 'line-cat', category_id: 'cat-1' },
            { line_id: 'line-cat', category_id: 'cat-2' },
          ],
          budget_plan_lines: [
            { ...mockBackup.data.budget_plan_lines[0], include_children: 0 },
          ],
        },
      };
      const sheets = buildSheetsData(backup);
      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      const header = lines.values[0];
      const row = lines.values.find(r => r[0] === 'line-cat');
      expect(row[header.indexOf('category_ids')]).toBe('cat-1;cat-2');
      expect(row[header.indexOf('categories')]).toBe('Food;Cafes');
      expect(row[header.indexOf('include_children')]).toBe(0);
      // The single-category columns still name the primary one.
      expect(row[header.indexOf('category_id')]).toBe('cat-1');
    });

    // Migration 0024: the source-account filter travels as names + IDs, the same
    // two-column shape the categories use.
    it('writes a line\'s spending-account filter into the sheet', () => {
      const backup = {
        ...mockBackup,
        data: {
          ...mockBackup.data,
          accounts: [
            { id: 1, name: 'Savings', balance: '0', currency: 'USD' },
            { id: 2, name: 'Cash', balance: '0', currency: 'USD' },
          ],
          budget_plan_line_accounts: [
            { line_id: 'line-cat', account_id: 1 },
            { line_id: 'line-cat', account_id: 2 },
          ],
        },
      };
      const sheets = buildSheetsData(backup);
      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      const header = lines.values[0];
      const row = lines.values.find(r => r[0] === 'line-cat');
      expect(row[header.indexOf('spending_account_ids')]).toBe('1;2');
      expect(row[header.indexOf('spending_accounts')]).toBe('Savings;Cash');
      // A line with no filter exports blank cells — "any account".
      const xfer = lines.values.find(r => r[0] === 'line-xfer');
      expect(xfer[header.indexOf('spending_account_ids')]).toBe('');
      expect(xfer[header.indexOf('spending_accounts')]).toBe('');
    });

    it('reads a spending-account filter back from IDs or from the names column', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            {
              range: 'Accounts!A1:D3',
              values: [
                ['id', 'name', 'balance', 'currency'],
                ['1', 'Savings', '0', 'USD'],
                ['2', 'Cash', '0', 'USD'],
              ],
            },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0']] },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:W4',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'group', 'group_id', 'spending_accounts', 'spending_account_ids'],
                ['line-ids', 'plan-1', 'Card food', '400', '', 'Food', '', 'cat-1', '', '0', '0', '', '', '', '', '', '', '', '', '', '', '', '1;2'],
                // Hand-edited row: names typed into the readable column, no IDs.
                ['line-names', 'plan-1', 'Card only', '300', '', '', '', '', '', '1', '0', '', '', '', '', '', '', '', '', '', '', 'Cash', ''],
                // No filter at all — every account counts.
                ['line-none', 'plan-1', 'Anything', '200', '', 'Food', '', 'cat-1', '', '2', '0', '', '', '', '', '', '', '', '', '', '', '', ''],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_accounts).toEqual([
        { line_id: 'line-ids', account_id: '1' },
        { line_id: 'line-ids', account_id: '2' },
        { line_id: 'line-names', account_id: '2' },
      ]);
    });

    // Migration 0028: the income line's label filter — one column, written with
    // the label delimiter rather than the semicolon the two-column references use.
    it('round-trips a label filter, including a label containing a semicolon', () => {
      const backup = {
        ...mockBackup,
        data: {
          ...mockBackup.data,
          budget_plan_line_labels: [
            { line_id: 'line-cat', label: 'Аванс' },
            { line_id: 'line-cat', label: 'Bonus; Q3' },
          ],
        },
      };
      const sheets = buildSheetsData(backup);
      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      const header = lines.values[0];
      const row = lines.values.find(r => r[0] === 'line-cat');
      expect(row[header.indexOf('tracked_labels')]).toBe('Аванс | Bonus; Q3');
      // A line with no filter exports a blank cell — "not tracked by label".
      const xfer = lines.values.find(r => r[0] === 'line-xfer');
      expect(xfer[header.indexOf('tracked_labels')]).toBe('');
    });

    it('reads a label filter back, splitting on the delimiter and not on semicolons', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['inc-1', 'Salary', 'entry', 'income', 'cash', '', '', '0']] },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:Z3',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'group', 'group_id', 'spending_accounts', 'spending_account_ids', 'effective_from', 'effective_to', 'tracked_labels'],
                ['line-adv', 'plan-1', 'Advance', '220000', '', '', '', '', '', '0', '0', '', 'income', '', '', '', '', '', '', '', '', '', '', '', '', 'Аванс | Bonus; Q3'],
                ['line-plain', 'plan-1', 'Salary', '240000', '', '', '', '', '', '1', '0', '', 'income', '', '', '', '', '', '', '', '', '', '', '', '', ''],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_labels).toEqual([
        { line_id: 'line-adv', label: 'Аванс' },
        { line_id: 'line-adv', label: 'Bonus; Q3' },
      ]);
    });

    it('yields no label filters for a pre-0028 spreadsheet', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0']] },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:L2',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency'],
                ['line-cat', 'plan-1', 'Groceries', '400', '', 'Food', '', 'cat-1', '', '0', '0', ''],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_labels).toEqual([]);
    });

    it('yields no spending-account filters for a pre-0024 spreadsheet', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0']] },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:L2',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency'],
                ['line-cat', 'plan-1', 'Groceries', '400', '', 'Food', '', 'cat-1', '', '0', '0', ''],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      // No fallback exists, and none should: a pre-0024 line counted spending
      // from any account, which is an empty filter.
      expect(backup.data.budget_plan_line_accounts).toEqual([]);
    });

    it('tolerates a backup that lacks budget plan data (empty sheets)', () => {
      const legacy = { data: { ...mockBackup.data, budget_plans: undefined, budget_plan_lines: undefined } };
      const sheets = buildSheetsData(legacy);
      const plans = sheets.find(s => s.range === 'Budget Plans!A1');
      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      expect(plans.values).toHaveLength(1); // header only
      expect(lines.values).toHaveLength(1); // header only
    });

    it('creates spreadsheet with Budget Plans and Budget Plan Lines tabs', async () => {
      const { setPreference } = require('../../app/services/PreferencesDB');
      getPreference.mockResolvedValue(null);
      setPreference.mockResolvedValue(undefined);
      mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ spreadsheetId: 'sid' }) }); // create
      mockFetch.mockResolvedValue({ ok: true, json: async () => ({ sheets: [] }) });

      await exportToSheets('token', mockBackup);

      const createBody = JSON.parse(mockFetch.mock.calls[0][1].body);
      const titles = createBody.sheets.map(s => s.properties.title);
      expect(titles).toContain('Budget Plans');
      expect(titles).toContain('Budget Plan Lines');
    });

    it('imports budget plans and lines from sheets, resolving FKs', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Operations!A1:A1', values: [['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description']] },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0']] },
            { range: 'Budgets!A1:A1', values: [['id']] },
            { range: 'Planned Operations!A1:A1', values: [['id']] },
            { range: 'Balance History!A1:A1', values: [['account', 'date', 'balance', 'account_id']] },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:J4',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency'],
                ['line-cat', 'plan-1', 'Groceries', '400', NON_ASCII_COMMENT, 'Food', '', 'cat-1', '', '0', '0', ''],
                ['line-xfer', 'plan-1', 'To savings', '500', '', '', 'Savings', '', '1', '1', '0', ''],
                ['line-rec', '', 'Rent', '65000', '', 'Food', '', 'cat-1', '', '0', '1', 'USD'],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plans).toHaveLength(1);
      expect(backup.data.budget_plans[0]).toMatchObject({ id: 'plan-1', month: '2026-07', currency: 'USD', expected_income: '3000.00' });

      expect(backup.data.budget_plan_lines).toHaveLength(3);
      const cat = backup.data.budget_plan_lines.find(l => l.id === 'line-cat');
      expect(cat.category_id).toBe('cat-1');
      expect(cat.to_account_id).toBeNull();
      expect(cat.comment).toBe(NON_ASCII_COMMENT);
      expect(cat.sort_order).toBe(0);
      expect(cat.is_recurring).toBe(0);
      expect(cat.currency).toBeNull();

      const xfer = backup.data.budget_plan_lines.find(l => l.id === 'line-xfer');
      expect(xfer.to_account_id).toBe('1'); // resolved by ID column
      expect(xfer.category_id).toBeNull();
      expect(xfer.sort_order).toBe(1);

      // Recurring (global template) line: plan_id forced to null regardless of
      // the sheet's own column, carries its own currency.
      const rec = backup.data.budget_plan_lines.find(l => l.id === 'line-rec');
      expect(rec.plan_id).toBeNull();
      expect(rec.is_recurring).toBe(1);
      expect(rec.currency).toBe('USD');

      // A sheet with no category_ids column (this one) still yields one link per
      // category-tracking line, rebuilt from the single category it names.
      expect(backup.data.budget_plan_line_categories).toEqual([
        { line_id: 'line-cat', category_id: 'cat-1' },
        { line_id: 'line-rec', category_id: 'cat-1' },
      ]);
      // ...and include_children defaults to on for such a sheet.
      expect(cat.include_children).toBe(1);
    });

    // Migration 0021.
    it('reads a multi-category line from category_ids, or from the names column', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            {
              range: 'Categories!A1:B3',
              values: [
                ['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'],
                ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0'],
                ['cat-2', 'Cafes', 'entry', 'expense', 'cup', '', '', '0'],
              ],
            },
            { range: 'Budget Plans!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: 'Budget Plan Lines!A1:S3',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children'],
                ['line-ids', 'plan-1', 'Eating', '400', '', 'Food', '', 'cat-1', '', '0', '0', '', '', '', '', '', '', 'cat-1;cat-2', '0'],
                // Hand-edited row: names typed into `categories`, no IDs.
                ['line-names', 'plan-1', 'Eating too', '300', '', '', '', '', '', '1', '0', '', '', '', '', '', 'Food;Cafes', '', ''],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_categories).toEqual([
        { line_id: 'line-ids', category_id: 'cat-1' },
        { line_id: 'line-ids', category_id: 'cat-2' },
        { line_id: 'line-names', category_id: 'cat-1' },
        { line_id: 'line-names', category_id: 'cat-2' },
      ]);

      const byIds = backup.data.budget_plan_lines.find(l => l.id === 'line-ids');
      expect(byIds.include_children).toBe(0);
      // The primary column follows the head of the set, so the two can't disagree.
      const byNames = backup.data.budget_plan_lines.find(l => l.id === 'line-names');
      expect(byNames.category_id).toBe('cat-1');
      expect(byNames.include_children).toBe(1);
    });

    it('returns empty plan arrays when the sheets are missing (old spreadsheet)', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Categories!A1:A1', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow']] },
            // No Budget Plans / Budget Plan Lines tabs.
          ],
        }),
      });

      const backup = await importFromSheets('token');
      expect(backup.data.budget_plans).toEqual([]);
      expect(backup.data.budget_plan_lines).toEqual([]);
    });

    // The real API echoes a multi-word tab title quoted: a request for
    // `Balance History` comes back as `'Balance History'!A1:D2`. Every mock
    // above uses the unquoted form, which is how these four tabs imported as
    // empty in production and the restore cleared their tables.
    it('reads multi-word tabs from the quoted ranges the API actually returns', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Operations!A1:I1', values: [['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description']] },
            { range: 'Categories!A1:H2', values: [['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'], ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0']] },
            { range: 'Budgets!A1:A1', values: [['id']] },
            { range: '\'Balance History\'!A1:D2', values: [['account', 'date', 'balance', 'account_id'], ['Savings', '2026-07-01', '120.00', '1']] },
            { range: '\'Budget Plans\'!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '3000.00']] },
            {
              range: '\'Budget Plan Lines\'!A1:N2',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'group', 'group_id'],
                ['line-1', 'plan-1', 'Groceries', '400', '', 'Food', '', 'cat-1', '', '0', '0', '', 'Living', 'grp-1'],
              ],
            },
            { range: '\'Budget Line Groups\'!A1:E2', values: [['id', 'label', 'amount', 'currency', 'sort_order'], ['grp-1', 'Living', '', '', '0']] },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.balance_history).toEqual([
        expect.objectContaining({ account_id: '1', date: '2026-07-01', balance: '120.00' }),
      ]);
      expect(backup.data.budget_plans).toEqual([
        expect.objectContaining({ id: 'plan-1', month: '2026-07' }),
      ]);
      expect(backup.data.budget_plan_lines).toEqual([
        expect.objectContaining({ id: 'line-1', plan_id: 'plan-1', category_id: 'cat-1', group_id: 'grp-1' }),
      ]);
      expect(backup.data.budget_plan_line_groups).toEqual([
        expect.objectContaining({ id: 'grp-1', label: 'Living' }),
      ]);
    });

    // An export writes both the ID and the name column, and category names are
    // not unique. Merging the two columns let "Other" resolve to a different
    // "Other" and link it to the line as a second, unintended target.
    it('reads the ID column alone when it is filled, so duplicate names cannot add targets', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            {
              range: 'Accounts!A1:D3',
              values: [
                ['id', 'name', 'balance', 'currency'],
                ['1', 'Card', '0', 'USD'],
                ['2', 'Card', '0', 'EUR'],
              ],
            },
            {
              range: 'Categories!A1:H3',
              values: [
                ['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'],
                ['expense-food-other', 'Other', 'entry', 'expense', 'dots', '', '', '0'],
                ['expense-house-other', 'Other', 'entry', 'expense', 'dots', '', '', '0'],
              ],
            },
            { range: '\'Budget Plans\'!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '0']] },
            {
              range: '\'Budget Plan Lines\'!A1:U2',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'spending_accounts', 'spending_account_ids'],
                ['line-1', 'plan-1', '', '50', '', 'Other', '', 'expense-food-other', '', '0', '0', '', '', '', '', '', 'Other', 'expense-food-other', '1', 'Card', '1'],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_categories).toEqual([
        { line_id: 'line-1', category_id: 'expense-food-other' },
      ]);
      expect(backup.data.budget_plan_line_accounts).toEqual([
        { line_id: 'line-1', account_id: '1' },
      ]);
    });

    it('still adds a name typed beside the IDs by hand', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            {
              range: 'Accounts!A1:D3',
              values: [
                ['id', 'name', 'balance', 'currency'],
                ['1', 'Card', '0', 'USD'],
                ['2', 'Wallet', '0', 'USD'],
              ],
            },
            {
              range: 'Categories!A1:H3',
              values: [
                ['id', 'name', 'type', 'category_type', 'icon', 'parent_id', 'color', 'is_shadow'],
                ['cat-1', 'Food', 'entry', 'expense', 'food', '', '', '0'],
                ['cat-2', 'Cafes', 'entry', 'expense', 'cup', '', '', '0'],
              ],
            },
            { range: '\'Budget Plans\'!A1:D2', values: [['id', 'month', 'currency', 'expected_income'], ['plan-1', '2026-07', 'USD', '0']] },
            {
              range: '\'Budget Plan Lines\'!A1:U2',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'comment', 'category', 'account', 'category_id', 'to_account_id', 'sort_order', 'is_recurring', 'currency', 'kind', 'execution_account', 'account_id', 'last_executed_month', 'categories', 'category_ids', 'include_children', 'spending_accounts', 'spending_account_ids'],
                // Exported with Food / Card, then "Cafes" and "Wallet" typed into
                // the readable columns without touching the IDs.
                ['line-1', 'plan-1', '', '50', '', 'Food', '', 'cat-1', '', '0', '0', '', '', '', '', '', 'Food;Cafes', 'cat-1', '1', 'Card;Wallet', '1'],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_categories).toEqual([
        { line_id: 'line-1', category_id: 'cat-1' },
        { line_id: 'line-1', category_id: 'cat-2' },
      ]);
      expect(backup.data.budget_plan_line_accounts).toEqual([
        { line_id: 'line-1', account_id: '1' },
        { line_id: 'line-1', account_id: '2' },
      ]);
    });

    it('refuses a spreadsheet whose tabs exist but hold nothing, not even a header', async () => {
      // What an export leaves behind when it clears the tabs and then fails to
      // write them. Importing it would clear every table on restore.
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:Z1000' },
            { range: 'Operations!A1:Z1000' },
            { range: 'Categories!A1:Z1000' },
            { range: 'Budgets!A1:Z1000' },
            { range: '\'Balance History\'!A1:Z1000' },
          ],
        }),
      });

      await expect(importFromSheets('token')).rejects.toThrow('fetch_sheets_failed');
    });
  });

  describe('sheetTitleOfRange', () => {
    it('returns an unquoted title as is', () => {
      expect(sheetTitleOfRange('Accounts!A1:G3')).toBe('Accounts');
    });

    it('strips the quotes the API puts around a title with a space', () => {
      expect(sheetTitleOfRange('\'Budget Plan Lines\'!A1:U40')).toBe('Budget Plan Lines');
    });

    it('undoubles an apostrophe inside a quoted title', () => {
      expect(sheetTitleOfRange('\'Bob\'\'s tab\'!A1')).toBe('Bob\'s tab');
    });

    it('treats a bare title with no cell reference as the title', () => {
      expect(sheetTitleOfRange('Budgets')).toBe('Budgets');
      expect(sheetTitleOfRange(undefined)).toBe('');
    });
  });

  // Migration 0022: an envelope over several lines, exported on its own tab with
  // the line's membership carried as a name/ID pair like every other reference.
  describe('Budget line groups (migration 0022)', () => {
    const { getPreference } = require('../../app/services/PreferencesDB');

    const groupBackup = {
      data: {
        accounts: [{ id: 1, name: 'Savings', balance: '0', currency: 'USD' }],
        categories: [{ id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense' }],
        operations: [],
        budgets: [],
        planned_operations: [],
        balance_history: [],
        budget_plans: [{ id: 'plan-1', month: '2026-07', currency: 'USD', expected_income: '0' }],
        budget_plan_lines: [
          { id: 'line-a', plan_id: 'plan-1', label: 'Fuel', amount: '300', comment: null, category_id: 'cat-1', to_account_id: null, sort_order: 0, is_recurring: 0, currency: null, group_id: 'grp-1' },
          { id: 'line-b', plan_id: 'plan-1', label: 'Books', amount: '50', comment: null, category_id: 'cat-1', to_account_id: null, sort_order: 1, is_recurring: 0, currency: null, group_id: null },
        ],
        budget_plan_line_groups: [
          { id: 'grp-1', label: 'Car', amount: null, currency: null, sort_order: 0 },
          { id: 'grp-2', label: 'Holiday', amount: '1200', currency: 'EUR', sort_order: 1 },
        ],
      },
    };

    it('writes a Budget Line Groups sheet and the membership of each line', () => {
      const sheets = buildSheetsData(groupBackup);
      const groups = sheets.find(s => s.range === 'Budget Line Groups!A1');
      expect(groups.values[0]).toEqual(['id', 'label', 'amount', 'currency', 'sort_order']);
      // A derived group writes blanks, not zeros: its budget is its lines' sum.
      expect(groups.values[1]).toEqual(['grp-1', 'Car', '', '', 0]);
      expect(groups.values[2]).toEqual(['grp-2', 'Holiday', '1200', 'EUR', 1]);

      const lines = sheets.find(s => s.range === 'Budget Plan Lines!A1');
      const header = lines.values[0];
      const grouped = lines.values.find(r => r[0] === 'line-a');
      const loose = lines.values.find(r => r[0] === 'line-b');
      expect(grouped[header.indexOf('group')]).toBe('Car');
      expect(grouped[header.indexOf('group_id')]).toBe('grp-1');
      expect(loose[header.indexOf('group')]).toBe('');
    });

    it('reads groups back and resolves a line\'s group by ID or by name', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            { range: 'Accounts!A1:D2', values: [['id', 'name', 'balance', 'currency'], ['1', 'Savings', '0', 'USD']] },
            { range: 'Categories!A1:B2', values: [['id', 'name', 'type', 'category_type'], ['cat-1', 'Food', 'entry', 'expense']] },
            {
              range: 'Budget Plan Lines!A1:U3',
              values: [
                ['id', 'plan_id', 'label', 'amount', 'category_id', 'group', 'group_id'],
                ['line-a', 'plan-1', 'Fuel', '300', 'cat-1', '', 'grp-1'],
                // Someone editing by hand reaches for the name column, not the ID.
                ['line-b', 'plan-1', 'Parking', '120', 'cat-1', 'Car', ''],
                ['line-c', 'plan-1', 'Books', '50', 'cat-1', 'Nowhere', 'grp-missing'],
              ],
            },
            {
              range: 'Budget Line Groups!A1:E2',
              values: [
                ['id', 'label', 'amount', 'currency', 'sort_order'],
                ['grp-1', 'Car', '', '', '0'],
              ],
            },
          ],
        }),
      });

      const backup = await importFromSheets('token');

      expect(backup.data.budget_plan_line_groups).toEqual([
        expect.objectContaining({ id: 'grp-1', label: 'Car', amount: null, currency: null, sort_order: 0 }),
      ]);
      const byId = new Map(backup.data.budget_plan_lines.map(l => [l.id, l]));
      expect(byId.get('line-a').group_id).toBe('grp-1');
      expect(byId.get('line-b').group_id).toBe('grp-1');
      // A group the sheet doesn't list drops to null rather than dangling.
      expect(byId.get('line-c').group_id).toBeNull();
    });
  });

  // ── Regression: issue #1695 ───────────────────────────────────────────────
  // The export dropped columns the app depends on, so "Import from Google
  // Sheets" resurrected deleted accounts, re-included excluded operations in
  // the charts, lost pinned locations and re-stamped every created_at.
  describe('Sheets round trip preserves every column (#1695)', () => {
    const { getPreference } = require('../../app/services/PreferencesDB');

    const backup = {
      version: 1,
      timestamp: '2026-01-01T00:00:00.000Z',
      platform: 'native',
      data: {
        accounts: [
          {
            id: 1, name: 'Checking', balance: '500', currency: 'USD',
            display_order: 0, hidden: 0, monthly_target: null,
            card_mask: '1234', auto_txn_rounding: 100, auto_txn_rounding_mode: 'up',
            deleted_at: null, created_at: '2024-01-01T00:00:00.000Z',
          },
          {
            id: 2, name: 'Closed card', balance: '0', currency: 'USD',
            display_order: 1, hidden: 0, monthly_target: null,
            card_mask: null, auto_txn_rounding: null, auto_txn_rounding_mode: null,
            deleted_at: '2025-03-01T00:00:00.000Z', created_at: '2024-02-01T00:00:00.000Z',
          },
        ],
        categories: [
          {
            id: 'cat-1', name: 'Food', type: 'entry', category_type: 'expense',
            icon: 'food', parent_id: null, color: null, is_shadow: 0,
            created_at: '2024-01-01T00:00:00.000Z',
          },
        ],
        operations: [
          {
            id: 10, date: '2024-01-15', type: 'expense', amount: '50',
            source_currency: 'USD', category_id: 'cat-1', account_id: 1,
            to_account_id: null, description: 'Lunch',
            exchange_rate: null, destination_amount: null, destination_currency: null,
            original_balance: '450', exclude_from_avg: 1, exclude_from_charts: 1, from_notification: 1,
            latitude: 41.7151, longitude: 44.8271,
            created_at: '2024-01-15T09:00:00.000Z',
          },
          {
            id: 11, date: '2024-01-15', type: 'expense', amount: '5',
            source_currency: 'USD', category_id: 'cat-1', account_id: 1,
            to_account_id: null, description: 'Coffee',
            exchange_rate: null, destination_amount: null, destination_currency: null,
            original_balance: null, exclude_from_avg: 0, exclude_from_charts: 0, from_notification: 0,
            latitude: null, longitude: null,
            created_at: '2024-01-15T10:00:00.000Z',
          },
          {
            id: 12, date: '2024-01-15', type: 'expense', amount: '7',
            source_currency: 'USD', category_id: 'cat-1', account_id: 1,
            to_account_id: null, description: 'Usual shop',
            exchange_rate: null, destination_amount: null, destination_currency: null,
            original_balance: null, exclude_from_avg: 0, exclude_from_charts: 0, from_notification: 2,
            created_at: '2024-01-15T11:00:00.000Z',
          },
        ],
        budgets: [],
        balance_history: [],
        budget_plans: [],
        budget_plan_lines: [],
        budget_plan_line_categories: [],
        budget_plan_line_groups: [],
        budget_plan_line_accounts: [],
        budget_plan_line_labels: [],
      },
    };

    // Feed the exporter's own output straight back into the importer: whatever
    // the export does not write down is what the import cannot restore.
    const roundTrip = async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      // The Sheets API hands every cell back as TEXT, including the numbers the
      // export wrote — which is the whole reason the flags needed reading
      // numerically. Stringify so the round trip is the real one.
      const valueRanges = buildSheetsData(backup).map(sheet => ({
        ...sheet,
        values: sheet.values.map(row => row.map(cell => String(cell ?? ''))),
      }));
      mockFetch.mockResolvedValue({ ok: true, json: async () => ({ valueRanges }) });
      return importFromSheets('token');
    };

    it('keeps a soft-deleted account deleted and a live one live', async () => {
      const imported = await roundTrip();

      expect(imported.data.accounts[0]).toMatchObject({
        name: 'Checking',
        deleted_at: null,
        card_mask: '1234',
        auto_txn_rounding: 100,
        auto_txn_rounding_mode: 'up',
        created_at: '2024-01-01T00:00:00.000Z',
      });
      expect(imported.data.accounts[1]).toMatchObject({
        name: 'Closed card',
        deleted_at: '2025-03-01T00:00:00.000Z',
        card_mask: null,
        auto_txn_rounding: null,
        created_at: '2024-02-01T00:00:00.000Z',
      });
    });

    it('keeps the flags, original balance and created_at of operations', async () => {
      const imported = await roundTrip();

      expect(imported.data.operations[0]).toMatchObject({
        description: 'Lunch',
        exclude_from_avg: 1,
        exclude_from_charts: 1,
        from_notification: 1,
        original_balance: '450',
        created_at: '2024-01-15T09:00:00.000Z',
      });
      expect(imported.data.operations[1]).toMatchObject({
        description: 'Coffee',
        exclude_from_avg: 0,
        exclude_from_charts: 0,
        from_notification: 0,
        original_balance: null,
        // Same day as the first: created_at is the only thing that keeps their
        // order, and re-stamping it with `now` scrambled it.
        created_at: '2024-01-15T10:00:00.000Z',
      });
      // Not a flag: 1 is an operation the user confirmed, 2 one booked without them.
      expect(imported.data.operations[2]).toMatchObject({ description: 'Usual shop', from_notification: 2 });
    });

    it('drops the legacy location columns on the way out', async () => {
      const operationsSheet = buildSheetsData(backup).find(sheet => sheet.range === 'Operations!A1');
      expect(operationsSheet.values[0]).not.toContain('latitude');
      expect(operationsSheet.values.flat()).not.toContain(41.7151);

      const imported = await roundTrip();
      expect(imported.data.operations[0]).not.toHaveProperty('latitude');
    });

    it("keeps a category's created_at, which is what its colour is derived from", async () => {
      const imported = await roundTrip();

      expect(imported.data.categories[0]).toMatchObject({
        id: 'cat-1',
        created_at: '2024-01-01T00:00:00.000Z',
      });
    });

    it('still imports a spreadsheet written before these columns existed', async () => {
      getPreference.mockResolvedValue('sheet-id-123');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          valueRanges: [
            {
              range: 'Accounts!A1:G2',
              values: [
                ['id', 'name', 'balance', 'currency', 'display_order', 'hidden', 'monthly_target'],
                ['1', 'Checking', '500', 'USD', '0', '0', ''],
              ],
            },
            {
              range: 'Operations!A1:O2',
              values: [
                ['id', 'date', 'type', 'amount', 'currency', 'category', 'account', 'to_account', 'description', 'account_id', 'category_id', 'to_account_id', 'exchange_rate', 'destination_amount', 'destination_currency'],
                ['10', '2024-01-15', 'expense', '50', 'USD', '', 'Checking', '', 'Lunch', '1', '', '', '', '', ''],
              ],
            },
          ],
        }),
      });

      const imported = await importFromSheets('token');

      // Absent columns are "not stated", not empty strings — '' in deleted_at
      // would read as a deleted account.
      expect(imported.data.accounts[0]).toMatchObject({
        name: 'Checking',
        deleted_at: null,
        card_mask: null,
        auto_txn_rounding: null,
      });
      expect(imported.data.accounts[0].created_at).toBeTruthy();
      expect(imported.data.operations[0]).toMatchObject({
        description: 'Lunch',
        exclude_from_avg: 0,
        exclude_from_charts: 0,
        from_notification: 0,
        original_balance: null,
      });
    });
  });
});
