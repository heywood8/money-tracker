/**
 * Tests for default-category offers: when a move answering a hint leads to the
 * question "always book this shop as X?", how the offer is stored, and how
 * accepting or declining it treats the shop's rule.
 */

import * as OperationsDB from '../../../app/services/OperationsDB';
import * as NotificationRulesDB from '../../../app/services/NotificationRulesDB';
import * as PreferencesDB from '../../../app/services/PreferencesDB';
import { appEvents, EVENTS } from '../../../app/services/eventEmitter';
import {
  DEFAULT_OFFER_HISTORY_DAYS,
  DEFAULT_OFFER_MIN_USES,
  DEFAULT_OFFER_SNOOZE_MS,
  DEFAULT_OFFER_TTL_MS,
  acceptDefaultOffer,
  declineDefaultOffer,
  findDefaultCategoryWinner,
  loadDefaultOffers,
  noteDefaultOffer,
  shopKey,
} from '../../../app/services/notifications/defaultCategoryOffers';

jest.mock('../../../app/services/OperationsDB', () => ({
  getCategoryUsageForPayees: jest.fn(),
}));

jest.mock('../../../app/services/NotificationRulesDB', () => ({
  normalizeMerchant: (merchant) => (merchant || '').trim().replace(/\s+/g, ' ').toUpperCase(),
  getMerchantRule: jest.fn(),
  upsertMerchantRule: jest.fn(),
}));

jest.mock('../../../app/services/PreferencesDB', () => {
  const store = new Map();
  return {
    PREF_KEYS: { BANK_NOTIFICATIONS_DEFAULT_OFFERS: 'bank_notifications_default_offers' },
    getJsonPreference: jest.fn(async (key, fallback) => (store.has(key) ? JSON.parse(store.get(key)) : fallback)),
    setJsonPreference: jest.fn(async (key, value) => { store.set(key, JSON.stringify(value)); }),
    __store: store,
  };
});

const OFFERS_KEY = 'bank_notifications_default_offers';

const usage = (...entries) => entries.map(([categoryId, count, lastDate = '2026-12-01']) => ({
  categoryId, count, lastDate,
}));

// The hint a booking from the shop carried (see categoryHints.recordCategoryHint).
const HINT = {
  categoryId: 'groceries',
  alternatives: ['restaurants', 'fast-food'],
  type: 'expense',
  merchant: 'YANDEX EDA',
  packageName: 'com.bank',
  payees: ['Yandex Eda', 'YANDEX EDA'],
};

const RULE = {
  id: 'rule-1', merchant: 'YANDEX EDA', packageName: 'com.bank', categoryId: 'groceries', skipCategory: false,
};

const stored = () => JSON.parse(PreferencesDB.__store.get(OFFERS_KEY) || '{}');

describe('defaultCategoryOffers', () => {
  let emitSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    PreferencesDB.__store.clear();
    // Restaurants has overtaken the default: 4 against 2.
    OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['restaurants', 4], ['groceries', 2]));
    NotificationRulesDB.getMerchantRule.mockResolvedValue(RULE);
    NotificationRulesDB.upsertMerchantRule.mockResolvedValue({ ...RULE, categoryId: 'restaurants' });
    emitSpy = jest.spyOn(appEvents, 'emit');
  });

  afterEach(() => {
    emitSpy.mockRestore();
    jest.useRealTimers();
  });

  describe('shopKey', () => {
    it('keys a shop by its rule lookup, case and spacing folded', () => {
      expect(shopKey(' yandex  eda ', 'com.bank')).toBe('YANDEX EDA|com.bank');
      expect(shopKey('Yandex Eda', null)).toBe('YANDEX EDA|');
      expect(shopKey('', 'com.bank')).toBe('');
    });
  });

  describe('findDefaultCategoryWinner', () => {
    const find = (overrides = {}) => findDefaultCategoryWinner({
      type: 'expense', payees: ['Yandex Eda'], defaultCategoryId: 'groceries', ...overrides,
    });

    it('names the category that leads the shop\'s recent history over the default', async () => {
      await expect(find()).resolves.toBe('restaurants');
    });

    it('reads only the recent history', async () => {
      await find({ now: new Date(2026, 11, 11) });

      const since = new Date(2026, 11, 11 - DEFAULT_OFFER_HISTORY_DAYS);
      const iso = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
      expect(OperationsDB.getCategoryUsageForPayees).toHaveBeenCalledWith('expense', ['Yandex Eda'], { since: iso });
    });

    it('names nothing while the default still leads or ties', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['groceries', 5], ['restaurants', 4]));
      await expect(find()).resolves.toBeNull();

      // A tie is not a win: the default keeps its place.
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['restaurants', 3], ['groceries', 3]));
      await expect(find()).resolves.toBeNull();
    });

    it(`needs at least ${DEFAULT_OFFER_MIN_USES} uses, however rare the default`, async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(
        usage(['restaurants', DEFAULT_OFFER_MIN_USES - 1]),
      );
      await expect(find()).resolves.toBeNull();

      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['restaurants', DEFAULT_OFFER_MIN_USES]));
      await expect(find()).resolves.toBe('restaurants');
    });

    it('compares category ids as strings', async () => {
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage([7, 4], [3, 1]));

      await expect(find({ defaultCategoryId: '3' })).resolves.toBe('7');
      await expect(find({ defaultCategoryId: 7 })).resolves.toBeNull();
    });

    it('names nothing for a transfer, no default or no names', async () => {
      await expect(find({ type: 'transfer' })).resolves.toBeNull();
      await expect(find({ defaultCategoryId: null })).resolves.toBeNull();
      await expect(find({ payees: [null, ''] })).resolves.toBeNull();
      expect(OperationsDB.getCategoryUsageForPayees).not.toHaveBeenCalled();
    });
  });

  describe('noteDefaultOffer', () => {
    const note = (overrides = {}) => noteDefaultOffer({
      operationId: 41, categoryId: 'restaurants', hint: HINT, ...overrides,
    });

    it('offers to make the category picked the default once it leads the shop', async () => {
      await expect(note()).resolves.toBe(true);

      expect(await loadDefaultOffers()).toEqual({
        41: { fromCategoryId: 'groceries', toCategoryId: 'restaurants', at: expect.any(Number) },
      });
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.CATEGORY_HINTS_CHANGED);
      // The rule is only read; nothing changes until the user says so.
      expect(NotificationRulesDB.getMerchantRule).toHaveBeenCalledWith('YANDEX EDA', 'com.bank');
      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
    });

    it('matches the shop\'s history by its names and their tidied forms', async () => {
      await note();

      expect(OperationsDB.getCategoryUsageForPayees).toHaveBeenCalledWith(
        'expense', ['Yandex Eda', 'YANDEX EDA'], expect.any(Object),
      );
    });

    it('offers the category picked when it ties another for the lead', async () => {
      // Fast food was used more lately, so it sorts first; the tie still counts
      // for the category the user just picked.
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(
        usage(['fast-food', 4, '2026-12-10'], ['restaurants', 4, '2026-12-01'], ['groceries', 1]),
      );

      await expect(note()).resolves.toBe(true);
      expect((await loadDefaultOffers())['41'].toCategoryId).toBe('restaurants');
    });

    it('offers nothing for a move to a category that does not lead', async () => {
      await expect(note({ categoryId: 'fast-food' })).resolves.toBe(false);
      expect(await loadDefaultOffers()).toEqual({});
    });

    it('offers nothing once the rule was rebound or unbound elsewhere', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ ...RULE, categoryId: 'gifts' });
      await expect(note()).resolves.toBe(false);

      NotificationRulesDB.getMerchantRule.mockResolvedValue({ ...RULE, categoryId: null, skipCategory: true });
      await expect(note()).resolves.toBe(false);

      NotificationRulesDB.getMerchantRule.mockResolvedValue(null);
      await expect(note()).resolves.toBe(false);
      expect(await loadDefaultOffers()).toEqual({});
    });

    it('offers nothing for a hint that does not know its shop', async () => {
      // Hints recorded before shops were remembered carry no merchant.
      const { merchant, ...bare } = HINT;
      expect(merchant).toBeTruthy();

      await expect(note({ hint: bare })).resolves.toBe(false);
      await expect(note({ hint: null })).resolves.toBe(false);
      expect(NotificationRulesDB.getMerchantRule).not.toHaveBeenCalled();
    });

    it('offers nothing for a "move" back to the booked category', async () => {
      await expect(note({ categoryId: 'groceries' })).resolves.toBe(false);
    });

    it('asks once per shop: a later move asks under its own row', async () => {
      await note({ operationId: 41 });
      await note({ operationId: 42 });

      expect(Object.keys(await loadDefaultOffers())).toEqual(['42']);
    });

    it('never throws: a failed read means no offer', async () => {
      NotificationRulesDB.getMerchantRule.mockRejectedValue(new Error('db down'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await expect(note()).resolves.toBe(false);

      warn.mockRestore();
    });

    it('lapses after its time is up', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z') });
      await note();

      jest.setSystemTime(new Date(Date.now() + DEFAULT_OFFER_TTL_MS + 1));

      expect(await loadDefaultOffers()).toEqual({});
    });
  });

  describe('acceptDefaultOffer', () => {
    beforeEach(async () => {
      await noteDefaultOffer({ operationId: 41, categoryId: 'restaurants', hint: HINT });
      emitSpy.mockClear();
    });

    it('rebinds the shop\'s rule to the category and forgets the offer', async () => {
      await expect(acceptDefaultOffer('41')).resolves.toBe(true);

      expect(NotificationRulesDB.upsertMerchantRule).toHaveBeenCalledWith('YANDEX EDA', 'restaurants', 'com.bank');
      expect(await loadDefaultOffers()).toEqual({});
      expect(emitSpy).toHaveBeenCalledWith(EVENTS.CATEGORY_HINTS_CHANGED);
    });

    it('leaves a rule rebound elsewhere since the offer was made', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ ...RULE, categoryId: 'gifts' });

      await expect(acceptDefaultOffer('41')).resolves.toBe(false);

      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
      expect(await loadDefaultOffers()).toEqual({});
    });

    it('counts a rule already on the category as done', async () => {
      NotificationRulesDB.getMerchantRule.mockResolvedValue({ ...RULE, categoryId: 'restaurants' });

      await expect(acceptDefaultOffer('41')).resolves.toBe(true);
      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
    });

    it('keeps the offer when the write fails, so the row can ask again', async () => {
      NotificationRulesDB.upsertMerchantRule.mockRejectedValue(new Error('db down'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      await expect(acceptDefaultOffer('41')).resolves.toBe(false);

      expect(Object.keys(await loadDefaultOffers())).toEqual(['41']);
      warn.mockRestore();
    });

    it('does nothing for an operation with no offer', async () => {
      await expect(acceptDefaultOffer('99')).resolves.toBe(false);
      await expect(acceptDefaultOffer(null)).resolves.toBe(false);
      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
    });
  });

  describe('declineDefaultOffer', () => {
    beforeEach(async () => {
      await noteDefaultOffer({ operationId: 41, categoryId: 'restaurants', hint: HINT });
    });

    it('keeps the rule and does not ask about the same switch again for a while', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-11T10:00:00Z') });

      await expect(declineDefaultOffer('41')).resolves.toBe(true);

      expect(NotificationRulesDB.upsertMerchantRule).not.toHaveBeenCalled();
      expect(await loadDefaultOffers()).toEqual({});
      expect(stored().declined).toEqual([
        { shop: 'YANDEX EDA|com.bank', categoryId: 'restaurants', at: Date.now() },
      ]);

      await expect(noteDefaultOffer({ operationId: 42, categoryId: 'restaurants', hint: HINT })).resolves.toBe(false);

      // Habits can change again: after the snooze the question may come back.
      jest.setSystemTime(new Date(Date.now() + DEFAULT_OFFER_SNOOZE_MS + 1));
      await expect(noteDefaultOffer({ operationId: 43, categoryId: 'restaurants', hint: HINT })).resolves.toBe(true);
    });

    it('still asks about another category for the same shop', async () => {
      await declineDefaultOffer('41');
      OperationsDB.getCategoryUsageForPayees.mockResolvedValue(usage(['fast-food', 5], ['groceries', 2]));

      await expect(noteDefaultOffer({ operationId: 42, categoryId: 'fast-food', hint: HINT })).resolves.toBe(true);
    });

    it('does nothing for an operation with no offer', async () => {
      await expect(declineDefaultOffer('99')).resolves.toBe(false);
      expect(stored().declined).toEqual([]);
    });
  });
});
