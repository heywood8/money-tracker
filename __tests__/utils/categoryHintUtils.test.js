/**
 * Tests for the rule deciding which category hints a list row shows.
 */

import { offerableCategoryIds, visibleHintAlternatives } from '../../app/utils/categoryHintUtils';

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
});
