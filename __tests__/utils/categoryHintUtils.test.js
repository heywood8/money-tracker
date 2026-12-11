/**
 * Tests for the rules deciding which category hints and default-category offers
 * a list row shows, and the names a shop's history is matched by.
 */

import {
  offerableCategoryIds, visibleDefaultOffer, visibleHintAlternatives, withTidiedPayees,
} from '../../app/utils/categoryHintUtils';

describe('categoryHintUtils', () => {
  const hint = { categoryId: 'groceries', alternatives: ['restaurants', 'fast-food'] };
  const op = (overrides = {}) => ({ id: '1', type: 'expense', categoryId: 'groceries', ...overrides });

  describe('offerableCategoryIds', () => {
    it('lists every category but the hidden (shadow) ones, as strings', () => {
      const ids = offerableCategoryIds([
        { id: 'a' }, { id: 7 }, { id: 'adjust', isShadow: true }, null, { name: 'no id' },
      ]);

      expect([...ids]).toEqual(['a', '7']);
      expect([...offerableCategoryIds(undefined)]).toEqual([]);
    });
  });

  describe('visibleHintAlternatives', () => {
    it('offers the alternatives while the operation sits where it was booked', () => {
      expect(visibleHintAlternatives(op(), hint)).toEqual(['restaurants', 'fast-food']);
    });

    it('offers nothing once the operation has been moved', () => {
      // Moved from the strip, the form, or anywhere else: the question is answered.
      expect(visibleHintAlternatives(op({ categoryId: 'gifts' }), hint)).toBeNull();
      expect(visibleHintAlternatives(op({ categoryId: 'restaurants' }), hint)).toBeNull();
      expect(visibleHintAlternatives(op({ categoryId: null }), hint)).toBeNull();
    });

    it('offers nothing for a transfer, or without a hint', () => {
      expect(visibleHintAlternatives(op({ type: 'transfer' }), hint)).toBeNull();
      expect(visibleHintAlternatives(op(), null)).toBeNull();
      expect(visibleHintAlternatives(null, hint)).toBeNull();
    });

    it('drops alternatives that no longer exist', () => {
      const offerable = new Set(['groceries', 'fast-food']);

      expect(visibleHintAlternatives(op(), hint, offerable)).toEqual(['fast-food']);
      expect(visibleHintAlternatives(op(), hint, new Set(['groceries']))).toBeNull();
    });

    it('compares ids as strings', () => {
      expect(visibleHintAlternatives(
        op({ categoryId: 4 }),
        { categoryId: '4', alternatives: [5] },
        new Set(['5']),
      )).toEqual(['5']);
    });
  });
  describe('visibleDefaultOffer', () => {
    const offer = { fromCategoryId: 'groceries', toCategoryId: 'restaurants' };

    it('offers the category while the operation sits in it', () => {
      expect(visibleDefaultOffer(op({ categoryId: 'restaurants' }), offer)).toBe('restaurants');
      // Ids compared as strings.
      expect(visibleDefaultOffer(op({ categoryId: 7 }), { toCategoryId: '7' })).toBe('7');
    });

    it('offers nothing once the operation was moved again', () => {
      expect(visibleDefaultOffer(op({ categoryId: 'groceries' }), offer)).toBeNull();
      expect(visibleDefaultOffer(op({ categoryId: null }), offer)).toBeNull();
    });

    it('offers nothing for a category that is gone, a transfer, or no offer', () => {
      const offerable = new Set(['groceries']);
      expect(visibleDefaultOffer(op({ categoryId: 'restaurants' }), offer, offerable)).toBeNull();
      expect(visibleDefaultOffer(op({ type: 'transfer', categoryId: 'restaurants' }), offer)).toBeNull();
      expect(visibleDefaultOffer(op(), null)).toBeNull();
      expect(visibleDefaultOffer(null, offer)).toBeNull();
    });
  });

  describe('withTidiedPayees', () => {
    it('adds each name\'s tidied form, once', () => {
      expect(withTidiedPayees(['YANDEX EDA', 'Yandex Eda', 'Ecosense'])).toEqual(['YANDEX EDA', 'Yandex Eda', 'Ecosense']);
      expect(withTidiedPayees(['GURMAN'])).toEqual(['GURMAN', 'Gurman']);
    });

    it('drops blanks and survives no list', () => {
      expect(withTidiedPayees([null, '', undefined, 'Shop'])).toEqual(['Shop']);
      expect(withTidiedPayees(null)).toEqual([]);
    });
  });
});
