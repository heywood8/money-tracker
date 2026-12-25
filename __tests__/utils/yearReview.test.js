import {
  buildYearReview, coinMetal, coinUnit, isReviewOpen, offeredYear, percentOf, pluralForm, storyCards,
} from '../../app/utils/yearReview';

const CATEGORIES = [
  { id: 'expense-food', name: 'Food', icon: 'silverware' },
  { id: 'cafe', name: 'Cafe', icon: 'coffee', parentId: 'expense-food' },
  { id: 'expense-travelling', name: 'Travel', icon: 'airplane' },
  { id: 'home', name: 'Home', icon: 'home' },
  { id: 'salary', name: 'Salary', icon: 'cash' },
];

const expense = (day, total, categoryId = 'home', extra = {}) => ({
  day, type: 'expense', categoryId, hidden: false, count: 1, total, ...extra,
});
const income = (day, total) => ({
  day, type: 'income', categoryId: 'salary', hidden: false, count: 1, total,
});
const build = (rows, extra = {}) => buildYearReview({
  year: 2025, rows, categories: CATEGORIES, today: '2026-03-01', ...extra,
});
const everyMonth = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => (
  expense(`2025-${String(from + i).padStart(2, '0')}-10`, '10')
));

describe('offeredYear', () => {
  it.each([
    [new Date(2025, 11, 25, 23, 59), null],
    [new Date(2025, 11, 26), 2025],
    [new Date(2025, 11, 31, 23, 59), 2025],
    [new Date(2026, 0, 1), 2025],
    [new Date(2026, 0, 10, 23, 59), 2025],
    [new Date(2026, 0, 11), null],
    [new Date(2026, 5, 28), null],
  ])('on %s is %s', (now, year) => {
    expect(offeredYear(now)).toBe(year);
  });
});

describe('isReviewOpen', () => {
  it('opens the running year on 26 December and keeps past years open', () => {
    expect(isReviewOpen(2025, new Date(2025, 11, 25))).toBe(false);
    expect(isReviewOpen(2025, new Date(2025, 11, 26))).toBe(true);
    expect(isReviewOpen(2024, new Date(2025, 1, 1))).toBe(true);
    expect(isReviewOpen(2026, new Date(2025, 11, 31))).toBe(false);
  });
});

describe('small helpers', () => {
  it('makes the coin of the metal the months earned', () => {
    expect([12, 11, 6, 5, 1].map(coinMetal)).toEqual(['gold', 'silver', 'silver', 'copper', 'copper']);
  });

  it('counts a percentage of nothing as zero', () => {
    expect(percentOf('5', '0')).toBe(0);
    expect(percentOf('1', '3')).toBe(33);
    expect(percentOf('-50', '200')).toBe(-25);
  });

  it('picks the Russian plural forms', () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 111, 112, 0].map((n) => pluralForm(n, 'ru'))).toEqual([
      'one', 'few', 'few', 'many', 'many', 'many', 'many', 'one', 'few', 'many', 'many', 'many', 'many',
    ]);
  });

  it('knows two forms elsewhere, with a singular zero in French and Portuguese', () => {
    expect([0, 1, 2, 21].map((n) => pluralForm(n, 'en'))).toEqual(['many', 'one', 'many', 'many']);
    expect(pluralForm(0, 'fr')).toBe('one');
    expect(pluralForm(0, 'pt')).toBe('one');
  });

  it('picks a coin unit that keeps the tallest stack within the limit', () => {
    expect(coinUnit([3, 14], 14)).toBe(1);
    expect(coinUnit([15], 14)).toBe(2);
    expect(coinUnit([240], 14)).toBe(20);
    expect(coinUnit([28000], 14)).toBe(2000);
  });
});

describe('buildYearReview', () => {
  it('has nothing to say about a year without records', () => {
    expect(build([])).toBeNull();
    expect(build([expense('2025-06-01', '5')], { today: '2025-05-01' })).toBeNull();
  });

  it('adds the money up exactly', () => {
    const review = build([income('2025-01-05', '1000.10'), expense('2025-01-06', '0.10'), expense('2025-01-07', '0.20')]);
    expect(review.spent).toBe('0.30');
    expect(review.income).toBe('1000.10');
    expect(review.left.amount).toBe('999.80');
    expect(review.left.percent).toBe(100);
  });

  it('counts hidden and unconverted records, but not their money', () => {
    const review = build([
      expense('2025-01-06', '10'),
      expense('2025-01-07', '500', 'home', { hidden: true }),
      expense('2025-01-08', null),
    ]);
    expect(review.records).toBe(3);
    expect(review.spent).toBe('10.00');
    // The 7th has no visible spending; the 8th has, in a currency without a rate.
    expect(review.calendar.months[0][6]).toBe(0);
    expect(review.calendar.months[0][7]).toBe(1);
  });

  it('gathers categories under their top folder', () => {
    const review = build([
      expense('2025-01-06', '30', 'cafe'), expense('2025-01-07', '30', 'expense-food'), expense('2025-01-08', '40', 'home'),
    ]);
    expect(review.topCategories).toEqual([
      { id: 'expense-food', total: '60.00', percent: 60 },
      { id: 'home', total: '40.00', percent: 40 },
    ]);
  });

  it('leaves the months without records and the days ahead out of the calendar', () => {
    const review = build([expense('2025-02-10', '10'), expense('2025-04-01', '20')], { today: '2025-04-03' });
    const { months, zeroDays, dearest } = review.calendar;
    expect(months[0].every((day) => day === null)).toBe(true);
    expect(months[1]).toHaveLength(28);
    expect(months[3]).toEqual(['max', 0, 0]);
    expect(months[4]).toEqual([]);
    expect(zeroDays).toBe(27 + 2);
    expect(dearest).toEqual({ day: '2025-04-01', amount: '20.00' });
    expect(review.isRunning).toBe(true);
  });

  it('finds the longest run of days with records, across months', () => {
    const review = build([
      expense('2025-01-05', '1'),
      expense('2025-01-30', '1'), expense('2025-01-31', '1'), expense('2025-02-01', '1'),
    ]);
    expect(review.streak).toEqual({ days: 3, from: '2025-01-30', to: '2025-02-01' });
  });

  it('calls a label the label of the year from its third use', () => {
    const labelled = (description, amount) => ({ day: '2025-01-06', description, amount });
    const rows = [expense('2025-01-06', '10')];
    expect(build(rows, { labelRows: [labelled('coffee', '1'), labelled('coffee', '1')] }).label).toBeNull();
    expect(build(rows, {
      labelRows: [labelled('Coffee', '1'), labelled('coffee', '2'), labelled('COFFEE', null), labelled('taxi', '90')],
    }).label).toMatchObject({ name: 'Coffee', count: 3, total: '3.00', average: '1.50' });
  });

  it('says nothing of what was left in a year without income', () => {
    expect(build([expense('2025-01-06', '10')]).left).toBeNull();
  });

  it('reports an overspent year as a negative remainder', () => {
    const review = build([income('2025-01-05', '100'), expense('2025-01-06', '112')]);
    expect(review.left).toEqual({ amount: '-12.00', percent: -12 });
  });

  it('looks back at the year before', () => {
    const review = build([expense('2025-01-06', '10')], {
      previousRows: [income('2024-01-05', '100'), expense('2024-01-06', '60', 'cafe')],
    });
    expect(review.previous).toEqual({
      year: 2024, topCategoryId: 'expense-food', left: { amount: '40.00', percent: 40 },
    });
    expect(build([expense('2025-01-06', '10')]).previous).toBeNull();
  });

  it.each([
    ['newcomer', everyMonth(10, 12), { isFirstYear: true }],
    ['saver', [...everyMonth(1, 12), income('2025-01-05', '1000')], {}],
    ['traveller', [expense('2025-01-06', '10', 'expense-travelling')], {}],
    ['taster', [expense('2025-01-06', '10', 'cafe')], {}],
    ['keeper', [expense('2025-01-06', '10', 'home')], {}],
  ])('meets the %s', (key, rows, extra) => {
    expect(build(rows, extra).character.key).toBe(key);
  });
});

describe('the evidence of a character', () => {
  it('does not cite days without spending in a year with none on show', () => {
    const review = build([income('2025-01-05', '100')]);
    expect(review.character).toEqual({ key: 'saver', evidence: ['left', 'streak'] });
  });
});

describe('storyCards', () => {
  it('drops the cards that have nothing to show', () => {
    expect(storyCards(build([income('2025-01-05', '100')]))).toEqual(['cover', 'records', 'left', 'character', 'coin']);
    expect(storyCards(build([expense('2025-01-05', '100')]))).toEqual([
      'cover', 'records', 'category', 'calendar', 'character', 'coin',
    ]);
  });
});
