import {
  TODAY, balanceAt, coinTrack, curveHeights, curvePath, daysInMonth, trackAt,
} from '../../../app/components/onboarding/monthCurve';

// Tenths of a percent of the month.
const parts = Array.from({ length: 1001 }, (_, index) => index / 1000);

describe('the example month', () => {
  it('never dips under the least of its own figures', () => {
    // A spline that swings past its knots would show less money than there ever was.
    const values = parts.map(balanceAt);

    expect(Math.min(...values)).toBe(104);
    expect(Math.max(...values)).toBeLessThanOrEqual(318);
    expect(Math.max(...values)).toBeCloseTo(318, 2);
  });

  it.each([28, 29, 30, 31])('only goes down from today on in a month of %s days, and ends above zero', (days) => {
    const ahead = parts.filter((part) => part >= (TODAY - 1) / (days - 1)).map(balanceAt);

    ahead.slice(1).forEach((value, index) => expect(value).toBeLessThan(ahead[index]));
    expect(ahead[ahead.length - 1]).toBeGreaterThan(0);
  });
});

describe('daysInMonth', () => {
  it.each([
    [new Date(2026, 11, 25), 31], [new Date(2026, 8, 30), 30], [new Date(2027, 1, 1), 28], [new Date(2028, 1, 29), 29],
  ])('counts the days of the month %s is in', (now, days) => {
    expect(daysInMonth(now)).toBe(days);
  });
});

describe('curveHeights', () => {
  it('has a height for every dp of the chart, the peak at its top', () => {
    const heights = curveHeights(200.4, 100);

    expect(heights).toHaveLength(201);
    // One dp may step over the very top.
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...heights)).toBeLessThan(0.1);
    expect(Math.max(...heights)).toBeLessThan(100);
  });
});

describe('coinTrack', () => {
  it('rests a coin on flat ground', () => {
    const track = coinTrack(new Array(50).fill(80), 10);

    track.forEach((y) => expect(y).toBeCloseTo(70, 5));
  });

  it('keeps the line out of the coin, and the coin on the line', () => {
    const heights = curveHeights(250, 160);
    const radius = 24;
    const track = coinTrack(heights, radius);

    track.forEach((y, x) => {
      const gaps = heights.map((height, at) => Math.hypot(at - x, height - y) - radius);
      expect(Math.min(...gaps)).toBeGreaterThan(-0.01);
      // Touching it somewhere, within what a step of one dp can miss.
      expect(Math.min(...gaps)).toBeLessThan(1);
    });
  });
});

describe('trackAt', () => {
  it('reads between two points and stops at either end', () => {
    expect(trackAt([0, 10, 30], 0.5)).toBe(5);
    expect(trackAt([0, 10, 30], 1.5)).toBe(20);
    expect(trackAt([0, 10, 30], 2)).toBe(30);
    expect(trackAt([0, 10, 30], 9)).toBe(30);
    expect(trackAt([0, 10, 30], -4)).toBe(0);
  });
});

describe('curvePath', () => {
  it('goes from one place of the line to the other', () => {
    const path = curvePath([5, 6, 7, 8, 9, 10], 1, 4);

    expect(path).toBe('M1 6.0 L3 8.0 L4 9.0');
  });

  it('leaves no gap where the past meets the forecast', () => {
    const heights = curveHeights(250, 160);
    const [past, future] = [curvePath(heights, 0, 146.6), curvePath(heights, 146.6, 250)];

    expect(past.split('L').pop().trim()).toBe(future.split('L')[0].replace('M', '').trim());
  });
});
