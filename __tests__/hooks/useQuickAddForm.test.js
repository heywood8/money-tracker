import { renderHook, act, waitFor } from '@testing-library/react-native';
import useQuickAddForm from '../../app/hooks/useQuickAddForm';
import { __resetTopCategoryStores } from '../../app/hooks/useTopCategoryIds';
import * as LastAccount from '../../app/services/LastAccount';
import * as Currency from '../../app/services/currency';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import * as PreferencesDB from '../../app/services/PreferencesDB';

// Mock OperationsDB
const mockGetCategoryUsage = jest.fn().mockResolvedValue([]);
const mockGetTopTransferTargets = jest.fn().mockResolvedValue([]);
jest.mock('../../app/services/OperationsDB', () => ({
  getRecentCategoryUsage: (...args) => mockGetCategoryUsage(...args),
  getTopTransferTargetAccounts: (...args) => mockGetTopTransferTargets(...args),
}));

// Mock dependencies
jest.mock('../../app/services/LastAccount', () => ({
  getLastAccessedAccount: jest.fn(),
}));

jest.mock('../../app/services/PreferencesDB', () => ({
  getDefaultAccountId: jest.fn(),
}));

jest.mock('../../app/services/currency', () => ({
  formatAmount: jest.fn((amount) => String(amount)),
  formatMoney: jest.fn((amount, currency) => `${{ USD: '$', EUR: '€' }[currency] ?? currency}${amount}`),
  fetchLiveExchangeRate: jest.fn().mockResolvedValue({ rate: '1.08', source: 'live' }),
  getExchangeRate: jest.fn().mockReturnValue('1.08'),
}));

jest.mock('../../assets/currencies.json', () => ({
  USD: { symbol: '$', name: 'US Dollar' },
  EUR: { symbol: '€', name: 'Euro' },
}));

// Mock category utils
jest.mock('../../app/utils/categoryUtils', () => ({
  getCategoryDisplayName: jest.fn((categoryId, categories, t) => {
    const category = categories.find(c => c.id === categoryId);
    return category ? category.name : null;
  }),
  getCategoryNames: jest.fn((categoryId, categories, t) => {
    const category = categories.find(c => c.id === categoryId);
    if (!category) return { categoryName: t('unknown_category'), parentName: null };
    return { categoryName: category.name, parentName: null };
  }),
}));

describe('useQuickAddForm', () => {
  const mockT = (key) => key;

  const mockAccounts = [
    { id: 'acc-1', name: 'Checking', currency: 'USD', balance: '1000' },
    { id: 'acc-2', name: 'Savings', currency: 'EUR', balance: '500' },
    { id: 'acc-3', name: 'Cash', currency: 'USD', balance: '200' },
  ];

  const mockCategories = [
    { id: 'cat-1', name: 'Food', categoryType: 'expense', isShadow: false },
    { id: 'cat-2', name: 'Salary', categoryType: 'income', isShadow: false },
    { id: 'cat-3', name: 'Transport', categoryType: 'expense', isShadow: false },
    { id: 'cat-4', name: 'Shadow Cat', categoryType: 'expense', isShadow: true },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    // The top-category history is loaded through a store shared by every
    // consumer (see useTopCategoryIds), which lives at module scope and so
    // outlives a test's render.
    __resetTopCategoryStores();
    Currency.formatAmount.mockImplementation((amount) => String(amount));
    Currency.fetchLiveExchangeRate.mockResolvedValue({ rate: '1.08', source: 'live' });
    Currency.getExchangeRate.mockReturnValue('1.08');
  });

  describe('Initialization', () => {
    it('should initialize with default values', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // `quickAddValues` carries the structural fields only — the ones the
      // Operations screen has to re-render for. The typed fields live in the
      // store, so a keystroke never reaches the screen.
      expect(result.current.quickAddValues).toMatchObject({
        type: 'expense',
        categoryId: '',
        toAccountId: '',
      });
      expect(result.current.quickAddValuesStore.getSnapshot()).toMatchObject({
        type: 'expense',
        amount: '',
        categoryId: '',
        description: '',
        toAccountId: '',
        exchangeRate: '',
        destinationAmount: '',
      });
    });

    it('should set operationCurrency to account currency on default account load', async () => {
      const singleAccount = [mockAccounts[0]]; // USD account

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.operationCurrency).toBe('USD');
      });
    });

    it('should set operationCurrency to last accessed account currency', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue('acc-2'); // EUR account

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.operationCurrency).toBe('EUR');
      });
    });

    it('should set default account if only one account exists', async () => {
      const singleAccount = [mockAccounts[0]];

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });

    it('should use last accessed account if available', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue('acc-2');

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-2');
      });
    });

    it('should use first account alphabetically if no last accessed', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });

    it('should fallback to first account if last accessed not in visible accounts', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue('non-existent');

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });
  });

  describe('default account selection — pinned default priority', () => {
    beforeEach(() => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);
    });

    it('should select pinned default account when it is set and visible', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue('acc-2');
      LastAccount.getLastAccessedAccount.mockResolvedValue('acc-1');

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-2');
      });
    });

    it('should fall back to last-accessed when pinned default is not in visible list', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue('non-existent');
      LastAccount.getLastAccessedAccount.mockResolvedValue('acc-2');

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-2');
      });
    });

    it('should fall back to first-by-id when neither default nor last-accessed is valid', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });

    it('should prioritize pinned default over last-accessed even if both exist', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue('acc-3');
      LastAccount.getLastAccessedAccount.mockResolvedValue('acc-2');

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-3');
      });
    });
  });

  describe('getAccountName', () => {
    it('should return account name for valid account ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const name = result.current.getAccountName('acc-1');
      expect(name).toBe('Checking');
    });

    // A neutral dash, not the word "Unknown": the accounts arrive asynchronously,
    // so this fallback is what the form shows while they are still loading, and
    // an untranslated English word there reads as a data error rather than as a
    // value that has not landed yet.
    it('should return a neutral placeholder for an invalid account ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const name = result.current.getAccountName('non-existent');
      expect(name).toBe('—');
    });
  });

  describe('getAccountBalance', () => {
    it('should return formatted balance with currency symbol', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const balance = result.current.getAccountBalance('acc-1');
      expect(balance).toBe('$1000');
    });

    it('should return empty string for invalid account ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const balance = result.current.getAccountBalance('non-existent');
      expect(balance).toBe('');
    });

    it('should use EUR symbol for EUR account', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const balance = result.current.getAccountBalance('acc-2');
      expect(balance).toBe('€500');
    });
  });

  describe('getCategoryInfo', () => {
    it('should return category name and icon for valid category', async () => {
      const categoriesWithIcon = [
        { id: 'cat-1', name: 'Food', icon: 'food-icon', categoryType: 'expense', isShadow: false },
      ];

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithIcon, mockT),
      );

      const info = result.current.getCategoryInfo('cat-1');
      expect(info).toEqual({
        name: 'Food',
        icon: 'food-icon',
        parentName: null,
      });
    });

    it('should return unknown category for invalid category ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const info = result.current.getCategoryInfo('non-existent');
      expect(info).toEqual({
        name: 'unknown_category',
        icon: 'help-circle',
        parentName: null,
      });
    });

    it('should use default icon if category has no icon', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const info = result.current.getCategoryInfo('cat-1');
      expect(info.icon).toBe('help-circle');
    });
  });

  describe('getCategoryName', () => {
    it('should return category display name for valid category', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const name = result.current.getCategoryName('cat-1');
      expect(name).toBe('Food');
    });

    it('should return "select_category" for empty category ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const name = result.current.getCategoryName('');
      expect(name).toBe('select_category');
    });

    it('should return "select_category" for null category ID', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const name = result.current.getCategoryName(null);
      expect(name).toBe('select_category');
    });
  });

  describe('filteredCategories', () => {
    it('should filter categories by expense type', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const filtered = result.current.filteredCategories;
      expect(filtered).toHaveLength(2);
      expect(filtered).toContainEqual(mockCategories[0]); // Food
      expect(filtered).toContainEqual(mockCategories[2]); // Transport
    });

    it('should filter categories by income type', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      const filtered = result.current.filteredCategories;
      expect(filtered).toHaveLength(1);
      expect(filtered).toContainEqual(mockCategories[1]); // Salary
    });

    it('should exclude shadow categories from filtered list', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      const filtered = result.current.filteredCategories;
      const shadowCat = filtered.find(cat => cat.isShadow);
      expect(shadowCat).toBeUndefined();
    });

    it('should return empty array for transfer type', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer' }));
      });

      const filtered = result.current.filteredCategories;
      expect(filtered).toHaveLength(0);
    });
  });

  describe('topCategoriesForType', () => {
    const categoriesWithLeaves = [
      { id: 'cat-e1', name: 'Food', type: 'entry', categoryType: 'expense', isShadow: false },
      { id: 'cat-e2', name: 'Transport', type: 'entry', categoryType: 'expense', isShadow: false },
      { id: 'cat-e3', name: 'Entertainment', type: 'entry', categoryType: 'expense', isShadow: false },
      { id: 'cat-e4', name: 'Shopping', type: 'entry', categoryType: 'expense', isShadow: false },
      { id: 'cat-i1', name: 'Salary', type: 'entry', categoryType: 'income', isShadow: false },
      { id: 'cat-i2', name: 'Freelance', type: 'entry', categoryType: 'income', isShadow: false },
      { id: 'cat-i3', name: 'Dividends', type: 'entry', categoryType: 'income', isShadow: false },
      { id: 'cat-i4', name: 'Gifts', type: 'entry', categoryType: 'income', isShadow: false },
      { id: 'cat-shadow', name: 'Shadow', type: 'entry', categoryType: 'income', isShadow: true },
      { id: 'cat-folder', name: 'Folder', type: 'folder', categoryType: 'income', isShadow: false },
    ];

    it('should use history-based categories when available', async () => {
      mockGetCategoryUsage.mockResolvedValue([
        { accountId: 'acc-1', categoryId: 'cat-e2', type: 'expense', count: 10 },
        { accountId: 'acc-1', categoryId: 'cat-e4', type: 'expense', count: 5 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await waitFor(() => {
        // history: cat-e2, cat-e4 (2). fillers: cat-e1, cat-e3 (2 remaining). total: 4
        expect(result.current.topCategoriesForType).toHaveLength(4);
        expect(result.current.topCategoriesForType[0].id).toBe('cat-e2');
        expect(result.current.topCategoriesForType[1].id).toBe('cat-e4');
        // Filled from remaining leaf categories by id order
        expect(result.current.topCategoriesForType[2].id).toBe('cat-e1');
        expect(result.current.topCategoriesForType[3].id).toBe('cat-e3');
      });
    });

    it('should fall back to up to 7 leaf categories when no history for expense', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await waitFor(() => {
        // 4 expense leaf categories available, all returned (< 7 limit)
        expect(result.current.topCategoriesForType).toHaveLength(4);
        expect(result.current.topCategoriesForType[0].id).toBe('cat-e1');
        expect(result.current.topCategoriesForType[1].id).toBe('cat-e2');
        expect(result.current.topCategoriesForType[2].id).toBe('cat-e3');
        expect(result.current.topCategoriesForType[3].id).toBe('cat-e4');
      });
    });

    it('should fall back to up to 7 leaf categories when no history for income', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      // 4 income leaf categories available (cat-i1..i4), all returned (< 7 limit)
      expect(result.current.topCategoriesForType).toHaveLength(4);
      expect(result.current.topCategoriesForType[0].id).toBe('cat-i1');
      expect(result.current.topCategoriesForType[1].id).toBe('cat-i2');
      expect(result.current.topCategoriesForType[2].id).toBe('cat-i3');
      expect(result.current.topCategoriesForType[3].id).toBe('cat-i4');
    });

    it('should exclude shadow and folder categories from fallback', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      const ids = result.current.topCategoriesForType.map(c => c.id);
      expect(ids).not.toContain('cat-shadow');
      expect(ids).not.toContain('cat-folder');
    });

    it('should exclude folder categories from history-based results', async () => {
      mockGetCategoryUsage.mockResolvedValue([
        { accountId: 'acc-1', categoryId: 'cat-folder', type: 'income', count: 20 },
        { accountId: 'acc-1', categoryId: 'cat-i1', type: 'income', count: 10 },
        { accountId: 'acc-1', categoryId: 'cat-i2', type: 'income', count: 5 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      const ids = result.current.topCategoriesForType.map(c => c.id);
      expect(ids).not.toContain('cat-folder');
      // history: cat-i1, cat-i2 (2). fillers: cat-i3, cat-i4 (2 remaining). total: 4
      expect(result.current.topCategoriesForType).toHaveLength(4);
      expect(result.current.topCategoriesForType[0].id).toBe('cat-i1');
      expect(result.current.topCategoriesForType[1].id).toBe('cat-i2');
    });

    it('should return empty array for transfer type even with fallback categories available', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer' }));
      });

      expect(result.current.topCategoriesForType).toEqual([]);
    });

    it('should prefer history over fallback when history has entries for current type', async () => {
      // History has income categories but not expense
      mockGetCategoryUsage.mockResolvedValue([
        { accountId: 'acc-1', categoryId: 'cat-i3', type: 'income', count: 8 },
        { accountId: 'acc-1', categoryId: 'cat-i1', type: 'income', count: 3 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
      );

      // Expense should use fallback (no expense history)
      await waitFor(() => {
        expect(result.current.topCategoriesForType[0].id).toBe('cat-e1');
      });

      // Switch to income — should use history
      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      // history: cat-i3, cat-i1 (2). fillers: cat-i2, cat-i4 (2 remaining). total: 4
      expect(result.current.topCategoriesForType).toHaveLength(4);
      expect(result.current.topCategoriesForType[0].id).toBe('cat-i3');
      expect(result.current.topCategoriesForType[1].id).toBe('cat-i1');
      // Filled from remaining leaf categories by id order
      expect(result.current.topCategoriesForType[2].id).toBe('cat-i2');
      expect(result.current.topCategoriesForType[3].id).toBe('cat-i4');
    });
    describe('Account-aware suggestions', () => {
      beforeEach(() => {
        PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
        LastAccount.getLastAccessedAccount.mockResolvedValue(null);
        mockGetCategoryUsage.mockResolvedValue([
          { accountId: 'acc-1', categoryId: 'cat-e1', type: 'expense', count: 10 },
          { accountId: 'acc-1', categoryId: 'cat-e2', type: 'expense', count: 5 },
          { accountId: 'acc-2', categoryId: 'cat-e3', type: 'expense', count: 2 },
          { accountId: 'acc-2', categoryId: 'cat-i2', type: 'income', count: 1 },
          { accountId: 'acc-1', categoryId: 'cat-i1', type: 'income', count: 7 },
        ]);
      });

      // clearAllMocks keeps implementations, so put back what later suites expect.
      afterEach(() => {
        mockGetCategoryUsage.mockResolvedValue([]);
      });

      it('ranks what was booked from the selected account first', async () => {
        const { result } = await renderHook(() =>
          useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
        );
        await waitFor(() => expect(result.current.quickAddValues.accountId).toBe('acc-1'));

        await act(async () => {
          result.current.setQuickAddValues(prev => ({ ...prev, accountId: 'acc-2' }));
        });

        // acc-2's own history (cat-e3) leads; the overall ranking fills in behind
        // it, then the leaf fillers.
        await waitFor(() => {
          expect(result.current.topCategoriesForType.map(c => c.id))
            .toEqual(['cat-e3', 'cat-e1', 'cat-e2', 'cat-e4']);
        });
      });

      it('follows an account switch back and forth without a new query', async () => {
        const { result } = await renderHook(() =>
          useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
        );
        await waitFor(() => {
          expect(result.current.topCategoriesForType.map(c => c.id))
            .toEqual(['cat-e1', 'cat-e2', 'cat-e3', 'cat-e4']);
        });
        const callsBefore = mockGetCategoryUsage.mock.calls.length;

        await act(async () => {
          result.current.setQuickAddValues(prev => ({ ...prev, accountId: 'acc-2' }));
        });
        expect(result.current.topCategoriesForType[0].id).toBe('cat-e3');

        await act(async () => {
          result.current.setQuickAddValues(prev => ({ ...prev, accountId: 'acc-1' }));
        });
        expect(result.current.topCategoriesForType[0].id).toBe('cat-e1');

        expect(mockGetCategoryUsage.mock.calls.length).toBe(callsBefore);
      });

      it('applies the account to income suggestions too', async () => {
        const { result } = await renderHook(() =>
          useQuickAddForm(mockAccounts, mockAccounts, categoriesWithLeaves, mockT),
        );
        await waitFor(() => expect(result.current.quickAddValues.accountId).toBe('acc-1'));

        await act(async () => {
          result.current.setQuickAddValues(prev => ({ ...prev, type: 'income', accountId: 'acc-2' }));
        });

        await waitFor(() => {
          expect(result.current.topCategoriesForType.map(c => c.id))
            .toEqual(['cat-i2', 'cat-i1', 'cat-i3', 'cat-i4']);
        });
      });
    });
  });

  describe('resetForm', () => {
    it('should reset form values but keep type and account', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // Wait for default account to be set
      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBeTruthy();
      });

      const initialAccountId = result.current.quickAddValues.accountId;

      // Set some values
      await act(async () => {
        result.current.setQuickAddValues({
          type: 'income',
          amount: '100',
          accountId: 'acc-2',
          categoryId: 'cat-2',
          description: 'Test',
          toAccountId: 'acc-3',
          exchangeRate: '1.2',
          destinationAmount: '120',
        });
      });

      // Reset form
      await act(async () => {
        result.current.resetForm();
      });

      expect(result.current.quickAddValues).toMatchObject({
        type: 'income',
        accountId: 'acc-2',
        categoryId: '',
        toAccountId: '',
      });
      // The typed fields are cleared in the store.
      expect(result.current.quickAddValuesStore.getSnapshot()).toMatchObject({
        amount: '',
        description: '',
        exchangeRate: '',
        destinationAmount: '',
      });
    });
  });

  describe('quick-add date', () => {
    it('starts as null so the day is resolved at save time, not at mount', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      expect(result.current.quickAddValuesStore.getSnapshot().date).toBeNull();
    });

    it('keeps a back-dated day across an add, so a run of back-fills costs one pick', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBeTruthy();
      });

      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, date: '2026-09-04', amount: '12' }));
      });

      await act(async () => {
        result.current.resetForm();
      });

      expect(result.current.quickAddValuesStore.getSnapshot()).toMatchObject({
        amount: '',
        date: '2026-09-04',
      });
    });

    it('clearDate drops the form back to today', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, date: '2026-09-04' }));
      });

      await act(async () => {
        result.current.clearDate();
      });

      expect(result.current.quickAddValuesStore.getSnapshot().date).toBeNull();
    });

    it('clearDate on an already-today form writes nothing', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBeTruthy();
      });

      const before = result.current.quickAddValuesStore.getSnapshot();

      await act(async () => {
        result.current.clearDate();
      });

      // Same object identity: the store compares before notifying, so an effect
      // that calls this on every collapse cannot churn the form.
      expect(result.current.quickAddValuesStore.getSnapshot()).toBe(before);
    });
  });

  describe('setQuickAddValues', () => {
    it('should update quick add values', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({
          ...prev,
          amount: '50',
          categoryId: 'cat-1',
        }));
      });

      // The typed field goes to the store; the structural one to state.
      expect(result.current.quickAddValuesStore.getSnapshot().amount).toBe('50');
      expect(result.current.quickAddValues.categoryId).toBe('cat-1');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty accounts array', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm([], [], mockCategories, mockT),
      );

      expect(result.current.quickAddValues.accountId).toBe('');
    });

    it('should handle empty categories array', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, [], mockT),
      );

      expect(result.current.filteredCategories).toEqual([]);
    });

    it('should handle account with unknown currency', async () => {
      const accountsWithUnknown = [
        { id: 'acc-1', name: 'Unknown', currency: 'XYZ', balance: '100' },
      ];

      const { result } = await renderHook(() =>
        useQuickAddForm(accountsWithUnknown, accountsWithUnknown, mockCategories, mockT),
      );

      const balance = result.current.getAccountBalance('acc-1');
      // Should use currency code if symbol not found
      expect(balance).toContain('100');
    });
  });

  describe('topTransferAccountsForForm', () => {
    it('should return empty array when type is not transfer', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // Default type is expense
      expect(result.current.topTransferAccountsForForm).toEqual([]);
    });

    it('should use history-based accounts when available', async () => {
      mockGetTopTransferTargets.mockResolvedValue([
        { accountId: 'acc-2', count: 5 },
        { accountId: 'acc-3', count: 3 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // Wait for async load
      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      expect(result.current.topTransferAccountsForForm).toHaveLength(2);
      expect(result.current.topTransferAccountsForForm[0].id).toBe('acc-2');
      expect(result.current.topTransferAccountsForForm[1].id).toBe('acc-3');
    });

    it('should exclude current source account from results', async () => {
      mockGetTopTransferTargets.mockResolvedValue([
        { accountId: 'acc-1', count: 10 },
        { accountId: 'acc-2', count: 5 },
        { accountId: 'acc-3', count: 3 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      const ids = result.current.topTransferAccountsForForm.map(a => a.id);
      expect(ids).not.toContain('acc-1');
      expect(ids).toContain('acc-2');
      expect(ids).toContain('acc-3');
    });

    it('should fall back to visible accounts when no history', async () => {
      mockGetTopTransferTargets.mockResolvedValue([]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      // Should get first 3 accounts minus source
      expect(result.current.topTransferAccountsForForm.length).toBeGreaterThan(0);
      const ids = result.current.topTransferAccountsForForm.map(a => a.id);
      expect(ids).not.toContain('acc-1');
    });

    it('should fill remaining slots from visible accounts when history is partial', async () => {
      const extraAccounts = [
        ...mockAccounts,
        { id: 'acc-4', name: 'Investment', currency: 'USD', balance: '5000' },
        { id: 'acc-5', name: 'Wallet', currency: 'USD', balance: '50' },
      ];

      mockGetTopTransferTargets.mockResolvedValue([
        { accountId: 'acc-2', count: 5 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(extraAccounts, extraAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      // Should have acc-2 from history + acc-3, acc-4, acc-5 as fillers (4 total, not just 1)
      const ids = result.current.topTransferAccountsForForm.map(a => a.id);
      expect(ids).toContain('acc-2'); // from history
      expect(ids).toContain('acc-3'); // filler
      expect(ids).toContain('acc-4'); // filler
      expect(ids).toContain('acc-5'); // filler
      expect(ids).not.toContain('acc-1'); // source excluded
      expect(result.current.topTransferAccountsForForm).toHaveLength(4);
    });

    it('should filter out accounts that no longer exist', async () => {
      mockGetTopTransferTargets.mockResolvedValue([
        { accountId: 'deleted-acc', count: 10 },
        { accountId: 'acc-2', count: 5 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      const ids = result.current.topTransferAccountsForForm.map(a => a.id);
      expect(ids).not.toContain('deleted-acc');
      expect(ids).toContain('acc-2');
    });

    it('should limit to 8 accounts', async () => {
      const manyAccounts = [
        { id: 'acc-1', name: 'A1', currency: 'USD', balance: '100' },
        { id: 'acc-2', name: 'A2', currency: 'USD', balance: '200' },
        { id: 'acc-3', name: 'A3', currency: 'USD', balance: '300' },
        { id: 'acc-4', name: 'A4', currency: 'USD', balance: '400' },
        { id: 'acc-5', name: 'A5', currency: 'USD', balance: '500' },
        { id: 'acc-6', name: 'A6', currency: 'USD', balance: '600' },
        { id: 'acc-7', name: 'A7', currency: 'USD', balance: '700' },
        { id: 'acc-8', name: 'A8', currency: 'USD', balance: '800' },
        { id: 'acc-9', name: 'A9', currency: 'USD', balance: '900' },
        { id: 'acc-10', name: 'A10', currency: 'USD', balance: '1000' },
      ];

      mockGetTopTransferTargets.mockResolvedValue([
        { accountId: 'acc-2', count: 10 },
        { accountId: 'acc-3', count: 8 },
        { accountId: 'acc-4', count: 5 },
        { accountId: 'acc-5', count: 4 },
        { accountId: 'acc-6', count: 3 },
        { accountId: 'acc-7', count: 2 },
        { accountId: 'acc-8', count: 2 },
        { accountId: 'acc-9', count: 1 },
        { accountId: 'acc-10', count: 1 },
      ]);

      const { result } = await renderHook(() =>
        useQuickAddForm(manyAccounts, manyAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      expect(result.current.topTransferAccountsForForm).toHaveLength(8);
    });

    it('should not let hidden accounts occupy suggestion slots', async () => {
      // Eight hidden accounts dominate the transfer history; the only pickable
      // target besides the source has never received a transfer.
      const hidden = Array.from({ length: 8 }, (_, i) => ({
        id: `hid-${i + 1}`,
        name: `Hidden ${i + 1}`,
        currency: 'USD',
        balance: '10',
        hidden: true,
      }));
      const visible = [
        { id: 'acc-1', name: 'Checking', currency: 'USD', balance: '1000' },
        { id: 'acc-fresh', name: 'Fresh', currency: 'USD', balance: '0' },
      ];

      mockGetTopTransferTargets.mockResolvedValue(
        hidden.map((acc, i) => ({ accountId: acc.id, count: 10 - i })),
      );

      const { result } = await renderHook(() =>
        useQuickAddForm(visible, [...visible, ...hidden], mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetTopTransferTargets).toHaveBeenCalled();
      });

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'transfer', accountId: 'acc-1' }));
      });

      const ids = result.current.topTransferAccountsForForm.map(a => a.id);
      expect(ids).toEqual(['acc-fresh']);
    });
  });

  describe('operationCurrency (foreign currency expense/income)', () => {
    it('should reset operationCurrency to new account currency when accountId changes', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // Start with acc-1 (USD)
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, accountId: 'acc-1', operationCurrency: 'USD' }));
      });

      // Switch to acc-2 (EUR)
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, accountId: 'acc-2' }));
      });

      await waitFor(() => {
        expect(result.current.quickAddValues.operationCurrency).toBe('EUR');
      });
    });

    it('should not fetch exchange rate when operationCurrency matches account currency', async () => {
      const singleAccount = [mockAccounts[0]]; // USD

      await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(Currency.fetchLiveExchangeRate).not.toHaveBeenCalled();
      });
    });

    it('should fetch exchange rate when operationCurrency differs from account currency', async () => {
      const singleAccount = [mockAccounts[0]]; // USD

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      // Wait for account initialization
      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      // Change operation currency to EUR
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'EUR' }));
      });

      await waitFor(() => {
        expect(Currency.fetchLiveExchangeRate).toHaveBeenCalledWith('EUR', 'USD');
      });
    });

    it('should expose foreignRateSource and foreignExchangeRate after fetch', async () => {
      Currency.fetchLiveExchangeRate.mockResolvedValue({ rate: '1.08', source: 'live' });
      const singleAccount = [mockAccounts[0]]; // USD

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'EUR' }));
      });

      await waitFor(() => {
        expect(result.current.foreignRateSource).toBe('live');
        expect(result.current.foreignExchangeRate).toBe('1.08');
      });
    });

    it('should fall back to offline rate when live fetch fails', async () => {
      Currency.fetchLiveExchangeRate.mockRejectedValue(new Error('network'));
      Currency.getExchangeRate.mockReturnValue(1.05);

      const singleAccount = [mockAccounts[0]]; // USD

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'EUR' }));
      });

      await waitFor(() => {
        expect(result.current.foreignRateSource).toBe('offline');
        expect(result.current.foreignExchangeRate).toBe('1.05');
      });
    });

    it('should clear foreign rate state when switching back to same currency', async () => {
      const singleAccount = [mockAccounts[0]]; // USD

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      // Set foreign currency
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'EUR' }));
      });
      await waitFor(() => expect(result.current.foreignRateSource).toBe('live'));

      // Revert to same currency
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'USD' }));
      });

      await waitFor(() => {
        expect(result.current.foreignRateSource).toBeNull();
        expect(result.current.foreignExchangeRate).toBe('');
      });
    });

    it('should reset operationCurrency to account currency on resetForm', async () => {
      const singleAccount = [mockAccounts[0]]; // USD

      const { result } = await renderHook(() =>
        useQuickAddForm(singleAccount, singleAccount, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      // Change to foreign currency and add amount
      await act(async () => {
        result.current.setQuickAddValues(v => ({ ...v, operationCurrency: 'EUR', amount: '50' }));
      });

      // Reset
      await act(async () => {
        result.current.resetForm();
      });

      expect(result.current.quickAddValues.operationCurrency).toBe('USD');
      expect(result.current.quickAddValuesStore.getSnapshot().amount).toBe('');
    });
  });

  describe('Regression Tests', () => {
    it('should properly sort accounts alphabetically by ID', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);

      const unsortedAccounts = [
        { id: 'acc-3', name: 'Third', currency: 'USD', balance: '300' },
        { id: 'acc-1', name: 'First', currency: 'USD', balance: '100' },
        { id: 'acc-2', name: 'Second', currency: 'USD', balance: '200' },
      ];

      const { result } = await renderHook(() =>
        useQuickAddForm(unsortedAccounts, unsortedAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });

    it('should handle category type changes correctly', async () => {
      const { result } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      // Initially expense type
      expect(result.current.filteredCategories).toHaveLength(2);

      // Change to income
      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, type: 'income' }));
      });

      expect(result.current.filteredCategories).toHaveLength(1);
      expect(result.current.filteredCategories[0].categoryType).toBe('income');
    });

    // Issue #1699/#1702 cluster: `visibleAccounts` is a fresh array after every
    // reloadAccounts() (operation add/update/delete, RELOAD_ALL, balance edit). The
    // default-account effect used to re-run on that identity change and stomp on the
    // account the user had deliberately picked, resetting operationCurrency mid-entry.
    it('keeps a deliberately chosen account when accounts reload with the same ids', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue('acc-1');
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);

      let currentAccounts = mockAccounts;
      const { result, rerender } = await renderHook(() =>
        useQuickAddForm(currentAccounts, currentAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });

      // User picks the EUR account instead of the pinned default.
      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, accountId: 'acc-2', amount: '42' }));
      });

      await waitFor(() => {
        expect(result.current.quickAddValues.operationCurrency).toBe('EUR');
      });

      // reloadAccounts() hands down a brand-new array with the same accounts.
      currentAccounts = mockAccounts.map(acc => ({ ...acc }));
      await act(async () => {
        rerender();
      });

      expect(result.current.quickAddValues.accountId).toBe('acc-2');
      expect(result.current.quickAddValues.operationCurrency).toBe('EUR');
      expect(result.current.quickAddValuesStore.getSnapshot().amount).toBe('42');
    });

    it('re-picks a default when the chosen account disappears from the visible list', async () => {
      PreferencesDB.getDefaultAccountId.mockResolvedValue(null);
      LastAccount.getLastAccessedAccount.mockResolvedValue(null);

      let currentAccounts = mockAccounts;
      const { result, rerender } = await renderHook(() =>
        useQuickAddForm(currentAccounts, currentAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({ ...prev, accountId: 'acc-2' }));
      });

      // acc-2 gets hidden or deleted.
      currentAccounts = mockAccounts.filter(acc => acc.id !== 'acc-2');
      await act(async () => {
        rerender();
      });

      await waitFor(() => {
        expect(result.current.quickAddValues.accountId).toBe('acc-1');
      });
    });

    it('should maintain form values during re-renders', async () => {
      const { result, rerender } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await act(async () => {
        result.current.setQuickAddValues(prev => ({
          ...prev,
          amount: '100',
          description: 'Test',
        }));
      });

      rerender();

      expect(result.current.quickAddValuesStore.getSnapshot().amount).toBe('100');
      expect(result.current.quickAddValuesStore.getSnapshot().description).toBe('Test');
    });
  });

  describe('event subscription', () => {
    it('reloads suggestions when OPERATION_CHANGED fires', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);
      mockGetTopTransferTargets.mockResolvedValue([]);

      await renderHook(() => useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT));

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        appEvents.emit(EVENTS.OPERATION_CHANGED);
      });

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(2);
      });
    });

    it('cleans up event subscription on unmount', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);
      mockGetTopTransferTargets.mockResolvedValue([]);

      const { unmount } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(1);
      });

      await unmount();
      mockGetCategoryUsage.mockClear();

      await act(async () => {
        appEvents.emit(EVENTS.OPERATION_CHANGED);
      });

      expect(mockGetCategoryUsage).not.toHaveBeenCalled();
    });

    it('reloads suggestions when RELOAD_ALL fires', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);
      mockGetTopTransferTargets.mockResolvedValue([]);

      await renderHook(() => useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT));

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(1);
      });

      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(2);
      });
    });

    it('cleans up RELOAD_ALL subscription on unmount', async () => {
      mockGetCategoryUsage.mockResolvedValue([]);
      mockGetTopTransferTargets.mockResolvedValue([]);

      const { unmount } = await renderHook(() =>
        useQuickAddForm(mockAccounts, mockAccounts, mockCategories, mockT),
      );

      await waitFor(() => {
        expect(mockGetCategoryUsage).toHaveBeenCalledTimes(1);
      });

      await unmount();
      mockGetCategoryUsage.mockClear();

      await act(async () => {
        appEvents.emit(EVENTS.RELOAD_ALL);
      });

      expect(mockGetCategoryUsage).not.toHaveBeenCalled();
    });
  });
});
