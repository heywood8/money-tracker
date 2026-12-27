import {
  compareWithUsual, formatUsualRange, scalePosition, usualSpending,
} from '../../app/utils/usualSpending';

const months = (...amounts) => amounts.map((amount, index) => ({ month: `2026-0${index + 1}`, amount }));

describe('usualSpending', () => {
  it('is the median, with a range that leaves the cheapest and the dearest month out', () => {
    expect(usualSpending(months(210, 238, 245, 229, 262, 242))).toMatchObject({
      usual: 240, low: 229, high: 245, amounts: [210, 238, 245, 229, 262, 242],
    });
  });

  it('is not moved by one trip', () => {
    const { usual, high, scaleMax } = usualSpending(months(200, 210, 5000, 205, 190, 200));

    expect(usual).toBe(202.5);
    expect(high).toBe(210);
    expect(scaleMax).toBe(usual * 3);
  });

  it('counts every month of a short history', () => {
    expect(usualSpending(months(100, 120, 90, 110))).toMatchObject({ low: 90, high: 120 });
  });

  it('is not known from less than four months, or from a target mostly unused', () => {
    expect(usualSpending(months(100, 100, 100))).toBeNull();
    expect(usualSpending(months(0, 0, 0, 0, 50, 60))).toBeNull();
    expect(usualSpending([])).toBeNull();
  });

  it('leaves room above the usual amount on the scale', () => {
    expect(usualSpending(months(100, 100, 100, 100)).scaleMax).toBeCloseTo(165, 6);
  });
});

describe('scalePosition', () => {
  it('stops at the ends', () => {
    expect(scalePosition(50, 200)).toBe(0.25);
    expect(scalePosition(900, 200)).toBe(1);
    expect(scalePosition(-5, 200)).toBe(0);
  });
});

describe('compareWithUsual', () => {
  it.each([
    ['240', 'usual', '0'],
    ['276', 'usual', '0'],
    ['204', 'usual', '0'],
    ['320', 'more', '33'],
    ['180', 'less', '25'],
    ['180.', 'less', '25'],
    ['99999', 'more', '>999'],
  ])('reads %s against 240 as %s', (amount, direction, percent) => {
    expect(compareWithUsual(amount, 240)).toEqual({ direction, percent });
  });

  it.each([[''], ['0'], ['.'], ['1.2.3']])('has nothing to say about "%s"', (amount) => {
    expect(compareWithUsual(amount, 240)).toBeNull();
  });
});

describe('formatUsualRange', () => {
  it.each([
    [{ low: 210.4, high: 262.3 }, '$210–262'],
    [{ low: 1210, high: 1262 }, '$1.21K–1.26K'],
    [{ low: 12.5, high: 15.99 }, '$12.50–15.99'],
  ])('writes the currency once', (range, text) => {
    expect(formatUsualRange(range, 'USD', 'en')).toBe(text);
  });

  it('writes one figure when both ends read alike', () => {
    expect(formatUsualRange({ low: 15.99, high: 15.99 }, 'USD', 'en')).toBe('$15.99');
  });
});
