import {
  FACET_CLEARS,
  FACETS,
  isFacetActive,
  LABEL_FACET,
  orderAmountRange,
  parseAmountBound,
  setDateBound,
} from '../../app/utils/searchFacets';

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
      expect(parseAmountBound('12,50')).toBe(12.5);
      expect(parseAmountBound('0,99')).toBe(0.99);
    });

    it('reads a comma followed by exactly three digits as grouping, not as a decimal point', () => {
      expect(parseAmountBound('1,000')).toBe(1000);
      expect(parseAmountBound('1,234,567')).toBe(1234567);
    });

    it('reads a comma after a leading zero as a decimal point, whatever follows it', () => {
      expect(parseAmountBound('0,125')).toBe(0.125);
      expect(parseAmountBound('0,500')).toBe(0.5);
      expect(parseAmountBound('0,5')).toBe(0.5);
      expect(parseAmountBound('012,345')).toBe(12.345);
    });

    it('still reads other three-digit groups and decimals as before', () => {
      expect(parseAmountBound('1,000')).toBe(1000);
      expect(parseAmountBound('12,50')).toBe(12.5);
      expect(parseAmountBound('10,000')).toBe(10000);
    });

    it('takes the later separator as the decimal point when both appear', () => {
      expect(parseAmountBound('1,234.56')).toBe(1234.56);
      expect(parseAmountBound('1.234,56')).toBe(1234.56);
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

  describe('orderAmountRange', () => {
    it('swaps a minimum above the maximum', () => {
      expect(orderAmountRange({ min: 500, max: 50 })).toEqual({ min: 50, max: 500 });
    });

    it('leaves an ordered, equal or open range as it is', () => {
      expect(orderAmountRange({ min: 5, max: 50 })).toEqual({ min: 5, max: 50 });
      expect(orderAmountRange({ min: 5, max: 5 })).toEqual({ min: 5, max: 5 });
      expect(orderAmountRange({ min: 500, max: null })).toEqual({ min: 500, max: null });
      expect(orderAmountRange({ min: null, max: 0 })).toEqual({ min: null, max: 0 });
    });
  });

  describe('setDateBound', () => {
    const range = (startDate, endDate) => ({ startDate, endDate });

    it('sets one end and keeps the other', () => {
      expect(setDateBound(range(null, '2026-10-20'), 'start', '2026-10-05')).toEqual(range('2026-10-05', '2026-10-20'));
      expect(setDateBound(range('2026-10-05', null), 'end', '2026-10-20')).toEqual(range('2026-10-05', '2026-10-20'));
    });

    it('allows a one-day range', () => {
      expect(setDateBound(range('2026-10-05', null), 'end', '2026-10-05')).toEqual(range('2026-10-05', '2026-10-05'));
    });

    it('clears To when a From is picked after it, leaving "from that day on"', () => {
      expect(setDateBound(range('2026-10-05', '2026-10-20'), 'start', '2026-11-02'))
        .toEqual(range('2026-11-02', null));
    });

    it('clears From when a To is picked before it, leaving "until that day"', () => {
      expect(setDateBound(range('2026-10-05', '2026-10-20'), 'end', '2026-09-01'))
        .toEqual(range(null, '2026-09-01'));
    });

    it('does not mutate the range it was given', () => {
      const before = range('2026-10-05', '2026-10-20');
      setDateBound(before, 'start', '2026-11-02');
      expect(before).toEqual(range('2026-10-05', '2026-10-20'));
    });
  });
});
