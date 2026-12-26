import {
  changeText, comparedPeriodLabel, comparisonRanges, totalForCategory,
} from '../../app/utils/periodComparison';

const on = (year, month, day) => new Date(year, month - 1, day, 15, 30);
const previousOf = (...args) => {
  const { previous, partial } = comparisonRanges(...args);
  return [previous.start, previous.end, partial];
};

describe('comparisonRanges', () => {
  it('compares a finished month with the whole month before', () => {
    expect(comparisonRanges(2026, 10, on(2026, 12, 26))).toEqual({
      current: { start: '2026-11-01', end: '2026-11-30' },
      previous: { start: '2026-10-01', end: '2026-10-31' },
      partial: false,
    });
  });

  it('compares the running month with the same days of the month before', () => {
    expect(comparisonRanges(2026, 11, on(2026, 12, 26))).toEqual({
      current: { start: '2026-12-01', end: '2026-12-26' },
      previous: { start: '2026-11-01', end: '2026-11-26' },
      partial: true,
    });
  });

  it('takes the whole month before on the last day, and when that month is shorter', () => {
    expect(previousOf(2026, 10, on(2026, 11, 30))).toEqual(['2026-10-01', '2026-10-31', false]);
    expect(previousOf(2026, 2, on(2026, 3, 30))).toEqual(['2026-02-01', '2026-02-28', false]);
  });

  it('goes back over the turn of the year', () => {
    expect(previousOf(2026, 0, on(2026, 1, 5))).toEqual(['2025-12-01', '2025-12-05', true]);
  });

  it('compares years, the running one up to the same day', () => {
    expect(previousOf(2025, null, on(2026, 12, 26))).toEqual(['2024-01-01', '2024-12-31', false]);
    expect(comparisonRanges(2026, null, on(2026, 12, 26))).toEqual({
      current: { start: '2026-01-01', end: '2026-12-26' },
      previous: { start: '2025-01-01', end: '2025-12-26' },
      partial: true,
    });
    expect(previousOf(2028, null, on(2028, 2, 29))).toEqual(['2027-01-01', '2027-02-28', true]);
    expect(previousOf(2026, null, on(2026, 12, 31))).toEqual(['2025-01-01', '2025-12-31', false]);
  });

  it('has nothing to say about a period that has not begun', () => {
    expect(comparisonRanges(2027, 0, on(2026, 12, 26))).toBeNull();
    expect(comparisonRanges(2027, null, on(2026, 12, 26))).toBeNull();
  });
});

describe('comparedPeriodLabel', () => {
  const month = (end, partial) => ({ previous: { start: `${end.slice(0, 8)}01`, end }, partial });

  it('names a whole month', () => {
    expect(comparedPeriodLabel(month('2026-10-31', false), false, 'en')).toBe('Oct');
  });

  it.each([
    ['2026-01-31', 'январю'],
    ['2026-03-31', 'марту'],
    ['2026-05-31', 'маю'],
    ['2026-08-31', 'августу'],
    ['2026-10-31', 'октябрю'],
  ])('declines the Russian month %s', (end, label) => {
    expect(comparedPeriodLabel(month(end, false), false, 'ru')).toBe(label);
  });

  it('names the days of a month cut short, where the language puts them', () => {
    expect(comparedPeriodLabel(month('2026-11-26', true), false, 'en')).toBe('Nov 1–26');
    expect(comparedPeriodLabel(month('2026-11-26', true), false, 'ru')).toMatch(/^1–26 нояб/);
    // The month is a number here too, and may be the same one.
    expect(comparedPeriodLabel(month('2026-11-11', true), false, 'ja')).toBe('11月1–11日');
    expect(comparedPeriodLabel(month('2026-11-01', true), false, 'en')).toBe('Nov 1');
  });

  it('names a year, and the day it is taken up to', () => {
    const year = (end, partial) => ({ previous: { start: '2025-01-01', end }, partial });
    expect(comparedPeriodLabel(year('2025-12-31', false), true, 'en')).toBe('2025');
    expect(comparedPeriodLabel(year('2025-06-26', true), true, 'en')).toBe('Jun 26, 2025');
    expect(comparedPeriodLabel(year('2025-06-26', true), true, 'ru')).toMatch(/^26 июн\S* 2025$/);
  });
});

describe('totalForCategory', () => {
  const categories = [
    { id: 'food', parentId: null },
    { id: 'cafe', parentId: 'food' },
    { id: 'coffee', parentId: 'cafe' },
    { id: 'car', parentId: null },
  ];
  const rows = [
    { category_id: 'food', total: '0.10' },
    { category_id: 'coffee', total: '0.20' },
    { category_id: 'car', total: '5' },
    { category_id: 'deleted', total: '100' },
  ];

  it('adds up a category with everything under it, without float error', () => {
    expect(Number(totalForCategory(rows, 'food', categories))).toBe(0.3);
    expect(Number(totalForCategory(rows, 'cafe', categories))).toBe(0.2);
  });

  it('adds up everything the chart shows, which has no unknown categories', () => {
    expect(Number(totalForCategory(rows, 'all', categories))).toBe(5.3);
  });

  it('is zero for nothing', () => {
    expect(Number(totalForCategory([], 'all', categories))).toBe(0);
  });
});

describe('changeText', () => {
  it.each([
    ['88', '100', '-12%'],
    ['118', '100', '+18%'],
    ['100', '100', '0%'],
    ['99.9', '100', '0%'],
    ['0', '100', '-100%'],
    ['1200', '100', '×12'],
  ])('%s against %s is %s', (current, previous, text) => {
    expect(changeText(current, previous)).toBe(text);
  });

  it('says nothing without something to compare to', () => {
    expect(changeText('100', '0')).toBeNull();
  });
});
