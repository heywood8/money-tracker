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

    it('names a single category, and several as the first name and "+N"', () => {
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1'] }, { t, ...names })[0])
        .toEqual({ key: 'categoryIds', label: 'Transport' });
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1', 'c2'] }, { t, ...names })[0])
        .toEqual({ key: 'categoryIds', label: 'Transport +1', name: 'Transport', more: 1 });
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1', 'c2', 'c3'] }, { t, ...names })[0].label)
        .toBe('Transport +2');
    });

    it('counts a category when the host cannot name it', () => {
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['gone'] }, { t, ...names })[0].label)
        .toBe('categories: 1');
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1'] }, { t })[0].label).toBe('categories: 1');
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['c1', 'c2'] }, { t })[0].label).toBe('categories: 2');
    });

    it('starts from the first category that can be named', () => {
      expect(getAppliedFilterParts({ ...BLANK, categoryIds: ['gone', 'c2'] }, { t, ...names })[0].label)
        .toBe('Food +1');
    });

    it('names an account the same way, and counts when it cannot', () => {
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1'] }, { t, ...names })[0].label).toBe('Savings');
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1'] }, { t })[0].label).toBe('accounts: 1');
      expect(getAppliedFilterParts({ ...BLANK, accountIds: ['a1', 'a2', 'a3'] }, { t, ...names })[0])
        .toEqual({ key: 'accountIds', label: 'Savings +2', name: 'Savings', more: 2 });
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

  describe('period label', () => {
    const TODAY = new Date(2026, 11, 9); // 2026-12-09
    const period = (startDate, endDate, language = 'en') => getAppliedFilterParts(
      { ...BLANK, dateRange: { startDate, endDate } },
      { t, language, today: TODAY },
    )[0].label;

    it('reads as the preset name when the range is exactly that preset for today', () => {
      expect(period('2026-11-01', '2026-11-30')).toBe('period_last_month');
      expect(period('2026-12-01', '2026-12-31')).toBe('period_this_month');
      expect(period('2026-11-10', '2026-12-09')).toBe('period_last_30_days');
      expect(period('2026-01-01', '2026-12-31')).toBe('period_this_year');
    });

    it('reads as the formatted range for a preset gone stale', () => {
      // "This month" applied in October, read in December.
      expect(period('2026-10-01', '2026-10-31')).toBe('Oct 1 – Oct 31');
    });

    it('leaves the year out while the whole range is in the current year', () => {
      expect(period('2026-10-05', '2026-10-20')).toBe('Oct 5 – Oct 20');
      expect(period('2026-10-05', null)).toBe('Oct 5 –');
    });

    it('shows the year as soon as an end is not in the current year', () => {
      expect(period('2025-11-01', '2025-11-30')).toBe('Nov 1, 2025 – Nov 30, 2025');
      expect(period('2025-12-20', '2026-01-10')).toBe('Dec 20, 2025 – Jan 10, 2026');
      expect(period(null, '2025-03-01')).toBe('– Mar 1, 2025');
    });

    it('uses the same wording for the pill label', () => {
      const state = { ...BLANK, text: 'taxi', dateRange: { startDate: '2025-11-01', endDate: '2025-11-30' } };
      expect(buildAppliedFilterLabel(state, { t, language: 'en', today: TODAY }))
        .toBe('taxi · Nov 1, 2025 – Nov 30, 2025');
    });

    it('reads a preset in another year as the range, not the preset', () => {
      // 2025-01-01..2025-12-31 is "this year" only in 2025.
      expect(period('2025-01-01', '2025-12-31')).toBe('Jan 1, 2025 – Dec 31, 2025');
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
