import { FACET_CLEARS, FACETS, isFacetActive, LABEL_FACET, parseAmountBound } from '../../app/utils/searchFacets';

const BLANK = {
  text: '',
  types: [],
  accountIds: [],
  categoryIds: [],
  labels: [],
  dateRange: { startDate: null, endDate: null },
  amountRange: { min: null, max: null },
};

describe('searchFacets', () => {
  it('lays the facets out as Period, Category, Type, Account, Amount', () => {
    expect(FACETS.map(f => f.key)).toEqual(['period', 'category', 'type', 'account', 'amount']);
    expect(LABEL_FACET.key).toBe('label');
  });

  describe('FACET_CLEARS', () => {
    it('clears exactly the field each facet reads', () => {
      [...FACETS, LABEL_FACET].forEach(({ key, field }) => {
        expect(Object.keys(FACET_CLEARS[key])).toEqual([field]);
      });
    });

    it('leaves a state with no facet active once applied', () => {
      const full = {
        ...BLANK,
        types: ['expense'],
        accountIds: ['a'],
        categoryIds: ['c'],
        labels: ['l'],
        dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' },
        amountRange: { min: 1, max: 2 },
      };
      const cleared = Object.values(FACET_CLEARS).reduce((state, partial) => ({ ...state, ...partial }), full);
      [...FACETS, LABEL_FACET].forEach(({ key }) => expect(isFacetActive(cleared, key)).toBe(false));
    });
  });

  describe('isFacetActive', () => {
    it('is false for a blank state and for no state', () => {
      [...FACETS, LABEL_FACET].forEach(({ key }) => {
        expect(isFacetActive(BLANK, key)).toBe(false);
        expect(isFacetActive(undefined, key)).toBe(false);
      });
    });

    it('is true for each facet holding a value', () => {
      expect(isFacetActive({ ...BLANK, dateRange: { startDate: '2026-11-01', endDate: null } }, 'period')).toBe(true);
      expect(isFacetActive({ ...BLANK, dateRange: { startDate: null, endDate: '2026-11-01' } }, 'period')).toBe(true);
      expect(isFacetActive({ ...BLANK, categoryIds: ['c'] }, 'category')).toBe(true);
      expect(isFacetActive({ ...BLANK, types: ['income'] }, 'type')).toBe(true);
      expect(isFacetActive({ ...BLANK, accountIds: ['a'] }, 'account')).toBe(true);
      expect(isFacetActive({ ...BLANK, amountRange: { min: null, max: 9 } }, 'amount')).toBe(true);
      expect(isFacetActive({ ...BLANK, amountRange: { min: 0, max: null } }, 'amount')).toBe(true);
      expect(isFacetActive({ ...BLANK, labels: ['l'] }, 'label')).toBe(true);
    });

    it('is false for an unknown facet', () => {
      expect(isFacetActive({ ...BLANK, types: ['income'] }, 'nope')).toBe(false);
    });
  });

  describe('parseAmountBound', () => {
    it('parses plain numbers and decimals', () => {
      expect(parseAmountBound('100')).toBe(100);
      expect(parseAmountBound('12.5')).toBe(12.5);
      expect(parseAmountBound('0')).toBe(0);
    });

    it('reads a decimal comma as a decimal point', () => {
      expect(parseAmountBound('1,5')).toBe(1.5);
    });

    it('is no bound for empty, a lone sign or point, and anything unparsable', () => {
      expect(parseAmountBound('')).toBeNull();
      expect(parseAmountBound('-')).toBeNull();
      expect(parseAmountBound('.')).toBeNull();
      expect(parseAmountBound('abc')).toBeNull();
      expect(parseAmountBound(null)).toBeNull();
      expect(parseAmountBound(undefined)).toBeNull();
    });

    it('refuses negatives', () => {
      expect(parseAmountBound('-5')).toBeNull();
    });
  });
});
