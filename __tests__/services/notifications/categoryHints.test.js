/**
 * Tests for category hints: which of a shop's other categories are offered for
 * a booking, how hints are stored, lapse and are answered, how picking one
 * moves the operation, and how the hint answered by a move is handed on to the
 * default-category offer.
 */

import * as OperationsDB from '../../../app/services/OperationsDB';
import * as PreferencesDB from '../../../app/services/PreferencesDB';
import * as CategoriesDB from '../../../app/services/CategoriesDB';
import { appEvents, EVENTS } from '../../../app/services/eventEmitter';
import {
  HINT_HISTORY_DAYS,
  HINT_MIN_USES,
  HINT_TTL_MS,
  MAX_HINT_ALTERNATIVES,
  applyHintCategory,
  clearCategoryHint,
  findAlternativeCategoryIds,
  loadCategoryHints,
  noteCategoryHint,
  offerableCategoryIdsFor,
  recordCategoryHint,
  settleMovedHint,
} from '../../../app/services/notifications/categoryHints';
import { noteDefaultOffer } from '../../../app/services/notifications/defaultCategoryOffers';

jest.mock('../../../app/services/OperationsDB', () => ({
  getCategoryUsageForPayees: jest.fn(),
  getOperationById: jest.fn(),
  updateOperation: jest.fn(),
}));

jest.mock('../../../app/services/CategoriesDB', () => ({
  getAllCategories: jest.fn(),
}));

jest.mock('../../../app/services/notifications/defaultCategoryOffers', () => ({
  noteDefaultOffer: jest.fn(),
}));

jest.mock('../../../app/services/PreferencesDB', () => {
  const store = new Map();
  return {
    PREF_KEYS: { BANK_NOTIFICATIONS_CATEGORY_HINTS: 'bank_notifications_category_hints' },
    getJsonPreference: jest.fn(async (key, fallback) => (store.has(key) ? JSON.parse(store.get(key)) : fallback)),
    setJsonPreference: jest.fn(async (key, value) => { store.set(key, JSON.stringify(value)); }),
    __store: store,
  };
});

const HINTS_KEY = 'bank_notifications_category_hints';

const usage = (...entries) => entries.map(([categoryId, count, lastDate = '2026-12-01']) => ({
  categoryId, count, lastDate,
}));

describe('categoryHints', () => {
  let emitSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    PreferencesDB.__store.clear();
    OperationsDB.getCategoryUsageForPayees.mockResolvedValue([]);
    OperationsDB.getOperationById.mockResolvedValue(null);
    OperationsDB.updateOperation.mockResolvedValue();
    noteDefaultOffer.mockResolvedValue(false);
    CategoriesDB.getAllCategories.mockResolvedValue([
      { id: 'groceries', categoryType: 'expense' },
      { id: 'restaurants', categoryType: 'expense' },
      { id: 'fast-food', categoryType: 'expense' },
      { id: 'salary', categoryType: 'income' },
    ]);
    emitSpy = jest.spyOn(appEvents, 'emit');
  });

  afterEach(() => {
    emitSpy.mockRestore();
    jest.useRealTimers();
  });

  describe('findAlternativeCategoryIds', () => {
    it('offers the shop\'s other categories, most used first, without the booked one', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(
        ['groceries', 30], ['restaurants', 9], ['fast-food', 4], ['gifts', 3],
      ));

      const ids = await findAlternativeCategoryIds({
        type: 'expense', payees: ['Yandex Eda'], bookedCategoryId: 'groceries',
      });

      expect(ids).toEqual(['restaurants', 'fast-food']);
      expect(ids).toHaveLength(MAX_HINT_ALTERNATIVES);
    });

    it('ignores a category used fewer than HINT_MIN_USES times', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(
        ['groceries', 30], ['restaurants', HINT_MIN_USES], ['gifts', HINT_MIN_USES - 1],
      ));

      const ids = await findAlternativeCategoryIds({
        type: 'expense', payees: ['Yandex Eda'], bookedCategoryId: 'groceries',
      });

      // One stray booking is not a habit.
      expect(ids).toEqual(['restaurants']);
    });

    it('offers nothing for a shop that is always the same thing', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['pharmacy', 40]));

      expect(await findAlternativeCategoryIds({
        type: 'expense', payees: ['Apteka'], bookedCategoryId: 'pharmacy',
      })).toEqual([]);
    });

    it('reads only the recent history', async () => {
      const now = new Date(2026, 11, 11);

      await findAlternativeCategoryIds({
        type: 'expense', payees: ['Shop'], bookedCategoryId: 'c1', now,
      });

      const since = new Date(2026, 11, 11 - HINT_HISTORY_DAYS);
      const pad = (n) => String(n).padStart(2, '0');
      expect(OperationsDB.getCategoryUsageForPayees).toHaveBeenCalledWith(
        'expense',
        ['Shop'],
        { since: `${since.getFullYear()}-${pad(since.getMonth() + 1)}-${pad(since.getDate())}` },
      );
    });

    it('leaves out categories that may not be offered before taking the top ones', async () => {
      // A deleted or hidden category in the history must not take the place of
      // one the user could pick.
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(
        ['groceries', 30], ['deleted', 12], ['restaurants', 9], ['fast-food', 4],
      ));

      const ids = await findAlternativeCategoryIds({
        type: 'expense',
        payees: ['Yandex Eda'],
        bookedCategoryId: 'groceries',
        offerable: new Set(['groceries', 'restaurants', 'fast-food']),
      });

      expect(ids).toEqual(['restaurants', 'fast-food']);
    });

    it('compares category ids as strings', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage([7, 5], [8, 5]));

      expect(await findAlternativeCategoryIds({
        type: 'income', payees: ['Employer'], bookedCategoryId: '7',
      })).toEqual(['8']);
    });

    it('skips transfers, a booking without a category and a nameless shop', async () => {
      await expect(findAlternativeCategoryIds({ type: 'transfer', payees: ['x'], bookedCategoryId: 'c' }))
        .resolves.toEqual([]);
      await expect(findAlternativeCategoryIds({ type: 'expense', payees: ['x'], bookedCategoryId: null }))
        .resolves.toEqual([]);
      await expect(findAlternativeCategoryIds({ type: 'expense', payees: [null, ''], bookedCategoryId: 'c' }))
        .resolves.toEqual([]);
      expect(OperationsDB.getCategoryUsageForPayees).not.toHaveBeenCalled();
    });
  });

  describe('storing hints', () => {
    it('records, loads and clears a hint, announcing each change', async () => {
      await recordCategoryHint(41, 'groceries', ['restaurants', 'fast-food']);

      expect(await loadCategoryHints()).toEqual({
        41: expect.objectContaining({ categoryId: 'groceries', alternatives: ['restaurants', 'fast-food'] }),
      });
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.CATEGORY_HINTS_CHANGED);

      emitSpy.mockClear();
      await expect(clearCategoryHint('41')).resolves.toBe(true);
      expect(await loadCategoryHints()).toEqual({});
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.CATEGORY_HINTS_CHANGED);
    });

    it('keeps at most MAX_HINT_ALTERNATIVES alternatives', async () => {
      await recordCategoryHint('1', 'a', ['b', 'c', 'd']);

      expect((await loadCategoryHints())['1'].alternatives).toEqual(['b', 'c']);
    });

    it('replaces the hint of an operation recorded again', async () => {
      await recordCategoryHint('1', 'a', ['b']);
      await recordCategoryHint('1', 'a', ['c']);

      const stored = PreferencesDB.__store.get(HINTS_KEY);
      expect(JSON.parse(stored)).toHaveLength(1);
      expect((await loadCategoryHints())['1'].alternatives).toEqual(['c']);
    });

    it('records nothing without alternatives', async () => {
      await recordCategoryHint('1', 'a', []);

      expect(PreferencesDB.setJsonPreference).not.toHaveBeenCalled();
    });

    it('lets an unanswered hint lapse after HINT_TTL_MS', async () => {
      jest.useFakeTimers({ now: new Date(2026, 11, 1) });
      await recordCategoryHint('1', 'a', ['b']);

      jest.setSystemTime(Date.now() + HINT_TTL_MS - 1000);
      expect(Object.keys(await loadCategoryHints())).toEqual(['1']);

      jest.setSystemTime(Date.now() + 2000);
      expect(await loadCategoryHints()).toEqual({});
    });

    it('says when there was nothing to clear, without announcing it', async () => {
      await expect(clearCategoryHint('missing')).resolves.toBe(false);
      expect(emitSpy).not.toHaveBeenCalledWith(EVENTS.CATEGORY_HINTS_CHANGED);
    });

    it('does not lose a hint when a record and a clear run together', async () => {
      await recordCategoryHint('1', 'a', ['b']);

      await Promise.all([
        recordCategoryHint('2', 'a', ['b']),
        clearCategoryHint('1'),
        recordCategoryHint('3', 'a', ['c']),
      ]);

      expect(Object.keys(await loadCategoryHints()).sort()).toEqual(['2', '3']);
    });

    it('reads an unreadable store as no hints', async () => {
      PreferencesDB.getJsonPreference.mockRejectedValueOnce(new Error('db down'));

      await expect(loadCategoryHints()).resolves.toEqual({});
    });
  });

  describe('offerableCategoryIdsFor', () => {
    it('offers visible categories of the operation\'s own kind', async () => {
      CategoriesDB.getAllCategories.mockResolvedValue([
        { id: 'groceries', categoryType: 'expense' },
        { id: 7, categoryType: 'expense' },
        { id: 'salary', categoryType: 'income' },
        { id: 'adjust', categoryType: 'expense', isShadow: 1 },
      ]);

      expect([...await offerableCategoryIdsFor('expense')]).toEqual(['groceries', '7']);
      expect([...await offerableCategoryIdsFor('income')]).toEqual(['salary']);
    });
  });

  describe('noteCategoryHint', () => {
    it('records and returns the alternatives for a fresh booking', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['groceries', 12], ['restaurants', 3]));

      const alternatives = await noteCategoryHint({
        operationId: 9, type: 'expense', categoryId: 'groceries', payees: ['Yandex Eda', 'YANDEX EDA'],
      });

      expect(alternatives).toEqual(['restaurants']);
      // The tidied form of the raw merchant is looked up too.
      expect(OperationsDB.getCategoryUsageForPayees.mock.calls[0][1]).toEqual(
        expect.arrayContaining(['Yandex Eda', 'YANDEX EDA']),
      );
      expect((await loadCategoryHints())['9']).toEqual(
        expect.objectContaining({ categoryId: 'groceries', alternatives: ['restaurants'] }),
      );
    });

    it('remembers whose booking it was, for a later default-category offer', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['groceries', 12], ['restaurants', 3]));

      await noteCategoryHint({
        operationId: 9,
        type: 'expense',
        categoryId: 'groceries',
        payees: ['Yandex Eda', 'YANDEX EDA'],
        merchant: 'YANDEX EDA',
        packageName: 'com.bank',
      });

      expect(JSON.parse(PreferencesDB.__store.get(HINTS_KEY))[0]).toEqual(expect.objectContaining({
        type: 'expense',
        merchant: 'YANDEX EDA',
        packageName: 'com.bank',
        payees: ['Yandex Eda', 'YANDEX EDA'],
      }));
    });

    it('never offers an expense an income category', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['groceries', 12], ['salary', 3]));

      await expect(noteCategoryHint({
        operationId: 9, type: 'expense', categoryId: 'groceries', payees: ['Shop'],
      })).resolves.toEqual([]);
    });

    it('records nothing for a shop with no other habits', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['groceries', 12]));

      await expect(noteCategoryHint({
        operationId: 9, type: 'expense', categoryId: 'groceries', payees: ['Shop'],
      })).resolves.toEqual([]);
      expect(PreferencesDB.setJsonPreference).not.toHaveBeenCalled();
    });

    it('never fails the booking it is called from', async () => {
      OperationsDB.getCategoryUsageForPayees.mockRejectedValue(new Error('db down'));

      await expect(noteCategoryHint({
        operationId: 9, type: 'expense', categoryId: 'groceries', payees: ['Shop'],
      })).resolves.toEqual([]);
    });

    it('skips an operation the pipeline did not get an id for', async () => {
      await expect(noteCategoryHint({
        operationId: null, type: 'expense', categoryId: 'groceries', payees: ['Shop'],
      })).resolves.toEqual([]);
      expect(OperationsDB.getCategoryUsageForPayees).not.toHaveBeenCalled();
    });
  });

  describe('settleMovedHint', () => {
    const SHOP = { type: 'expense', merchant: 'YANDEX EDA', packageName: 'com.bank', payees: ['Yandex Eda'] };

    it('forgets the hint and hands it on to the default-category offer', async () => {
      await recordCategoryHint('5', 'groceries', ['restaurants'], SHOP);
      noteDefaultOffer.mockResolvedValue(true);

      await expect(settleMovedHint('5', 'restaurants')).resolves.toBe(true);

      expect(await loadCategoryHints()).toEqual({});
      expect(noteDefaultOffer).toHaveBeenCalledWith({
        operationId: '5',
        categoryId: 'restaurants',
        hint: expect.objectContaining({ categoryId: 'groceries', merchant: 'YANDEX EDA', packageName: 'com.bank' }),
      });
    });

    it('offers nothing for an operation without a live hint', async () => {
      await expect(settleMovedHint('5', 'restaurants')).resolves.toBe(false);

      jest.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z') });
      await recordCategoryHint('6', 'groceries', ['restaurants'], SHOP);
      jest.setSystemTime(new Date(Date.now() + HINT_TTL_MS + 1));
      await expect(settleMovedHint('6', 'restaurants')).resolves.toBe(false);

      expect(noteDefaultOffer).not.toHaveBeenCalled();
    });
  });

  describe('applyHintCategory', () => {
    it('moves the operation and answers its hint', async () => {
      await recordCategoryHint('5', 'groceries', ['restaurants']);
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'expense', categoryId: 'groceries' });

      await expect(applyHintCategory('5', 'restaurants')).resolves.toBe(true);

      expect(OperationsDB.updateOperation).toHaveBeenCalledWith('5', { categoryId: 'restaurants' });
      expect(await loadCategoryHints()).toEqual({});
      // A move from the receipt can lead to the default-category offer too.
      expect(noteDefaultOffer).toHaveBeenCalledWith(expect.objectContaining({
        operationId: '5', categoryId: 'restaurants',
      }));
    });

    it('does not write when the operation is already there', async () => {
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'expense', categoryId: 'restaurants' });

      await expect(applyHintCategory('5', 'restaurants')).resolves.toBe(true);
      expect(OperationsDB.updateOperation).not.toHaveBeenCalled();
    });

    it('drops the hint of an operation that is gone', async () => {
      await recordCategoryHint('5', 'groceries', ['restaurants']);

      await expect(applyHintCategory('5', 'restaurants')).resolves.toBe(false);
      expect(OperationsDB.updateOperation).not.toHaveBeenCalled();
      expect(await loadCategoryHints()).toEqual({});
    });

    it('never gives a transfer a category', async () => {
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'transfer', categoryId: null });

      await expect(applyHintCategory('5', 'restaurants')).resolves.toBe(false);
      expect(OperationsDB.updateOperation).not.toHaveBeenCalled();
    });

    it('leaves an operation moved elsewhere since the hint was offered', async () => {
      // A press on a receipt that outlived its question must not undo the
      // choice the user made in the app.
      await recordCategoryHint('5', 'groceries', ['restaurants']);
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'expense', categoryId: 'gifts' });

      await expect(applyHintCategory('5', 'restaurants', { fromCategoryId: 'groceries' })).resolves.toBe(false);
      expect(OperationsDB.updateOperation).not.toHaveBeenCalled();
      expect(await loadCategoryHints()).toEqual({});
      // Nothing was moved from the hint, so there is nothing to make the default.
      expect(noteDefaultOffer).not.toHaveBeenCalled();
    });

    it('moves an operation still where it was booked', async () => {
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'expense', categoryId: 'groceries' });

      await expect(applyHintCategory('5', 'restaurants', { fromCategoryId: 'groceries' })).resolves.toBe(true);
      expect(OperationsDB.updateOperation).toHaveBeenCalledWith('5', { categoryId: 'restaurants' });
    });

    it('keeps the hint when the move fails', async () => {
      await recordCategoryHint('5', 'groceries', ['restaurants']);
      OperationsDB.getOperationById.mockResolvedValue({ id: '5', type: 'expense', categoryId: 'groceries' });
      OperationsDB.updateOperation.mockRejectedValue(new Error('FOREIGN KEY constraint failed'));

      await expect(applyHintCategory('5', 'restaurants')).rejects.toThrow('FOREIGN KEY');
      expect(Object.keys(await loadCategoryHints())).toEqual(['5']);
    });
  });
});
