import {
  buildAppliedFilterLabel,
  formatAmountLabel,
  formatDateLabel,
  getAppliedFilterParts,
} from '../../app/utils/appliedFilters';

const BLANK = {
  text: '',
  types: [],
  accountIds: [],
  categoryIds: [],
  labels: [],
  dateRange: { startDate: null, endDate: null },
  amountRange: { min: null, max: null },
};

const t = (key) => key;
const names = {
  getCategoryName: (id) => ({ c1: 'Transport', c2: 'Food' }[id] || null),
  getAccountName: (id) => ({ a1: 'Savings' }[id] || null),
};

describe('appliedFilters', () => {
  describe('getAppliedFilterParts', () => {
    it('is empty when nothing is applied', () => {
      expect(getAppliedFilterParts(BLANK, { t })).toEqual([]);
    });

    it('is empty without a search state', () => {
      expect(getAppliedFilterParts(undefined, { t })).toEqual([]);
    });

    it('ignores text that is only whitespace', () => {
      expect(getAppliedFilterParts({ ...BLANK, text: '   ' }, { t })).toEqual([]);
    });

    it('returns the trimmed text unquoted and untruncated', () => {
      const long = 'a'.repeat(60);
      const [part] = getAppliedFilterParts({ ...BLANK, text: `  ${long} ` }, { t });
      expect(part).toEqual({ key: 'text', label: long });
    });

    it('orders parts as the facets are laid out: text, period, category, type, account, amount, label', () => {
      const state = {
        text: 'taxi',
        types: ['expense'],
        accountIds: ['a1'],
        categoryIds: ['c1'],
        labels: ['coffee'],
        dateRange: { startDate: '2026-11-01', endDate: '2026-11-30' },
        amountRange: { min: 5, max: null },
      };
      const keys = getAppliedFilterParts(state, { t, language: 'en', ...names }).map(p => p.key);
      expect(keys).toEqual(['text', 'dateRange', 'categoryIds', 'types', 'accountIds', 'amountRange', 'labels']);
    });

    it('names a single category and counts several', () => {
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1'] }, { t, ...names })[0].label).toBe('Transport');
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1', 'c2'] }, { t, ...names })[0].label)
        .toBe('categories: 2');
    });

    it('counts a category when the host cannot name it', () => {
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['gone'] }, { t, ...names })[0].label)
        .toBe('categories: 1');
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1'] }, { t })[0].label).toBe('categories: 1');
    });

    it('names a single account when asked to, and counts it otherwise', () => {
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1'] }, { t, ...names })[0].label).toBe('Savings');
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1'] }, { t })[0].label).toBe('accounts: 1');
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1', 'a2'] }, { t, ...names })[0].label)
        .toBe('accounts: 2');
    });

    it('names a single type and counts several', () => {
      expect(getAppliedFilterParts({ ...BLANK, types: ['income'] }, { t })[0].label).toBe('income');
      expect(getAppliedFilterParts({ ...BLANK, types: ['income', 'expense'] }, { t })[0].label)
        .toBe('operation_type: 2');
    });

    it('shows a single label without its prefix and counts several', () => {
      expect(getAppliedFilterParts({ ...BLANK, labels: ['coffee'] }, { t })[0].label).toBe('coffee');
      expect(getAppliedFilterParts({ ...BLANK, labels: ['coffee', 'tea'] }, { t })[0].label).toBe('labels: 2');
    });

    it('formats an amount range with one open end', () => {
      expect(getAppliedFilterParts({ ...BLANK, amountRange: { min: 5, max: null } }, { t })[0].label).toBe('> 5');
      expect(getAppliedFilterParts({ ...BLANK, amountRange: { min: null, max: 9 } }, { t })[0].label).toBe('< 9');
    });

    it('treats a missing amount bound like a null one', () => {
      const parts = getAppliedFilterParts({ ...BLANK, amountRange: { min: 5 } }, { t });
      expect(parts[0].label).toBe('> 5');
    });
  });

  describe('buildAppliedFilterLabel', () => {
    it('is an empty string when nothing is applied', () => {
      expect(buildAppliedFilterLabel(BLANK, { t })).toBe('');
    });

    it('joins text and facet values with a middle dot', () => {
      const state = { ...BLANK, text: 'taxi', categoryIds: ['c1'], types: ['expense'] };
      expect(buildAppliedFilterLabel(state, { t, ...names })).toBe('taxi · Transport · expense');
    });
  });

  describe('formatters', () => {
    it('formats a closed date range, and half-open ones', () => {
      const closed = formatDateLabel({ startDate: '2026-11-01', endDate: '2026-11-30' }, 'en');
      expect(closed).toContain(' – ');
      expect(formatDateLabel({ startDate: '2026-11-01', endDate: null }, 'en')).toMatch(/ –$/);
      expect(formatDateLabel({ startDate: null, endDate: '2026-11-30' }, 'en')).toMatch(/^– /);
      expect(formatDateLabel({ startDate: null, endDate: null }, 'en')).toBeNull();
    });

    it('formats a closed amount range', () => {
      expect(formatAmountLabel({ min: 5, max: 500 })).toBe('5 – 500');
      expect(formatAmountLabel({ min: null, max: null })).toBeNull();
    });
  });
});
